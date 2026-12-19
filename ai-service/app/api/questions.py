from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core.executor import run_bounded
from app.services.ollama_service import get_ollama_client
from app.services.question_gen_service import get_question_gen_service

router = APIRouter(prefix="/questions", tags=["Question Generation"])


class LocalQuestionGenRequest(BaseModel):
    subject: str = Field(..., min_length=1, max_length=128)
    topic: str = Field(..., min_length=1, max_length=256)
    difficulty: str = Field(default="MEDIUM")
    count: int = Field(default=3, ge=1, le=15)
    questionFormat: str = Field(default="CONCEPTUAL")
    marksPerQuestion: float = Field(default=10.0, gt=0, le=100)
    evaluationRubric: Optional[str] = None
    sourceText: Optional[str] = None


@router.get("/ollama-status")
async def ollama_status() -> Dict[str, Any]:
    ok, models, error = get_ollama_client().list_local_models()
    selected = None
    if ok and models:
        try:
            selected = get_ollama_client().resolve_model()
        except Exception:
            selected = models[0]
    return {
        "available": ok and len(models) > 0,
        "reachable": ok,
        "installedModels": models,
        "selectedModel": selected,
        "error": error,
    }


@router.post("/generate")
async def generate_questions_local(payload: LocalQuestionGenRequest) -> Dict[str, Any]:
    return await run_bounded(
        get_question_gen_service().generate,
        subject=payload.subject,
        topic=payload.topic,
        difficulty=payload.difficulty,
        count=payload.count,
        question_format=payload.questionFormat,
        marks_per_question=payload.marksPerQuestion,
        evaluation_rubric=payload.evaluationRubric,
        source_text=payload.sourceText,
    )
