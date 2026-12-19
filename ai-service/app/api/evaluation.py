from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request

from app.core.config import Settings, get_settings
from app.core.executor import run_bounded
from app.core.logging import get_logger, log_inference
from app.core.model_registry import get_model_registry
from app.models.requests import AnswerEvaluationRequest
from app.models.responses import AnswerEvaluationResponse
from app.services.evaluation_service import EvaluationService


router = APIRouter(prefix="/answer", tags=["Answer Evaluation"])
logger = get_logger("airoute_viva.evaluation")


def get_evaluation_service(settings: Settings = Depends(get_settings)) -> EvaluationService:
    return EvaluationService(settings=settings, registry=get_model_registry())


@router.post("/evaluate", response_model=AnswerEvaluationResponse)
async def evaluate_answer(
    payload: AnswerEvaluationRequest,
    request: Request,
    service: EvaluationService = Depends(get_evaluation_service),
) -> AnswerEvaluationResponse:
    request_id = request.headers.get("X-Request-ID") or f"EVAL-{uuid.uuid4().hex[:8].upper()}"
    try:
        result = await run_bounded(
            service.evaluate,
            question=payload.resolved_question(),
            student_answer=payload.studentAnswer,
            reference_answer=payload.referenceAnswer,
            rubric=payload.rubric,
            max_marks=float(payload.maxMarks or 10.0),
            complexity=payload.complexity,
            execution_path=payload.executionPath,
        )
        log_inference(
            logger,
            request_id=request_id,
            workload_type="ANSWER_EVALUATION",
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
            workload_type="ANSWER_EVALUATION",
            processing_time_ms=0.0,
            model="sentence-transformers",
            device=service.device,
            status="FAILED",
            error_code=getattr(exc, "error_code", "PROCESSING_ERROR"),
        )
        raise
