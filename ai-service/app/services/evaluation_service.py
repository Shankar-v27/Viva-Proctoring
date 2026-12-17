from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any, List, Literal, Optional, Tuple

import numpy as np

from app.core.config import Settings
from app.core.exceptions import ModelUnavailableError, ProcessingError
from app.core.model_registry import ModelRegistry
from app.models.responses import AnswerEvaluationResponse
from app.utils.text import extract_key_concepts, tokenize_words


DISCLAIMER = (
    "Semantic similarity is an automated embedding indicator and is NOT equivalent "
    "to human grading. Final academic judgment remains with the human evaluator."
)


class EvaluationService:
    """Local semantic answer evaluation using sentence-transformers."""

    def __init__(self, settings: Settings, registry: ModelRegistry) -> None:
        self.settings = settings
        self.registry = registry
        self.device = settings.resolve_device()

        self.registry.register_descriptor(
            "eval_lightweight",
            settings.eval_lightweight_model,
            device=self.device,
            memory_intensive=False,
        )
        self.registry.register_descriptor(
            "eval_high",
            settings.eval_high_model,
            device=self.device,
            memory_intensive=True,
        )

    def _select_model_spec(
        self, complexity: Optional[str], execution_path: Optional[str]
    ) -> Tuple[str, str, bool]:
        path = (execution_path or "").upper()
        comp = (complexity or "").upper()
        if path == "HIGHER_CAPABILITY_LOCAL" or (path != "LIGHTWEIGHT_LOCAL" and comp == "HIGH"):
            model_name = self.settings.eval_high_model
            key = (
                "eval_lightweight"
                if model_name == self.settings.eval_lightweight_model
                else "eval_high"
            )
            return key, model_name, True
        return "eval_lightweight", self.settings.eval_lightweight_model, False

    def _load_embedder(self, key: str, model_name: str, mem_intensive: bool) -> Any:
        def _loader() -> Any:
            try:
                from sentence_transformers import SentenceTransformer
            except ImportError as exc:
                raise ModelUnavailableError(
                    "sentence-transformers package is not installed"
                ) from exc

            cache_dir = Path(self.settings.eval_model_cache_dir)
            cache_dir.mkdir(parents=True, exist_ok=True)
            if self.settings.offline_mode:
                os.environ["HF_HUB_OFFLINE"] = "1"
                os.environ["TRANSFORMERS_OFFLINE"] = "1"

            try:
                return SentenceTransformer(
                    model_name,
                    device=self.device,
                    cache_folder=str(cache_dir),
                )
            except Exception as exc:
                raise ModelUnavailableError(
                    f"Required local evaluation model '{model_name}' is unavailable: {exc}"
                ) from exc

        return self.registry.get_or_load(
            key,
            model_name,
            self.device,
            _loader,
            memory_intensive=mem_intensive,
        )

    def _lexical_similarity(self, reference: str, answer: str) -> float:
        ref_tokens = set(extract_key_concepts(reference, max_concepts=40)) or set(
            tokenize_words(reference.lower())
        )
        ans_tokens = set(extract_key_concepts(answer, max_concepts=40)) or set(
            tokenize_words(answer.lower())
        )
        if not ref_tokens or not ans_tokens:
            return 0.0
        overlap = len(ref_tokens & ans_tokens)
        return overlap / float(len(ref_tokens))

    def _map_band(self, cosine_sim: float) -> Tuple[Literal["HIGH", "MEDIUM", "LOW"], Literal["CORRECT", "PARTIALLY_CORRECT", "INCORRECT"]]:
        if cosine_sim >= self.settings.eval_high_threshold:
            return "HIGH", "CORRECT"
        if cosine_sim >= self.settings.eval_medium_threshold:
            return "MEDIUM", "PARTIALLY_CORRECT"
        return "LOW", "INCORRECT"

    def evaluate(
        self,
        *,
        question: str,
        student_answer: str,
        reference_answer: Optional[str] = None,
        complexity: Optional[str] = None,
        execution_path: Optional[str] = None,
    ) -> AnswerEvaluationResponse:
        start = time.perf_counter()
        ref_text = (reference_answer or "").strip()
        if ref_text:
            reference_used: Literal["REFERENCE_ANSWER", "QUESTION_CONTEXT"] = "REFERENCE_ANSWER"
            compare_target = ref_text
        else:
            reference_used = "QUESTION_CONTEXT"
            compare_target = question.strip()

        key, model_name, mem_intensive = self._select_model_spec(complexity, execution_path)
        use_lexical_fallback = (execution_path or "").upper() == "OFFLINE_FALLBACK"

        actual_model = model_name
        if use_lexical_fallback:
            cosine_sim = self._lexical_similarity(compare_target, student_answer)
            actual_model = "offline-lexical-overlap-fallback"
            mem_intensive = False
        else:
            try:
                embedder = self._load_embedder(key, model_name, mem_intensive)
                embeddings = embedder.encode(
                    [compare_target, student_answer.strip()],
                    normalize_embeddings=True,
                )
                cosine_sim = float(np.dot(embeddings[0], embeddings[1]))
            except ModelUnavailableError:
                if self.settings.eval_allow_lexical_fallback:
                    cosine_sim = self._lexical_similarity(compare_target, student_answer)
                    actual_model = "offline-lexical-overlap-fallback"
                    mem_intensive = False
                else:
                    raise
            except Exception as exc:
                raise ProcessingError(f"Answer evaluation failed: {exc}") from exc

        cosine_sim = round(max(0.0, min(1.0, cosine_sim)), 4)
        semantic_score = round(cosine_sim * 100.0, 2)
        band, evaluation = self._map_band(cosine_sim)

        ref_concepts = extract_key_concepts(compare_target)
        ans_lower = student_answer.lower()
        covered = [c for c in ref_concepts if c in ans_lower]
        missing = [c for c in ref_concepts if c not in ans_lower]

        if reference_used == "REFERENCE_ANSWER":
            feedback = (
                f"Semantic similarity band: {band} ({semantic_score:.1f}/100 against reference answer). "
                f"Covered {len(covered)}/{len(ref_concepts)} key reference terms. {DISCLAIMER}"
            )
        else:
            feedback = (
                f"Semantic alignment band: {band} ({semantic_score:.1f}/100 against question context; "
                f"no reference answer supplied). Covered {len(covered)}/{len(ref_concepts)} question terms. {DISCLAIMER}"
            )

        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
        return AnswerEvaluationResponse(
            semanticScore=semantic_score,
            evaluation=evaluation,
            feedback=feedback,
            cosineSimilarity=cosine_sim,
            scoreBand=band,
            keyConceptCoverage=covered,
            missingConcepts=missing,
            referenceUsed=reference_used,
            disclaimer=DISCLAIMER,
            processingTimeMs=elapsed_ms,
            model=actual_model,
            device=self.device if actual_model != "offline-lexical-overlap-fallback" else "cpu",
            status="COMPLETED",
            memoryIntensive=mem_intensive,
        )
