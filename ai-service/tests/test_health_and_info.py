from __future__ import annotations


def test_health_endpoint_does_not_load_heavy_models(client):
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "UP"
    assert body["service"] == "airoute-viva-ai"
    assert body["version"] == "1.0.0"

    info_resp = client.get("/info")
    assert info_resp.status_code == 200
    info = info_resp.json()
    assert info["services"] == [
        "vision",
        "speech",
        "evaluation",
        "communication",
        "followup",
    ]
    assert info["device"] in {"cpu", "cuda"}
    # No heavy models should be loaded after /health
    for status in info["modelLoadingStatus"].values():
        assert status["loaded"] is False
