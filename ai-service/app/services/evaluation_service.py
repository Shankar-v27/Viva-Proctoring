from __future__ import annotations

import inspect
import os
import time
from pathlib import Path
from typing import Any, List, Literal, Optional, Tuple

import numpy as np

from app.core.config import Settings
from app.core.exceptions import ModelUnavailableError, ProcessingError
from app.core.model_registry import ModelRegistry
from app.models.responses import AnswerEvaluationResponse
from app.services.ollama_service import get_ollama_client
from app.utils.text import extract_key_concepts, tokenize_words


DISCLAIMER = (
    "Automated local evaluation (rubric-guided Ollama + embedding similarity) assists grading "
    "and is NOT equivalent to final human evaluator judgment."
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
                os.environ["HF_DATASETS_OFFLINE"] = "1"

            init_kwargs: dict[str, Any] = {
                "device": self.device,
                "cache_folder": str(cache_dir),
            }
            if "local_files_only" in inspect.signature(SentenceTransformer.__init__).parameters:
                init_kwargs["local_files_only"] = self.settings.offline_mode

            try:
                return SentenceTransformer(model_name, **init_kwargs)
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

    def _evaluate_with_ollama(
        self,
        *,
        question: str,
        expected_answer: str,
        rubric: Optional[str],
        student_answer: str,
        max_marks: float,
    ) -> Optional[Tuple[dict, str]]:
        ok, models, _err = get_ollama_client().list_local_models()
        if not ok or not models:
            return None
        system_prompt = (
            "You are an academic oral viva evaluator grading a student transcript strictly locally against the "
            "question, expected answer, and evaluation rubric. Evaluate conceptual meaning rather than exact wording: "
            "if the student accurately covers the core mechanisms of the expected answer/rubric, award >= 80% of maxMarks (CORRECT). "
            "Award 40-79% (PARTIALLY_CORRECT) if key parts are missing, and 0-39% (INCORRECT) if wrong or off-topic. "
            "Respond strictly in valid JSON with keys: "
            "marksAwarded (number between 0 and maxMarks), verdict (one of CORRECT, PARTIALLY_CORRECT, INCORRECT), "
            "correctConcepts (string array), missingConcepts (string array), incorrectConcepts (string array), "
            "feedback (string), explanation (string)."
        )
        user_prompt = (
            f"Question: {question}\n"
            f"Expected Answer: {expected_answer}\n"
            f"Evaluation Rubric: {rubric or 'Assess conceptual accuracy, key mechanisms, and correctness against expected answer.'}\n"
            f"Maximum Marks: {max_marks}\n"
            f"Student Transcript: {student_answer}\n"
        )
        parsed, model_name, _ms = get_ollama_client().chat_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.1,
            num_predict=450,
        )
        raw_marks = parsed.get("marksAwarded")
        if not isinstance(raw_marks, (int, float)):
            return None
        marks = max(0.0, min(float(max_marks), float(raw_marks)))
        verdict = str(parsed.get("verdict") or "").upper().strip()
        if verdict not in {"CORRECT", "PARTIALLY_CORRECT", "INCORRECT"}:
            ratio = marks / float(max_marks) if max_marks > 0 else 0.0
            verdict = "CORRECT" if ratio >= 0.7 else ("PARTIALLY_CORRECT" if ratio >= 0.4 else "INCORRECT")

        def _str_list(val: Any) -> List[str]:
            if not isinstance(val, list):
                return []
            return [str(x).strip() for x in val if str(x).strip()][:10]

        return {
            "marksAwarded": round(marks, 2),
            "verdict": verdict,
            "correctConcepts": _str_list(parsed.get("correctConcepts")),
            "missingConcepts": _str_list(parsed.get("missingConcepts")),
            "incorrectConcepts": _str_list(parsed.get("incorrectConcepts")),
            "feedback": str(parsed.get("feedback") or "").strip(),
            "explanation": str(parsed.get("explanation") or "").strip(),
        }, model_name

    def evaluate(
        self,
        *,
        question: str,
        student_answer: str,
        reference_answer: Optional[str] = None,
        rubric: Optional[str] = None,
        max_marks: float = 10.0,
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
        path_upper = (execution_path or "").upper()
        use_lexical_fallback = path_upper == "OFFLINE_FALLBACK"

        actual_model = model_name
        evaluation_source = "LOCAL_EMBEDDING"
        if use_lexical_fallback:
            cosine_sim = self._lexical_similarity(compare_target, student_answer)
            actual_model = "offline-lexical-overlap-fallback"
            evaluation_source = "OFFLINE_LEXICAL_FALLBACK"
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
                    evaluation_source = "OFFLINE_LEXICAL_FALLBACK"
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
        correct_concepts = list(covered)
        incorrect_concepts: List[str] = []
        marks_awarded = round((semantic_score / 100.0) * max_marks, 2)
        explanation = (
            f"Local semantic score {semantic_score:.1f}/100 ({band}) covering "
            f"{len(covered)}/{len(ref_concepts)} extracted reference concepts."
        )

        # Optional local Ollama rubric grading (only when explicitly enabled; otherwise local embeddings + concept coverage run directly)
        if self.settings.ollama_enabled and not use_lexical_fallback and path_upper != "EMBEDDING_ONLY":
            try:
                ollama_out = self._evaluate_with_ollama(
                    question=question,
                    expected_answer=compare_target,
                    rubric=rubric,
                    student_answer=student_answer.strip(),
                    max_marks=max_marks,
                )
                if ollama_out is not None:
                    llm_res, ollama_model = ollama_out
                    marks_awarded = llm_res["marksAwarded"]
                    llm_pct = round((marks_awarded / max_marks) * 100.0, 2) if max_marks > 0 else semantic_score
                    # Combine rubric-guided LLM judgment (primary) with embedding similarity guardrail
                    blended = round(0.75 * llm_pct + 0.25 * semantic_score, 2)
                    # Guardrail when rubric is omitted and semantic match against reference answer is very high
                    if not rubric and reference_used == "REFERENCE_ANSWER" and cosine_sim >= 0.78 and blended < 70.0 and llm_res["verdict"] != "INCORRECT":
                        blended = round(max(blended, semantic_score * 0.9), 2)
                    semantic_score = blended
                    evaluation = llm_res["verdict"]
                    if semantic_score >= 70.0 and evaluation == "PARTIALLY_CORRECT" and not rubric:
                        evaluation = "CORRECT"
                    band = "HIGH" if (evaluation == "CORRECT" or semantic_score >= 70.0) else ("MEDIUM" if (evaluation == "PARTIALLY_CORRECT" or semantic_score >= 45.0) else "LOW")
                    marks_awarded = round((semantic_score / 100.0) * max_marks, 2) if not rubric else marks_awarded
                    if llm_res["correctConcepts"]:
                        correct_concepts = llm_res["correctConcepts"]
                    if llm_res["missingConcepts"]:
                        missing = llm_res["missingConcepts"]
                    incorrect_concepts = llm_res["incorrectConcepts"]
                    explanation = llm_res["explanation"] or explanation
                    feedback_body = llm_res["feedback"] or explanation
                    actual_model = f"{actual_model}+ollama:{ollama_model}"
                    evaluation_source = "LOCAL_OLLAMA+EMBEDDING"
                    feedback = f"{feedback_body} (Marks: {marks_awarded}/{max_marks}). {DISCLAIMER}"
                else:
                    feedback = self._default_feedback(reference_used, band, semantic_score, len(covered), len(ref_concepts))
            except Exception:
                feedback = self._default_feedback(reference_used, band, semantic_score, len(covered), len(ref_concepts))
        else:
            feedback = self._default_feedback(reference_used, band, semantic_score, len(covered), len(ref_concepts))

        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
        return AnswerEvaluationResponse(
            semanticScore=semantic_score,
            evaluation=evaluation,
            feedback=feedback,
            cosineSimilarity=cosine_sim,
            scoreBand=band,
            keyConceptCoverage=covered,
            missingConcepts=missing,
            correctConcepts=correct_concepts,
            incorrectConcepts=incorrect_concepts,
            marksAwarded=marks_awarded,
            maxMarks=round(float(max_marks), 2),
            explanation=explanation,
            evaluationSource=evaluation_source,
            referenceUsed=reference_used,
            disclaimer=DISCLAIMER,
            processingTimeMs=elapsed_ms,
            model=actual_model,
            device=self.device if evaluation_source != "OFFLINE_LEXICAL_FALLBACK" else "cpu",
            status="COMPLETED",
            memoryIntensive=mem_intensive,
        )

    @staticmethod
    def _default_feedback(
        reference_used: str, band: str, semantic_score: float, covered_cnt: int, total_cnt: int
    ) -> str:
        if reference_used == "REFERENCE_ANSWER":
            return (
                f"Semantic similarity band: {band} ({semantic_score:.1f}/100 against reference answer). "
                f"Covered {covered_cnt}/{total_cnt} key reference terms. {DISCLAIMER}"
            )
        return (
            f"Semantic alignment band: {band} ({semantic_score:.1f}/100 against question context; "
            f"no reference answer supplied). Covered {covered_cnt}/{total_cnt} question terms. {DISCLAIMER}"
        )
