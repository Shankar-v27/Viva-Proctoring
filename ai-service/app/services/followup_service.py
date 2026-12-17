from __future__ import annotations

import time
from pathlib import Path
from typing import Any, Optional, Tuple

from app.core.config import Settings
from app.core.model_registry import ModelRegistry
from app.models.responses import FollowUpResponse
from app.utils.text import extract_key_concepts


class FollowUpService:
    """Generates contextual viva follow-up questions via local GGUF LLM or explicit deterministic fallback."""

    def __init__(self, settings: Settings, registry: ModelRegistry) -> None:
        self.settings = settings
        self.registry = registry
        self.device = "cpu"

        llm_label = (
            Path(settings.local_llm_model_path).name
            if settings.local_llm_model_path
            else "unconfigured-rule-based-fallback"
        )
        self.registry.register_descriptor(
            "followup_llm",
            llm_label,
            device=self.device,
            memory_intensive=bool(settings.local_llm_model_path),
        )

    def _try_load_llm(self) -> Tuple[Optional[Any], Optional[str]]:
        model_path_str = (self.settings.local_llm_model_path or "").strip()
        if not model_path_str:
            return None, "LOCAL_LLM_NOT_CONFIGURED"

        model_path = Path(model_path_str)
        if not model_path.is_file():
            return None, f"LOCAL_LLM_FILE_NOT_FOUND:{model_path.name}"

        try:
            from llama_cpp import Llama
        except ImportError:
            return None, "LLAMA_CPP_NOT_INSTALLED"

        def _loader() -> Any:
            return Llama(
                model_path=str(model_path),
                n_ctx=self.settings.local_llm_context_size,
                n_threads=self.settings.local_llm_threads,
                verbose=False,
            )

        try:
            llm = self.registry.get_or_load(
                "followup_llm",
                model_path.name,
                self.device,
                _loader,
                memory_intensive=True,
            )
            return llm, None
        except Exception as exc:
            return None, f"LOCAL_LLM_LOAD_FAILED:{exc}"

    def _generate_with_llm(
        self,
        llm: Any,
        *,
        question: str,
        student_answer: str,
        topic: str,
        depth: Optional[str],
    ) -> str:
        prompt = (
            "You are a concise university viva examiner. Ask exactly ONE focused technical "
            "follow-up question based on the context below. Output only the question.\n\n"
            f"Topic: {topic or 'General Computer Science'}\n"
            f"Original Question: {question or 'N/A'}\n"
            f"Student Answer: {student_answer or 'N/A'}\n"
            f"Depth: {depth or 'STANDARD'}\n\n"
            "Follow-up Question:"
        )
        result = llm(
            prompt,
            max_tokens=self.settings.local_llm_max_tokens,
            temperature=self.settings.local_llm_temperature,
            stop=["\n\n"],
        )
        choices = result.get("choices") or []
        text = (choices[0].get("text") if choices else "") or ""
        return text.strip().splitlines()[0].strip() if text.strip() else ""

    @staticmethod
    def _rule_based_followup(
        *,
        question: str,
        student_answer: str,
        topic: str,
        depth: Optional[str],
    ) -> str:
        concepts = extract_key_concepts(student_answer or question or topic, max_concepts=4)
        focus = concepts[0] if concepts else (topic.strip() or "this concept")
        secondary = concepts[1] if len(concepts) > 1 else None

        if (depth or "").upper() == "DEEP":
            if secondary:
                return (
                    f"How does {focus} interact with {secondary} under edge cases or "
                    "resource-constrained conditions, and what trade-offs arise?"
                )
            return (
                f"What are the primary failure modes and performance trade-offs of {focus} "
                "in a real-world production system?"
            )

        if student_answer.strip():
            if secondary:
                return (
                    f"You mentioned {focus} and {secondary}. Can you give a concrete example "
                    f"illustrating how {focus} behaves in practice?"
                )
            return (
                f"Can you walk through a concrete example of {focus} and explain one limitation "
                "or alternative approach?"
            )

        if topic.strip():
            return f"Could you explain the core mechanism behind {topic.strip()} and when it should be preferred?"
        return f"Could you clarify how {focus} works step by step and cite one practical trade-off?"

    def generate(
        self,
        *,
        question: str,
        student_answer: str,
        topic: str,
        order_number: int = 2,
        depth: Optional[str] = None,
        execution_path: Optional[str] = None,
    ) -> FollowUpResponse:
        start = time.perf_counter()
        use_llm = (execution_path or "").upper() != "OFFLINE_FALLBACK"

        fallback_reason: Optional[str] = None
        if use_llm:
            llm, reason = self._try_load_llm()
            if llm is not None:
                try:
                    generated = self._generate_with_llm(
                        llm,
                        question=question,
                        student_answer=student_answer,
                        topic=topic,
                        depth=depth,
                    )
                    if generated:
                        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
                        return FollowUpResponse(
                            question=generated,
                            source="LOCAL_LLM",
                            orderNumber=order_number,
                            questionType="FOLLOW_UP",
                            fallbackReason=None,
                            processingTimeMs=elapsed_ms,
                            model=Path(self.settings.local_llm_model_path).name,
                            device=self.device,
                            status="COMPLETED",
                            memoryIntensive=True,
                        )
                    fallback_reason = "LOCAL_LLM_EMPTY_OUTPUT"
                except Exception as exc:
                    fallback_reason = f"LOCAL_LLM_INFERENCE_FAILED:{exc}"
            else:
                fallback_reason = reason
        else:
            fallback_reason = "OFFLINE_FALLBACK_PATH_SELECTED"

        fallback_q = self._rule_based_followup(
            question=question,
            student_answer=student_answer,
            topic=topic,
            depth=depth,
        )
        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
        return FollowUpResponse(
            question=fallback_q,
            source="RULE_BASED_FALLBACK",
            orderNumber=order_number,
            questionType="FOLLOW_UP",
            fallbackReason=fallback_reason,
            processingTimeMs=elapsed_ms,
            model="deterministic-viva-template-v1",
            device="cpu",
            status="COMPLETED",
            memoryIntensive=False,
        )
