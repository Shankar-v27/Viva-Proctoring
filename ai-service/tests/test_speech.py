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
