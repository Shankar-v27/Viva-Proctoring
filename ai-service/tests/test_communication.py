from __future__ import annotations


def test_communication_analysis_metrics_and_fillers(client):
    payload = {
        "transcript": (
            "Um, in a write-through cache, like, every write updates main memory "
            "immediately, you know... whereas write-back defers it, basically."
        ),
        "speakingDurationMs": 12000,
    }
    resp = client.post("/communication/analyze", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["speakingDurationMs"] == 12000
    assert data["wordCount"] > 10
    assert data["wordsPerMinute"] > 0
    assert data["fillerWordCount"] >= 4
    assert "um" in data["fillerWordsMatched"]
    assert "like" in data["fillerWordsMatched"]
    assert "you know" in data["fillerWordsMatched"]
    assert "basically" in data["fillerWordsMatched"]
    assert data["pauseCount"] == 1
    assert data["status"] == "COMPLETED"
    assert data["processingTimeMs"] >= 0
    assert data["speakingContinuity"]["measurementBasis"] == "HEURISTIC_TEXT_ESTIMATE"
    assert data["grammarIndicators"]["measurementBasis"] == "HEURISTIC_LEXICAL_STRUCTURE"
    assert data["grammarIndicators"]["sentenceCount"] >= 1


def test_communication_analysis_custom_filler_words_and_segments(client):
    payload = {
        "transcript": "Actually cache coherence ensures consistent views across cores.",
        "segments": [
            {"id": 0, "start": 0.0, "end": 1.2, "text": "Actually cache coherence"},
            {"id": 1, "start": 2.1, "end": 3.5, "text": "ensures consistent views across cores."},
        ],
        "fillerWords": ["actually"],
    }
    resp = client.post("/communication/analyze", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["speakingDurationMs"] == 3500
    assert data["fillerWordCount"] == 1
    assert data["pauseCount"] == 1  # 0.9s gap >= 700ms default threshold
    assert data["speakingContinuity"]["measurementBasis"] == "MEASURED_SEGMENTS"
    assert data["speakingContinuity"]["longestPauseMs"] == 900
    assert data["speakingContinuity"]["activeSpeechMs"] == 2600


def test_communication_analysis_rejects_empty_transcript(client):
    resp = client.post("/communication/analyze", json={"transcript": "   "})
    assert resp.status_code == 422
