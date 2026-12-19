from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request

from app.core.config import Settings, get_settings
from app.core.executor import run_bounded
from app.core.logging import get_logger, log_inference
from app.models.requests import CommunicationAnalysisRequest
from app.models.responses import CommunicationAnalysisResponse
from app.services.communication_service import CommunicationService


router = APIRouter(prefix="/communication", tags=["Communication"])
logger = get_logger("airoute_viva.communication")


def get_communication_service(
    settings: Settings = Depends(get_settings),
) -> CommunicationService:
    return CommunicationService(settings=settings)


@router.post("/analyze", response_model=CommunicationAnalysisResponse)
async def analyze_communication(
    payload: CommunicationAnalysisRequest,
    request: Request,
    service: CommunicationService = Depends(get_communication_service),
) -> CommunicationAnalysisResponse:
    request_id = request.headers.get("X-Request-ID") or f"COM-{uuid.uuid4().hex[:8].upper()}"
    duration_ms = (
        payload.speakingDurationMs
        if payload.speakingDurationMs is not None
        else payload.durationMs
    )
    result = await run_bounded(
        service.analyze,
        transcript=payload.transcript,
        speaking_duration_ms=duration_ms,
        segments=payload.segments,
        pause_count_override=payload.pauseCount,
        active_speech_ms=payload.activeSpeechMs,
        longest_pause_ms=payload.longestPauseMs,
        filler_words_override=payload.fillerWords,
    )
    log_inference(
        logger,
        request_id=request_id,
        workload_type="COMMUNICATION_ANALYSIS",
        processing_time_ms=result.processingTimeMs,
        model=result.model,
        device=result.device,
        status=result.status,
    )
    return result
