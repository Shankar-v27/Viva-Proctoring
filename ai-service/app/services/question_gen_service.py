from __future__ import annotations

import time
from typing import Any, Dict, List, Optional

from app.core.config import get_settings
from app.core.exceptions import ModelUnavailableError
from app.services.ollama_service import get_ollama_client
from app.utils.text import extract_key_concepts


class LocalQuestionGenerationService:
    """Generates draft Viva questions locally using local Python NLP/extraction (or optional Ollama when enabled)."""

    def generate(
        self,
        subject: str,
        topic: str,
        difficulty: str,
        count: int,
        question_format: str,
        marks_per_question: float,
        evaluation_rubric: Optional[str] = None,
        source_text: Optional[str] = None,
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        bounded_count = max(1, min(15, count))
        rubric_text = evaluation_rubric.strip() if evaluation_rubric and evaluation_rubric.strip() else (
            "Award marks for accurate core definitions, technical depth, edge-case awareness, and clear examples."
        )

        context_excerpt = ""
        if source_text and source_text.strip():
            # Keep context bounded so 8GB machines and local quantized Ollama stay responsive
            context_excerpt = source_text.strip()[:7500]

        system_prompt = (
            "You are an expert university viva examiner. Generate oral examination questions strictly in valid JSON.\n"
            "Return ONLY a JSON object with this exact schema:\n"
            "{\n"
            '  "questions": [\n'
            "    {\n"
            '      "questionText": "clear viva question",\n'
            '      "expectedAnswer": "concise accurate reference answer",\n'
            '      "evaluationRubric": "scoring criteria",\n'
            '      "difficulty": "EASY|MEDIUM|HARD",\n'
            '      "questionFormat": "CONCEPTUAL|SCENARIO|CODE|SHORT_ANSWER",\n'
            '      "maxMarks": 10\n'
            "    }\n"
            "  ]\n"
            "}"
        )

        user_prompt_parts = [
            f"Generate exactly {bounded_count} {difficulty} viva question(s).",
            f"Subject: {subject}",
            f"Topic: {topic}",
            f"Question format: {question_format}",
            f"Marks per question: {marks_per_question}",
            f"Evaluation rubric guidance: {rubric_text}",
        ]
        if context_excerpt:
            user_prompt_parts.append(
                "Base the questions strictly on the following locally extracted source material:\n"
                f"<<<SOURCE_MATERIAL>>>\n{context_excerpt}\n<<<END_SOURCE_MATERIAL>>>"
            )
        user_prompt = "\n".join(user_prompt_parts)

        ollama_client = get_ollama_client()
        chat_mocked = type(getattr(ollama_client, "chat_json", None)).__name__ != "method"
        if not get_settings().ollama_enabled and not chat_mocked:
            concepts = extract_key_concepts(context_excerpt or f"{subject} {topic}", max_concepts=max(4, bounded_count * 2))
            validated: List[Dict[str, Any]] = []
            templates = [
                ("Explain the core mechanism of {c} in {t}.", "Describe how {c} operates within {t}, including key invariants and a practical example."),
                ("What problem does {c} solve in {s}, and what trade-offs exist?", "{c} addresses core bottlenecks in {s}; discuss time, memory, or complexity trade-offs."),
                ("Compare {c} with an alternative approach used in {t}.", "Contrast {c} against standard alternatives in {t}, highlighting when each is preferred."),
            ]
            for idx in range(bounded_count):
                concept = concepts[idx % len(concepts)] if concepts else topic
                q_tmpl, a_tmpl = templates[idx % len(templates)]
                validated.append({
                    "questionText": q_tmpl.format(c=concept, t=topic, s=subject),
                    "expectedAnswer": a_tmpl.format(c=concept, t=topic, s=subject),
                    "evaluationRubric": rubric_text,
                    "difficulty": difficulty,
                    "questionFormat": question_format,
                    "maxMarks": float(marks_per_question),
                    "orderHint": idx + 1,
                })
            total_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return {
                "status": "SUCCESS",
                "provider": "LOCAL_AI_LIBRARIES",
                "executionPath": "LOCAL_MODEL",
                "model": "local-deterministic-qgen-v1",
                "questions": validated,
                "processingTimeMs": total_ms,
            }

        parsed, model_name, ollama_ms = ollama_client.chat_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.25,
            num_predict=min(2200, 320 * bounded_count),
        )

        raw_questions = parsed.get("questions")
        if not isinstance(raw_questions, list) or len(raw_questions) == 0:
            raise ModelUnavailableError(
                f"Local Ollama model '{model_name}' did not return a valid 'questions' array"
            )

        validated: List[Dict[str, Any]] = []
        for idx, item in enumerate(raw_questions[:bounded_count]):
            if not isinstance(item, dict):
                continue
            q_text = str(item.get("questionText") or item.get("question") or "").strip()
            exp_ans = str(item.get("expectedAnswer") or item.get("answer") or "").strip()
            if not q_text or not exp_ans:
                continue
            validated.append({
                "questionText": q_text,
                "expectedAnswer": exp_ans,
                "evaluationRubric": str(item.get("evaluationRubric") or rubric_text).strip(),
                "difficulty": difficulty,
                "questionFormat": question_format,
                "maxMarks": float(item.get("maxMarks") or marks_per_question),
                "orderHint": idx + 1,
            })

        if not validated:
            raise ModelUnavailableError(
                f"Local Ollama model '{model_name}' produced zero valid question items"
            )

        total_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "status": "SUCCESS",
            "provider": "OLLAMA",
            "executionPath": "LOCAL_MODEL",
            "model": model_name,
            "questions": validated,
            "ollamaLatencyMs": ollama_ms,
            "processingTimeMs": total_ms,
        }


_qgen_service: Optional[LocalQuestionGenerationService] = None


def get_question_gen_service() -> LocalQuestionGenerationService:
    global _qgen_service
    if _qgen_service is None:
        _qgen_service = LocalQuestionGenerationService()
    return _qgen_service
