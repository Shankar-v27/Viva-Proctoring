from __future__ import annotations

import math
import time
from pathlib import Path
from typing import Any, List, Optional

from app.core.config import Settings
from app.core.exceptions import ModelUnavailableError, ProcessingError
from app.core.model_registry import ModelRegistry
from app.models.responses import SpeechSegment, SpeechTranscriptionResponse
from app.utils.audio import probe_audio_duration_ms, temporary_audio_file


class SpeechService:
    """Local Speech-to-Text service powered by faster-whisper (CTranslate2)."""

    def __init__(self, settings: Settings, registry: ModelRegistry) -> None:
        self.settings = settings
        self.registry = registry
        self.device = settings.resolve_device()

        self.registry.register_descriptor(
            "speech_lightweight",
            f"faster-whisper/{settings.speech_lightweight_model}",
            device=self.device,
            memory_intensive=False,
        )
        self.registry.register_descriptor(
            "speech_high",
            f"faster-whisper/{settings.speech_high_model}",
            device=self.device,
            memory_intensive=True,
        )

    def _select_model_spec(self, execution_path: Optional[str]) -> tuple[str, str, bool]:
        path = (execution_path or "").upper()
        if path == "HIGHER_CAPABILITY_LOCAL":
            model_size = self.settings.speech_high_model
            key = (
                "speech_lightweight"
                if model_size == self.settings.speech_lightweight_model
                else "speech_high"
            )
            return key, model_size, True
        return (
            "speech_lightweight",
            self.settings.speech_lightweight_model,
            False,
        )

    def _load_whisper(self, key: str, model_size: str, memory_intensive: bool) -> Any:
        def _loader() -> Any:
            try:
                from faster_whisper import WhisperModel
            except ImportError as exc:
                raise ModelUnavailableError(
                    "faster-whisper package is not installed in this environment"
                ) from exc

            cache_dir = Path(self.settings.speech_model_cache_dir)
            cache_dir.mkdir(parents=True, exist_ok=True)
            compute_type = self.settings.speech_compute_type
            if self.device == "cuda" and compute_type == "int8":
                compute_type = "float16"

            try:
                return WhisperModel(
                    model_size,
                    device=self.device,
                    compute_type=compute_type,
                    cpu_threads=self.settings.speech_cpu_threads,
                    download_root=str(cache_dir),
                    local_files_only=self.settings.offline_mode,
                )
            except Exception as exc:
                raise ModelUnavailableError(
                    f"Required local speech model '{model_size}' is unavailable: {exc}"
                ) from exc

        return self.registry.get_or_load(
            key,
            f"faster-whisper/{model_size}",
            self.device,
            _loader,
            memory_intensive=memory_intensive,
        )

    def transcribe(
        self,
        *,
        audio_bytes: bytes,
        extension: str,
        language: Optional[str] = "en",
        duration_ms_hint: Optional[int] = None,
        execution_path: Optional[str] = None,
    ) -> SpeechTranscriptionResponse:
        start = time.perf_counter()
        key, model_size, mem_intensive = self._select_model_spec(execution_path)
        model = self._load_whisper(key, model_size, mem_intensive)

        with temporary_audio_file(audio_bytes, extension) as audio_path:
            measured_duration_ms = probe_audio_duration_ms(audio_path)
            duration_ms = measured_duration_ms or duration_ms_hint or 0

            try:
                lang_arg = language.strip() if language and language.strip() else None
                segments_iter, info = model.transcribe(
                    str(audio_path),
                    language=lang_arg,
                    beam_size=1 if not mem_intensive else 3,
                    vad_filter=True,
                )
                segments: List[SpeechSegment] = []
                text_parts: List[str] = []
                confidences: List[float] = []

                for idx, seg in enumerate(segments_iter):
                    seg_text = (seg.text or "").strip()
                    if seg_text:
                        text_parts.append(seg_text)
                    avg_lp = getattr(seg, "avg_logprob", None)
                    no_sp = getattr(seg, "no_speech_prob", None)
                    if avg_lp is not None:
                        confidences.append(min(1.0, max(0.0, math.exp(float(avg_lp)))))
                    segments.append(
                        SpeechSegment(
                            id=idx,
                            start=round(float(seg.start), 3),
                            end=round(float(seg.end), 3),
                            text=seg_text,
                            avgLogprob=round(float(avg_lp), 4) if avg_lp is not None else None,
                            noSpeechProb=round(float(no_sp), 4) if no_sp is not None else None,
                        )
                    )
            except ModelUnavailableError:
                raise
            except Exception as exc:
                raise ProcessingError(f"Speech transcription failed: {exc}") from exc

        full_text = " ".join(text_parts).strip()
        avg_conf = round(sum(confidences) / len(confidences), 4) if confidences else 0.0
        detected_lang = getattr(info, "language", None) or (language or "en")
        if duration_ms == 0 and getattr(info, "duration", None):
            duration_ms = int(round(float(info.duration) * 1000.0))

        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
        return SpeechTranscriptionResponse(
            transcript=full_text,
            confidence=avg_conf,
            durationMs=duration_ms,
            text=full_text,
            language=detected_lang,
            segments=segments,
            processingTimeMs=elapsed_ms,
            model=f"faster-whisper/{model_size}",
            device=self.device,
            status="COMPLETED",
            memoryIntensive=mem_intensive,
        )
