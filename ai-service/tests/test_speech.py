from __future__ import annotations

import base64
from pathlib import Path
from types import SimpleNamespace

from app.core.config import get_settings
from app.core.exceptions import ModelUnavailableError


FIXTURES = Path(__file__).resolve().parent / "fixtures"


def test_speech_transcribe_success_multipart_and_base64(client, monkeypatch):
    from app.services.speech_service import SpeechService

    class _FakeWhisper:
        def transcribe(self, path, language=None, beam_size=1, vad_filter=True):
            assert Path(path).is_file()
            segs = [
                SimpleNamespace(
                    start=0.0,
                    end=0.95,
                    text="Write-through updates memory immediately.",
                    avg_logprob=-0.12,
                    no_speech_prob=0.02,
                )
            ]
            info = SimpleNamespace(language=language or "en", duration=1.0)
            return iter(segs), info

    monkeypatch.setattr(
        SpeechService, "_load_whisper", lambda self, key, size, mem: _FakeWhisper()
    )

    wav_bytes = (FIXTURES / "sample_tone.wav").read_bytes()
    resp_mp = client.post(
        "/speech/transcribe",
        data={"language": "en"},
        files={"file": ("sample_tone.wav", wav_bytes, "audio/wav")},
    )
    assert resp_mp.status_code == 200
    data = resp_mp.json()
    assert data["transcript"] == "Write-through updates memory immediately."
    assert data["text"] == data["transcript"]
    assert data["language"] == "en"
    assert data["durationMs"] == 1000
    assert len(data["segments"]) == 1
    assert data["status"] == "COMPLETED"

    audio_b64 = base64.b64encode(wav_bytes).decode("ascii")
    resp_json = client.post(
        "/speech/transcribe",
        json={"audioBase64": audio_b64, "language": "en"},
    )
    assert resp_json.status_code == 200
    assert resp_json.json()["transcript"] == "Write-through updates memory immediately."


def test_speech_missing_and_unsupported_files(client, monkeypatch):
    # Missing audioBase64
    resp_missing = client.post("/speech/transcribe", json={"language": "en"})
    assert resp_missing.status_code == 400

    # Missing multipart file field
    resp_no_file = client.post("/speech/transcribe", data={"language": "en"})
    assert resp_no_file.status_code == 400

    # Unsupported extension
    resp_bad_ext = client.post(
        "/speech/transcribe",
        files={"file": ("script.py", b"print('hi')", "text/plain")},
    )
    assert resp_bad_ext.status_code == 400

    # Oversized audio upload -> 413
    settings = get_settings()
    monkeypatch.setattr(settings, "max_audio_size_mb", 1)
    big_wav = b"RIFF" + (b"\x00" * (1024 * 1024 + 64))
    resp_large = client.post(
        "/speech/transcribe",
        files={"file": ("huge.wav", big_wav, "audio/wav")},
    )
    assert resp_large.status_code == 413


def test_speech_model_unavailable_returns_503(client, monkeypatch):
    from app.services.speech_service import SpeechService

    def _fail(self, key, size, mem):
        raise ModelUnavailableError("Local whisper model tiny.en not available offline")

    monkeypatch.setattr(SpeechService, "_load_whisper", _fail)

    wav_bytes = (FIXTURES / "sample_tone.wav").read_bytes()
    resp = client.post(
        "/speech/transcribe",
        files={"file": ("sample_tone.wav", wav_bytes, "audio/wav")},
    )
    assert resp.status_code == 503
    assert resp.json()["error"] == "MODEL_UNAVAILABLE"


def test_speech_real_faster_whisper_when_cached(client):
    """Runs real faster-whisper inference when tiny.en is locally cached."""
    settings = get_settings()
    whisper_dir = Path(settings.speech_model_cache_dir) / "models--Systran--faster-whisper-tiny.en"
    if not whisper_dir.exists():
        return

    wav_bytes = (FIXTURES / "sample_tone.wav").read_bytes()
    resp = client.post(
        "/speech/transcribe",
        data={"language": "en"},
        files={"file": ("sample_tone.wav", wav_bytes, "audio/wav")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["durationMs"] == 1000
    assert data["model"] == f"faster-whisper/{settings.speech_lightweight_model}"
    assert data["status"] == "COMPLETED"
    assert isinstance(data["transcript"], str)


def test_speech_high_capability_falls_back_to_lightweight(client, monkeypatch):
    from app.services.speech_service import SpeechService

    class _FakeWhisper:
        def transcribe(self, path, language=None, beam_size=1, vad_filter=True):
            segs = [SimpleNamespace(start=0.0, end=0.8, text="Fallback transcript", avg_logprob=-0.1, no_speech_prob=0.01)]
            return iter(segs), SimpleNamespace(language="en", duration=0.8)

    calls = []

    def _loader(self, key, size, mem):
        calls.append(key)
        if key == "speech_high":
            raise ModelUnavailableError("base.en not cached")
        return _FakeWhisper()

    monkeypatch.setattr(SpeechService, "_load_whisper", _loader)
    wav_bytes = (FIXTURES / "sample_tone.wav").read_bytes()
    resp = client.post(
        "/speech/transcribe",
        json={
            "audioBase64": base64.b64encode(wav_bytes).decode("ascii"),
            "language": "en",
            "executionPath": "HIGHER_CAPABILITY_LOCAL",
        },
    )
    assert resp.status_code == 200
    assert calls == ["speech_high", "speech_lightweight"]
    assert resp.json()["transcript"] == "Fallback transcript"
    assert resp.json()["model"] == f"faster-whisper/{get_settings().speech_lightweight_model}"


def test_decode_audio_to_16k_mono_float32_normalizes_quiet_wav(tmp_path):
    import io
    import wave
    import numpy as np
    from app.utils.audio import decode_audio_to_16k_mono_float32

    sr = 16000
    t = np.linspace(0, 0.5, int(sr * 0.5), endpoint=False)
    # Very quiet ~0.02 amplitude sine wave
    quiet_pcm = (np.sin(2 * np.pi * 440.0 * t) * (0.02 * 32767)).astype(np.int16)
    wav_path = tmp_path / "quiet.wav"
    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(quiet_pcm.tobytes())

    samples, dur_ms, rms = decode_audio_to_16k_mono_float32(wav_path)
    assert 480 <= dur_ms <= 520
    assert rms >= 0.01
    assert float(np.max(np.abs(samples))) >= 0.15
