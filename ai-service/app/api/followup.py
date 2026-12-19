from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request

from app.core.config import Settings, get_settings
from app.core.executor import run_bounded
from app.core.logging import get_logger, log_inference
from app.core.model_registry import get_model_registry
from app.models.requests import FollowUpRequest
from app.models.responses import FollowUpResponse
from app.services.followup_service import FollowUpService


router = APIRouter(prefix="/followup", tags=["Follow-up Generation"])
logger = get_logger("airoute_viva.followup")


def get_followup_service(settings: Settings = Depends(get_settings)) -> FollowUpService:
    return FollowUpService(settings=settings, registry=get_model_registry())


@router.post("/generate", response_model=FollowUpResponse)
async def generate_followup(
    payload: FollowUpRequest,
    request: Request,
    service: FollowUpService = Depends(get_followup_service),
) -> FollowUpResponse:
    request_id = request.headers.get("X-Request-ID") or f"FUP-{uuid.uuid4().hex[:8].upper()}"
    result = await run_bounded(
        service.generate,
        question=payload.resolved_question(),
        student_answer=(payload.studentAnswer or "").strip(),
        topic=(payload.topic or "").strip(),
        reference_answer=(payload.referenceAnswer or "").strip() or None,
        rubric=(payload.rubric or "").strip() or None,
        previous_followups=payload.previousFollowUps or [],
        max_followups=payload.maxFollowUps,
        order_number=payload.orderNumber or 2,
        depth=payload.depth,
        execution_path=payload.executionPath,
    )
    log_inference(
        logger,
        request_id=request_id,
        workload_type="FOLLOW_UP_GENERATION",
        processing_time_ms=result.processingTimeMs,
        model=result.model,
        device=result.device,
        status=result.status,
    )
    return result
