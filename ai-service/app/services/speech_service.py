from __future__ import annotations

import inspect
import math
import time
from pathlib import Path
from typing import Any, List, Optional

from app.core.config import Settings
from app.core.exceptions import ModelUnavailableError, ProcessingError
from app.core.model_registry import ModelRegistry
from app.models.responses import SpeechSegment, SpeechTranscriptionResponse
from app.utils.audio import (
    decode_audio_to_16k_mono_float32,
    measure_audio_silence_gaps,
    probe_audio_duration_ms,
    temporary_audio_file,
)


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
        try:
            model = self._load_whisper(key, model_size, mem_intensive)
        except ModelUnavailableError:
            # Graceful local fallback when base.en isn't cached offline but tiny.en is available
            if key != "speech_lightweight" and model_size != self.settings.speech_lightweight_model:
                key = "speech_lightweight"
                model_size = self.settings.speech_lightweight_model
                mem_intensive = False
                model = self._load_whisper(key, model_size, mem_intensive)
            else:
                raise

        with temporary_audio_file(audio_bytes, extension) as audio_path:
            measured_duration_ms = probe_audio_duration_ms(audio_path)
            duration_ms = measured_duration_ms or duration_ms_hint or 0

            try:
                lang_arg = language.strip() if language and language.strip() else None
                transcribe_params = inspect.signature(model.transcribe).parameters
                supports_tuned_args = "vad_parameters" in transcribe_params

                audio_input: Any = str(audio_path)
                rms_energy = 0.0
                gap_metrics: dict[str, int] | None = None
                try:
                    waveform, decoded_dur_ms, rms_energy = decode_audio_to_16k_mono_float32(audio_path)
                    if getattr(waveform, "size", 0) > 0:
                        if supports_tuned_args:
                            audio_input = waveform
                        if duration_ms == 0 and decoded_dur_ms > 0:
                            duration_ms = decoded_dur_ms
                        gap_metrics = measure_audio_silence_gaps(
                            waveform,
                            pause_threshold_ms=self.settings.pause_threshold_ms,
                        )
                except Exception:
                    audio_input = str(audio_path)

                def _run_whisper(use_vad: bool) -> tuple[List[SpeechSegment], List[str], List[float], Any, int, int]:
                    if supports_tuned_args:
                        kwargs: dict[str, Any] = {
                            "language": lang_arg,
                            "beam_size": 5 if mem_intensive else 3,
                            "best_of": 5 if mem_intensive else 3,
                            "temperature": 0.0,
                            "condition_on_previous_text": False,
                            "no_speech_threshold": 0.6,
                            "vad_filter": use_vad,
                        }
                        if "word_timestamps" in transcribe_params:
                            kwargs["word_timestamps"] = True
                        if use_vad:
                            kwargs["vad_parameters"] = {
                                "threshold": 0.35,
                                "min_silence_duration_ms": 400,
                                "speech_pad_ms": 200,
                            }
                        if lang_arg is None or lang_arg.lower().startswith("en"):
                            kwargs["initial_prompt"] = (
                                "Um, uh, uhm, er, ah, hmm, like, you know, actually, basically. "
                                "Technical computer science and engineering viva examination answer."
                            )
                        segments_iter, run_info = model.transcribe(audio_input, **kwargs)
                    else:
                        segments_iter, run_info = model.transcribe(
                            str(audio_path),
                            language=lang_arg,
                            beam_size=1 if not mem_intensive else 3,
                            vad_filter=use_vad,
                        )

                    run_segments: List[SpeechSegment] = []
                    run_texts: List[str] = []
                    run_confs: List[float] = []
                    word_pause_count = 0
                    word_longest_pause_ms = 0
                    prev_word_end: Optional[float] = None
                    pause_thresh_ms = self.settings.pause_threshold_ms

                    for idx, seg in enumerate(segments_iter):
                        seg_text = (seg.text or "").strip()
                        if seg_text:
                            run_texts.append(seg_text)
                        seg_words = getattr(seg, "words", None) or []
                        for w in seg_words:
                            w_start = getattr(w, "start", None)
                            w_end = getattr(w, "end", None)
                            if w_start is None or w_end is None:
                                continue
                            if prev_word_end is not None:
                                gap_ms = int(round((float(w_start) - prev_word_end) * 1000.0))
                                if gap_ms >= pause_thresh_ms:
                                    word_pause_count += 1
                                    if gap_ms > word_longest_pause_ms:
                                        word_longest_pause_ms = gap_ms
                            prev_word_end = max(prev_word_end, float(w_end)) if prev_word_end is not None else float(w_end)

                        avg_lp = getattr(seg, "avg_logprob", None)
                        no_sp = getattr(seg, "no_speech_prob", None)
                        if avg_lp is not None:
                            run_confs.append(min(1.0, max(0.0, math.exp(float(avg_lp)))))
                        run_segments.append(
                            SpeechSegment(
                                id=idx,
                                start=round(float(seg.start), 3),
                                end=round(float(seg.end), 3),
                                text=seg_text,
                                avgLogprob=round(float(avg_lp), 4) if avg_lp is not None else None,
                                noSpeechProb=round(float(no_sp), 4) if no_sp is not None else None,
                            )
                        )
                    return run_segments, run_texts, run_confs, run_info, word_pause_count, word_longest_pause_ms

                segments, text_parts, confidences, info, word_pauses, word_longest_ms = _run_whisper(use_vad=True)

                # If Silero VAD clipped quiet audible laptop mic speech, retry once without VAD
                if (
                    supports_tuned_args
                    and not " ".join(text_parts).strip()
                    and rms_energy >= 0.004
                    and duration_ms >= 400
                ):
                    segments, text_parts, confidences, info, word_pauses, word_longest_ms = _run_whisper(use_vad=False)

                if word_pauses > 0:
                    if gap_metrics is None:
                        gap_metrics = {
                            "pauseCount": word_pauses,
                            "longestPauseMs": word_longest_ms,
                            "activeSpeechMs": max(0, duration_ms - word_longest_ms),
                        }
                    else:
                        gap_metrics["pauseCount"] = max(gap_metrics["pauseCount"], word_pauses)
                        gap_metrics["longestPauseMs"] = max(gap_metrics["longestPauseMs"], word_longest_ms)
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
            pauseCount=gap_metrics["pauseCount"] if gap_metrics is not None else None,
            longestPauseMs=gap_metrics["longestPauseMs"] if gap_metrics is not None else None,
            activeSpeechMs=gap_metrics["activeSpeechMs"] if gap_metrics is not None else None,
            processingTimeMs=elapsed_ms,
            model=f"faster-whisper/{model_size}",
            device=self.device,
            status="COMPLETED",
            memoryIntensive=mem_intensive,
        )
