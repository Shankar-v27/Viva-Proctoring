from __future__ import annotations

import json
import uuid

from fastapi import APIRouter, Depends, Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from starlette.datastructures import UploadFile

from app.core.config import Settings, get_settings
from app.core.exceptions import InvalidRequestError
from app.core.executor import run_bounded
from app.core.logging import get_logger, log_inference
from app.core.model_registry import get_model_registry
from app.models.requests import SpeechTranscriptionRequest
from app.models.responses import SpeechTranscriptionResponse
from app.services.speech_service import SpeechService
from app.utils.audio import decode_base64_audio, read_upload_audio


router = APIRouter(prefix="/speech", tags=["Speech"])
logger = get_logger("airoute_viva.speech")


def get_speech_service(settings: Settings = Depends(get_settings)) -> SpeechService:
    return SpeechService(settings=settings, registry=get_model_registry())


@router.post("/transcribe", response_model=SpeechTranscriptionResponse)
async def transcribe_speech(
    request: Request,
    settings: Settings = Depends(get_settings),
    service: SpeechService = Depends(get_speech_service),
) -> SpeechTranscriptionResponse:
    request_id = request.headers.get("X-Request-ID") or f"STT-{uuid.uuid4().hex[:8].upper()}"
    content_type = (request.headers.get("content-type") or "").lower()

    language = "en"
    duration_hint = None
    execution_path = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        raw_file = form.get("file")
        if not isinstance(raw_file, UploadFile):
            raise InvalidRequestError("Missing required multipart audio field 'file'")

        lang_val = form.get("language")
        language = str(lang_val).strip() if lang_val else "en"
        dur_val = form.get("durationMs")
        if dur_val is not None and str(dur_val).strip():
            try:
                duration_hint = int(str(dur_val).strip())
            except ValueError as exc:
                raise InvalidRequestError("durationMs must be an integer") from exc
        exec_val = form.get("executionPath")
        execution_path = str(exec_val).strip() if exec_val else None

        audio_bytes, ext = await read_upload_audio(
            raw_file,
            allowed_extensions=settings.allowed_audio_extensions,
            max_mb=settings.max_audio_size_mb,
        )
    else:
        try:
            raw_body = await request.json()
        except json.JSONDecodeError as exc:
            raise InvalidRequestError(f"Malformed JSON request body: {exc}") from exc

        if not isinstance(raw_body, dict):
            raise InvalidRequestError("Request body must be a JSON object")

        try:
            payload = SpeechTranscriptionRequest.model_validate(raw_body)
        except ValidationError as exc:
            raise RequestValidationError(exc.errors()) from exc

        if not payload.audioBase64 or not payload.audioBase64.strip():
            raise InvalidRequestError(
                "Missing audio input: provide 'audioBase64' in JSON or upload 'file' via multipart/form-data"
            )

        language = payload.language or "en"
        duration_hint = payload.durationMs
        execution_path = payload.executionPath
        audio_bytes, ext = decode_base64_audio(
            payload.audioBase64, settings.max_audio_size_mb
        )

    try:
        result = await run_bounded(
            service.transcribe,
            audio_bytes=audio_bytes,
            extension=ext,
            language=language,
            duration_ms_hint=duration_hint,
            execution_path=execution_path,
        )
        log_inference(
            logger,
            request_id=request_id,
            workload_type="SPEECH_TO_TEXT",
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
            workload_type="SPEECH_TO_TEXT",
            processing_time_ms=0.0,
            model="faster-whisper",
            device=service.device,
            status="FAILED",
            error_code=getattr(exc, "error_code", "PROCESSING_ERROR"),
        )
        raise
