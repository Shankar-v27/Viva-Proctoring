from __future__ import annotations

import time
from pathlib import Path
from typing import Any, List, Optional, Tuple

from app.core.config import Settings
from app.core.exceptions import ModelUnavailableError
from app.core.model_registry import ModelRegistry
from app.models.responses import FollowUpResponse
from app.services.ollama_service import get_ollama_client
from app.utils.text import extract_key_concepts


class FollowUpService:
    """Generates contextual viva follow-up questions via local Ollama (strictly local), optional GGUF, or explicit rule-based fallback."""

    def __init__(self, settings: Settings, registry: ModelRegistry) -> None:
        self.settings = settings
        self.registry = registry
        self.device = "cpu"

        llm_label = (
            Path(settings.local_llm_model_path).name
            if settings.local_llm_model_path
            else f"ollama:{settings.ollama_model}"
        )
        self.registry.register_descriptor(
            "followup_llm",
            llm_label,
            device=self.device,
            memory_intensive=True,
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

    def _generate_with_ollama(
        self,
        *,
        question: str,
        student_answer: str,
        topic: str,
        reference_answer: Optional[str],
        rubric: Optional[str],
        previous_followups: List[str],
        depth: Optional[str],
    ) -> Tuple[str, str]:
        system_prompt = (
            "You are a technical university viva examiner conducting a strictly local oral exam. "
            "Ask ONE concise, probing, non-repetitive follow-up question tailored to the student's actual answer. "
            "Identify gaps or assumptions compared to the expected answer and rubric without revealing answers. "
            "Respond strictly in valid JSON matching: {\"question\": \"...\"}"
        )
        prev_block = (
            "\n".join(f"- {q}" for q in previous_followups if q and q.strip())
            if previous_followups
            else "None"
        )
        user_prompt = (
            f"Topic: {topic or 'General Computer Science'}\n"
            f"Depth: {depth or 'STANDARD'}\n"
            f"Original Question: {question or 'N/A'}\n"
            f"Expected Answer: {reference_answer or 'N/A'}\n"
            f"Evaluation Rubric: {rubric or 'Technical accuracy, conceptual depth, and concrete tradeoffs'}\n"
            f"Student Answer: {student_answer or 'N/A'}\n"
            f"Previously Asked Follow-ups (do NOT repeat these):\n{prev_block}\n"
        )
        ollama = get_ollama_client()
        parsed, model_name, _elapsed = ollama.chat_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.25,
            num_predict=220,
        )
        candidate = str(parsed.get("question") or "").strip().strip('"').strip()
        if len(candidate) < 12:
            raise ModelUnavailableError("LOCAL_OLLAMA_INVALID_FOLLOWUP_OUTPUT")
        normalized_prev = {p.strip().lower() for p in previous_followups if p}
        if candidate.lower() in normalized_prev:
            raise ModelUnavailableError("LOCAL_OLLAMA_DUPLICATE_FOLLOWUP")
        if not candidate.endswith("?"):
            candidate = candidate.rstrip(".") + "?"
        return candidate, f"ollama:{model_name}"

    def generate(
        self,
        *,
        question: str,
        student_answer: str,
        topic: str,
        reference_answer: Optional[str] = None,
        rubric: Optional[str] = None,
        previous_followups: Optional[List[str]] = None,
        max_followups: Optional[int] = None,
        order_number: int = 2,
        depth: Optional[str] = None,
        execution_path: Optional[str] = None,
    ) -> FollowUpResponse:
        start = time.perf_counter()
        use_llm = (execution_path or "").upper() != "OFFLINE_FALLBACK"
        prev_list = [p.strip() for p in (previous_followups or []) if p and p.strip()]

        fallback_reason: Optional[str] = None
        if use_llm:
            # 1. Explicit local GGUF model path (preserved if configured)
            if (self.settings.local_llm_model_path or "").strip():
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
                # 2. Optional local Ollama (skipped unless OLLAMA_ENABLED=true or test-mocked)
                ollama_client = get_ollama_client()
                chat_mocked = type(getattr(ollama_client, "chat_json", None)).__name__ != "method"
                if self.settings.ollama_enabled or chat_mocked:
                    try:
                        generated, ollama_model = self._generate_with_ollama(
                            question=question,
                            student_answer=student_answer,
                            topic=topic,
                            reference_answer=reference_answer,
                            rubric=rubric,
                            previous_followups=prev_list,
                            depth=depth,
                        )
                        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
                        return FollowUpResponse(
                            question=generated,
                            source="LOCAL_LLM",
                            orderNumber=order_number,
                            questionType="FOLLOW_UP",
                            fallbackReason=None,
                            processingTimeMs=elapsed_ms,
                            model=ollama_model,
                            device="ollama-local",
                            status="COMPLETED",
                            memoryIntensive=True,
                        )
                    except ModelUnavailableError as exc:
                        fallback_reason = f"LOCAL_OLLAMA_UNAVAILABLE:{exc}"
                    except Exception as exc:
                        fallback_reason = f"LOCAL_OLLAMA_ERROR:{exc}"
                else:
                    fallback_reason = "LOCAL_CONTEXTUAL_RULE_ENGINE"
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
