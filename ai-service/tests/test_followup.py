from __future__ import annotations

from app.core.config import get_settings


def test_followup_rule_based_fallback_clearly_marked(client):
    resp = client.post(
        "/followup/generate",
        json={
            "question": "Explain virtual memory and paging.",
            "studentAnswer": "Virtual memory maps virtual addresses to physical frames using page tables.",
            "topic": "Operating Systems",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["source"] == "RULE_BASED_FALLBACK"
    assert data["fallbackReason"] is not None
    assert len(data["question"]) > 10
    assert data["questionType"] == "FOLLOW_UP"
    assert data["status"] == "COMPLETED"


def test_followup_offline_fallback_path(client):
    resp = client.post(
        "/followup/generate",
        json={
            "question": "What is deadlock?",
            "studentAnswer": "Circular wait among processes holding resources.",
            "topic": "Operating Systems",
            "executionPath": "OFFLINE_FALLBACK",
            "depth": "DEEP",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["source"] == "RULE_BASED_FALLBACK"
    assert data["fallbackReason"] == "OFFLINE_FALLBACK_PATH_SELECTED"


def test_followup_local_llm_path_when_mocked(client, monkeypatch, tmp_path):
    fake_gguf = tmp_path / "tiny.gguf"
    fake_gguf.write_bytes(b"GGUF")

    settings = get_settings()
    monkeypatch.setattr(settings, "local_llm_model_path", str(fake_gguf))

    from app.services.followup_service import FollowUpService

    monkeypatch.setattr(
        FollowUpService,
        "_try_load_llm",
        lambda self: (
            lambda prompt, **kwargs: {
                "choices": [{"text": "How does a TLB reduce page-table lookup latency?"}]
            },
            None,
        ),
    )

    resp = client.post(
        "/followup/generate",
        json={
            "question": "Explain paging.",
            "studentAnswer": "Paging splits memory into fixed-size pages and frames.",
            "topic": "Operating Systems",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["source"] == "LOCAL_LLM"
    assert "TLB" in data["question"]


def test_followup_rejects_empty_context(client):
    resp = client.post("/followup/generate", json={})
    assert resp.status_code == 422
