from __future__ import annotations

import json
import re
import uuid
from pathlib import Path

import cv2
from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from starlette.datastructures import UploadFile as StarletteUploadFile

from app.core.config import Settings, get_settings
from app.core.exceptions import InvalidRequestError
from app.core.executor import run_bounded
from app.core.logging import get_logger, log_inference
from app.core.model_registry import get_model_registry
from app.models.requests import VisionAnalysisRequest
from app.models.responses import VisionAnalysisResponse
from app.services.vision_service import VisionService
from app.utils.image import decode_base64_image, read_upload_image


router = APIRouter(prefix="/vision", tags=["Vision"])
logger = get_logger("airoute_viva.vision")


def get_vision_service(settings: Settings = Depends(get_settings)) -> VisionService:
    return VisionService(settings=settings, registry=get_model_registry())


@router.post("/analyze", response_model=VisionAnalysisResponse)
async def analyze_vision(
    request: Request,
    settings: Settings = Depends(get_settings),
    service: VisionService = Depends(get_vision_service),
) -> VisionAnalysisResponse:
    request_id = request.headers.get("X-Request-ID") or f"VIS-{uuid.uuid4().hex[:8].upper()}"
    content_type = (request.headers.get("content-type") or "").lower()

    workload_type = "FACE_DETECTION"
    candidate_id = None
    execution_path = None
    reference_image = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        raw_file = form.get("file")
        if not isinstance(raw_file, StarletteUploadFile):
            raise InvalidRequestError("Missing required multipart image field 'file'")

        workload_type = str(form.get("workloadType") or "FACE_DETECTION").strip()
        candidate_id_val = form.get("candidateId")
        candidate_id = str(candidate_id_val).strip() if candidate_id_val else None
        exec_val = form.get("executionPath")
        execution_path = str(exec_val).strip() if exec_val else None

        # Validate workloadType via Pydantic schema
        try:
            VisionAnalysisRequest(
                workloadType=workload_type,  # type: ignore[arg-type]
                candidateId=candidate_id,
                executionPath=execution_path,
            )
        except ValidationError as exc:
            raise RequestValidationError(exc.errors()) from exc

        image = await read_upload_image(
            raw_file,
            allowed_extensions=settings.allowed_image_extensions,
            max_mb=settings.max_image_size_mb,
        )

        ref_file = form.get("reference_file")
        if isinstance(ref_file, StarletteUploadFile):
            reference_image = await read_upload_image(
                ref_file,
                allowed_extensions=settings.allowed_image_extensions,
                max_mb=settings.max_image_size_mb,
            )
    else:
        try:
            raw_body = await request.json()
        except json.JSONDecodeError as exc:
            raise InvalidRequestError(f"Malformed JSON request body: {exc}") from exc

        if not isinstance(raw_body, dict):
            raise InvalidRequestError("Request body must be a JSON object")

        try:
            payload = VisionAnalysisRequest.model_validate(raw_body)
        except ValidationError as exc:
            raise RequestValidationError(exc.errors()) from exc

        if not payload.imageBase64 or not payload.imageBase64.strip():
            raise InvalidRequestError(
                "Missing image input: provide 'imageBase64' in JSON or upload 'file' via multipart/form-data"
            )

        workload_type = payload.workloadType
        candidate_id = payload.candidateId
        execution_path = payload.executionPath
        image = decode_base64_image(payload.imageBase64, settings.max_image_size_mb)
        if payload.referenceImageBase64:
            reference_image = decode_base64_image(
                payload.referenceImageBase64, settings.max_image_size_mb
            )

    try:
        result = await run_bounded(
            service.analyze,
            workload_type=workload_type,
            image=image,
            candidate_id=candidate_id,
            reference_image=reference_image,
            execution_path=execution_path,
        )
        log_inference(
            logger,
            request_id=request_id,
            workload_type=workload_type,
            processing_time_ms=result.processingTimeMs,
            model=result.model,
            device=result.device,
            status=result.status,
        )
        return result
    except Exception as exc:
        log_inference(
            logger,
            request_id=request_id,
            workload_type=workload_type,
            processing_time_ms=0.0,
            model="vision",
            device=service.device,
            status="FAILED",
            error_code=getattr(exc, "error_code", "PROCESSING_ERROR"),
        )
        raise


@router.post("/enroll")
async def enroll_face(
    candidateId: str = Form(...),
    file: UploadFile = File(...),
    settings: Settings = Depends(get_settings),
    service: VisionService = Depends(get_vision_service),
) -> dict:
    clean_id = candidateId.strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", clean_id):
        raise InvalidRequestError("Invalid candidateId format")

    image = await read_upload_image(
        file,
        allowed_extensions=settings.allowed_image_extensions,
        max_mb=settings.max_image_size_mb,
    )
    faces, _rows, detector_name = await run_bounded(service._detect_faces_internal, image)
    if not faces:
        raise InvalidRequestError("Enrollment rejected: no face detected in reference photograph")
    if len(faces) > 1:
        raise InvalidRequestError("Enrollment rejected: multiple faces detected in reference photograph")

    enroll_dir = Path(settings.enrolled_faces_dir).resolve()
    enroll_dir.mkdir(parents=True, exist_ok=True)
    target = (enroll_dir / f"{clean_id}.jpg").resolve()
    if target.parent != enroll_dir:
        raise InvalidRequestError("Invalid candidateId path")
    ok, encoded = cv2.imencode(".jpg", image, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    if not ok:
        raise InvalidRequestError("Failed to encode enrollment image")
    target.write_bytes(encoded.tobytes())
    return {
        "enrolled": True,
        "candidateId": clean_id,
        "faceCount": 1,
        "confidence": faces[0]["confidence"],
        "detector": detector_name,
    }
