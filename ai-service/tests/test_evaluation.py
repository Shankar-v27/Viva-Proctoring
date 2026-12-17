from __future__ import annotations

import numpy as np

from app.core.config import get_settings


def test_answer_evaluation_with_real_or_configured_model(client):
    """Tests semantic answer evaluation using the real sentence-transformers model."""
    payload_good = {
        "question": "Explain the difference between write-through and write-back cache.",
        "referenceAnswer": (
            "In a write-through cache, every write updates both cache and main memory immediately. "
            "In a write-back cache, writes update only the cache and dirty blocks are written to memory on eviction."
        ),
        "studentAnswer": (
            "Write-through updates main memory immediately on every write, whereas write-back "
            "updates only the cache and flushes dirty blocks to memory when evicted."
        ),
        "executionPath": "LIGHTWEIGHT_LOCAL",
    }
    resp_good = client.post("/answer/evaluate", json=payload_good)
    assert resp_good.status_code == 200
    good = resp_good.json()
    assert good["scoreBand"] == "HIGH"
    assert good["evaluation"] == "CORRECT"
    assert 70.0 <= good["semanticScore"] <= 100.0
    assert good["cosineSimilarity"] >= 0.70
    assert "cache" in good["keyConceptCoverage"]
    assert "human evaluator" in good["disclaimer"].lower()
    assert good["processingTimeMs"] > 0

    payload_poor = {
        "question": "Explain the difference between write-through and write-back cache.",
        "referenceAnswer": payload_good["referenceAnswer"],
        "studentAnswer": "Photosynthesis converts sunlight into chemical energy in plant chloroplasts.",
        "executionPath": "LIGHTWEIGHT_LOCAL",
    }
    resp_poor = client.post("/answer/evaluate", json=payload_poor)
    assert resp_poor.status_code == 200
    poor = resp_poor.json()
    assert poor["semanticScore"] < good["semanticScore"]
    assert poor["scoreBand"] in {"LOW", "MEDIUM"}


def test_answer_evaluation_spring_boot_contract_without_reference_answer(client):
    """Matches Spring Boot AnswerEvaluationRequest (questionText, studentAnswer, complexity)."""
    resp = client.post(
        "/answer/evaluate",
        json={
            "questionText": "What is cache coherence in multiprocessor systems?",
            "studentAnswer": "Cache coherence ensures all processor cores observe a consistent view of shared memory.",
            "complexity": "LOW",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["referenceUsed"] == "QUESTION_CONTEXT"
    assert 0.0 <= data["semanticScore"] <= 100.0
    assert data["evaluation"] in {"CORRECT", "PARTIALLY_CORRECT", "INCORRECT"}


def test_answer_evaluation_offline_fallback_path(client):
    resp = client.post(
        "/answer/evaluate",
        json={
            "question": "Explain ACID properties.",
            "referenceAnswer": "Atomicity Consistency Isolation Durability guarantee reliable database transactions.",
            "studentAnswer": "Atomicity and Durability ensure reliable database transactions.",
            "executionPath": "OFFLINE_FALLBACK",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["model"] == "offline-lexical-overlap-fallback"
    assert data["semanticScore"] > 0.0


def test_answer_evaluation_model_unavailable_returns_503(client, monkeypatch):
    from app.services.evaluation_service import EvaluationService
    from app.core.exceptions import ModelUnavailableError

    def _fail_load(self, key, model_name, mem_intensive):
        raise ModelUnavailableError("Simulated missing embedding model")

    monkeypatch.setattr(EvaluationService, "_load_embedder", _fail_load)
    settings = get_settings()
    monkeypatch.setattr(settings, "eval_allow_lexical_fallback", False)

    resp = client.post(
        "/answer/evaluate",
        json={
            "question": "Explain paging.",
            "studentAnswer": "Paging splits memory into fixed blocks.",
        },
    )
    assert resp.status_code == 503
    assert resp.json()["error"] == "MODEL_UNAVAILABLE"


def test_answer_evaluation_invalid_request_returns_422(client):
    resp = client.post(
        "/answer/evaluate",
        json={"question": "", "studentAnswer": "Some answer"},
    )
    assert resp.status_code == 422
