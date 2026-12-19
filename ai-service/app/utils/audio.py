from __future__ import annotations

import base64
import binascii
import contextlib
import re
import tempfile
import uuid
import wave
from pathlib import Path
from typing import Iterable, Iterator, Tuple

from fastapi import UploadFile

from app.core.exceptions import (
    FileTooLargeError,
    InvalidRequestError,
    UnsupportedMediaError,
)


DATA_URI_RE = re.compile(r"^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$", re.DOTALL)

MIME_TO_EXT = {
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/wave": ".wav",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/ogg": ".ogg",
    "audio/flac": ".flac",
    "audio/x-flac": ".flac",
    "audio/mp4": ".m4a",
    "audio/m4a": ".m4a",
    "audio/webm": ".webm",
}


def validate_audio_size(data: bytes, max_mb: int) -> None:
    if not data:
        raise InvalidRequestError("Audio payload is empty")
    max_bytes = max_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise FileTooLargeError(f"Audio exceeds maximum allowed size of {max_mb} MB")


def infer_audio_extension(data: bytes, default_ext: str = ".wav") -> str:
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return ".wav"
    if len(data) >= 4 and data[:4] == b"fLaC":
        return ".flac"
    if len(data) >= 4 and data[:4] == b"OggS":
        return ".ogg"
    if len(data) >= 3 and (data[:3] == b"ID3" or (data[0] == 0xFF and (data[1] & 0xE0) == 0xE0)):
        return ".mp3"
    if len(data) >= 4 and data[:4] == b"\x1aE\xdf\xa3":
        return ".webm"
    if len(data) >= 8 and data[4:8] == b"ftyp":
        return ".m4a"
    return default_ext


def decode_base64_audio(audio_b64: str, max_mb: int) -> Tuple[bytes, str]:
    raw_b64 = audio_b64.strip()
    if not raw_b64:
        raise InvalidRequestError("audioBase64 must not be empty")

    ext_hint = ".wav"
    match = DATA_URI_RE.match(raw_b64)
    if match:
        mime = match.group(1).lower()
        if not (mime.startswith("audio/") or mime in ("video/webm", "application/ogg")):
            raise UnsupportedMediaError(f"Unsupported audio data URI mime type: {mime}")
        ext_hint = MIME_TO_EXT.get(mime, ".webm" if mime == "video/webm" else ".wav")
        raw_b64 = match.group(2).strip()

    try:
        data = base64.b64decode(raw_b64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise InvalidRequestError(f"Invalid base64 audio encoding: {exc}") from exc

    validate_audio_size(data, max_mb)
    ext = infer_audio_extension(data, default_ext=ext_hint)
    return data, ext


async def read_upload_audio(
    upload: UploadFile,
    *,
    allowed_extensions: Iterable[str],
    max_mb: int,
) -> Tuple[bytes, str]:
    filename = upload.filename or ""
    ext = Path(filename).suffix.lower() if filename else ""
    allowed = {e.lower() for e in allowed_extensions}
    if ext and ext not in allowed:
        raise UnsupportedMediaError(
            f"Unsupported audio extension '{ext}'. Allowed: {sorted(allowed)}"
        )

    content_type = (upload.content_type or "").lower()
    if content_type and not (
        content_type.startswith("audio/")
        or content_type == "video/webm"
        or (content_type == "application/octet-stream" and ext in allowed)
    ):
        raise UnsupportedMediaError(f"Unsupported audio content type: {content_type}")

    max_bytes = max_mb * 1024 * 1024
    data = await upload.read(max_bytes + 1)
    validate_audio_size(data, max_mb)

    resolved_ext = ext if ext else infer_audio_extension(data, default_ext=".wav")
    if resolved_ext not in allowed:
        raise UnsupportedMediaError(
            f"Unsupported audio format '{resolved_ext}'. Allowed: {sorted(allowed)}"
        )
    return data, resolved_ext


@contextlib.contextmanager
def temporary_audio_file(data: bytes, extension: str) -> Iterator[Path]:
    """Write audio bytes to an isolated temp directory with a randomized filename."""
    safe_ext = extension if extension.startswith(".") else f".{extension}"
    with tempfile.TemporaryDirectory(prefix="airoute_audio_") as tmp_dir:
        tmp_path = Path(tmp_dir) / f"{uuid.uuid4().hex}{safe_ext}"
        tmp_path.write_bytes(data)
        yield tmp_path


def probe_audio_duration_ms(audio_path: Path) -> int:
    """Measure audio duration in milliseconds locally without external calls."""
    if audio_path.suffix.lower() == ".wav":
        try:
            with wave.open(str(audio_path), "rb") as wf:
                frames = wf.getnframes()
                rate = wf.getframerate()
                if rate > 0:
                    return int(round((frames / float(rate)) * 1000.0))
        except wave.Error as exc:
            raise InvalidRequestError(f"Invalid WAV audio file: {exc}") from exc

    try:
        import av

        with av.open(str(audio_path)) as container:
            if container.duration is not None:
                return int(round(container.duration / 1000.0))
            for stream in container.streams.audio:
                if stream.duration and stream.time_base:
                    return int(round(float(stream.duration * stream.time_base) * 1000.0))
    except Exception as exc:
        raise InvalidRequestError(f"Unable to decode audio file: {exc}") from exc

    return 0


def decode_audio_to_16k_mono_float32(audio_path: Path) -> Tuple[object, int, float]:
    """Decode local audio container to normalized 16kHz mono float32 waveform for Whisper.

    Returns (waveform_np, duration_ms, rms_energy). Raises InvalidRequestError if unreadable.
    """
    import numpy as np
    import av

    try:
        resampler = av.audio.resampler.AudioResampler(format="flt", layout="mono", rate=16000)
        chunks = []
        with av.open(str(audio_path)) as container:
            audio_streams = [s for s in container.streams if s.type == "audio"]
            if not audio_streams:
                raise InvalidRequestError("Audio file contains no audio stream")
            for frame in container.decode(audio=0):
                for out_frame in resampler.resample(frame):
                    arr = out_frame.to_ndarray()
                    if arr.ndim > 1:
                        arr = arr.mean(axis=0)
                    chunks.append(arr.astype(np.float32, copy=False))
            for out_frame in resampler.resample(None):
                arr = out_frame.to_ndarray()
                if arr.ndim > 1:
                    arr = arr.mean(axis=0)
                chunks.append(arr.astype(np.float32, copy=False))
    except InvalidRequestError:
        raise
    except Exception as exc:
        raise InvalidRequestError(f"Unable to decode audio stream: {exc}") from exc

    if not chunks:
        return np.zeros(0, dtype=np.float32), 0, 0.0

    samples = np.concatenate(chunks).astype(np.float32, copy=False)
    if samples.size == 0:
        return samples, 0, 0.0

    duration_ms = int(round((samples.size / 16000.0) * 1000.0))

    # Remove DC offset and measure raw RMS before normalization
    samples = samples - float(np.mean(samples))
    rms = float(np.sqrt(np.mean(np.square(samples))))
    peak = float(np.max(np.abs(samples)))

    # Gently boost quiet laptop microphone captures without amplifying pure silence
    if rms >= 0.0015 and peak > 1e-5 and peak < 0.55:
        gain = min(10.0, 0.70 / peak)
        samples = np.clip(samples * gain, -1.0, 1.0).astype(np.float32, copy=False)

    return samples, duration_ms, rms


def measure_audio_silence_gaps(
    samples: Any,
    sample_rate: int = 16000,
    pause_threshold_ms: int = 700,
    frame_ms: int = 20,
) -> dict[str, int]:
    """Measure mid-speech silence pauses directly from a 16 kHz mono float32 waveform.

    Leading and trailing silence outside the candidate's first and last audible frames
    are excluded so pre/post-recording delays are not miscounted as speaking pauses.
    """
    import numpy as np

    arr = np.asarray(samples, dtype=np.float32)
    if arr.size == 0 or sample_rate <= 0:
        return {"pauseCount": 0, "longestPauseMs": 0, "activeSpeechMs": 0}

    frame_len = max(1, int(sample_rate * (frame_ms / 1000.0)))
    usable = (arr.size // frame_len) * frame_len
    if usable == 0:
        return {"pauseCount": 0, "longestPauseMs": 0, "activeSpeechMs": 0}

    frames = arr[:usable].reshape(-1, frame_len)
    frame_rms = np.sqrt(np.mean(np.square(frames), axis=1))
    if frame_rms.size == 0:
        return {"pauseCount": 0, "longestPauseMs": 0, "activeSpeechMs": 0}

    p15 = float(np.percentile(frame_rms, 15))
    p85 = float(np.percentile(frame_rms, 85))
    if p85 < 0.015:
        return {"pauseCount": 0, "longestPauseMs": 0, "activeSpeechMs": 0}

    # If recording has clear dynamic range (speech + pauses), separate room noise floor from speech.
    # For steady continuous tones/speech with no pauses (p85 close to p15), keep a low absolute floor.
    if p85 > p15 * 1.45:
        speech_thresh = max(0.022, p15 * 1.65, p15 + (p85 - p15) * 0.20)
    else:
        speech_thresh = 0.015

    voiced = frame_rms >= speech_thresh
    voiced_indices = np.flatnonzero(voiced)
    if voiced_indices.size == 0:
        return {"pauseCount": 0, "longestPauseMs": 0, "activeSpeechMs": 0}

    first_idx = int(voiced_indices[0])
    last_idx = int(voiced_indices[-1])
    span = voiced[first_idx : last_idx + 1]

    # Bridge tiny consonant closures (<= 100 ms) inside continuous words/phrases.
    max_micro_dip_frames = max(1, 100 // frame_ms)
    smoothed = span.copy()
    i = 0
    n = smoothed.size
    while i < n:
        if not smoothed[i]:
            j = i
            while j < n and not smoothed[j]:
                j += 1
            if 0 < i and j < n and (j - i) <= max_micro_dip_frames:
                smoothed[i:j] = True
            i = j
        else:
            i += 1

    pause_count = 0
    longest_pause_ms = 0
    active_frames = int(np.sum(smoothed))

    i = 0
    while i < n:
        if not smoothed[i]:
            j = i
            while j < n and not smoothed[j]:
                j += 1
            gap_ms = (j - i) * frame_ms
            if gap_ms >= pause_threshold_ms:
                pause_count += 1
                if gap_ms > longest_pause_ms:
                    longest_pause_ms = gap_ms
            i = j
        else:
            i += 1

    return {
        "pauseCount": int(pause_count),
        "longestPauseMs": int(longest_pause_ms),
        "activeSpeechMs": int(active_frames * frame_ms),
    }
