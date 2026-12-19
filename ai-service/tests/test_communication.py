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


def test_communication_analysis_detects_elongated_fillers_and_audio_pauses(client):
    payload = {
        "transcript": "Uhm, cache coherence uhh ensures consistent views, hmm, across cores.",
        "speakingDurationMs": 6000,
        "pauseCount": 2,
        "activeSpeechMs": 3900,
        "longestPauseMs": 1100,
    }
    resp = client.post("/communication/analyze", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["fillerWordCount"] >= 3
    assert data["pauseCount"] == 2
    assert data["speakingContinuity"]["measurementBasis"] == "MEASURED_AUDIO"
    assert data["speakingContinuity"]["activeSpeechMs"] == 3900
    assert data["speakingContinuity"]["longestPauseMs"] == 1100


def test_measure_audio_silence_gaps_excludes_leading_trailing_counts_mid_gaps():
    import numpy as np
    from app.utils.audio import measure_audio_silence_gaps

    sr = 16000
    lead_silence = np.zeros(int(sr * 1.2), dtype=np.float32)
    t1 = np.linspace(0, 0.6, int(sr * 0.6), endpoint=False)
    tone1 = (np.sin(2 * np.pi * 440.0 * t1) * 0.35).astype(np.float32)
    mid_gap = np.zeros(int(sr * 0.95), dtype=np.float32)
    t2 = np.linspace(0, 0.5, int(sr * 0.5), endpoint=False)
    tone2 = (np.sin(2 * np.pi * 440.0 * t2) * 0.35).astype(np.float32)
    trail_silence = np.zeros(int(sr * 1.5), dtype=np.float32)

    combined = np.concatenate([lead_silence, tone1, mid_gap, tone2, trail_silence])
    metrics = measure_audio_silence_gaps(combined, sample_rate=sr, pause_threshold_ms=700)
    assert metrics["pauseCount"] == 1
    assert 900 <= metrics["longestPauseMs"] <= 1000
    assert 1000 <= metrics["activeSpeechMs"] <= 1200
