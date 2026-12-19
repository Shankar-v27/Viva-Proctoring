from __future__ import annotations

import time
from typing import Any, Dict, List, Optional

from app.core.config import Settings
from app.models.responses import CommunicationAnalysisResponse
from app.utils.text import (
    compute_grammar_indicators,
    compute_speaking_continuity,
    count_filler_words,
    count_pause_markers,
    count_pauses_from_segments,
    tokenize_words,
)


class CommunicationService:
    """Deterministic speech delivery & fluency analysis (no emotion or psychological profiling)."""

    MODEL_NAME = "lexical-fluency-metrics-v1"

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def analyze(
        self,
        *,
        transcript: str,
        speaking_duration_ms: Optional[int] = None,
        segments: Optional[List[Dict[str, Any]]] = None,
        pause_count_override: Optional[int] = None,
        active_speech_ms: Optional[int] = None,
        longest_pause_ms: Optional[int] = None,
        filler_words_override: Optional[List[str]] = None,
    ) -> CommunicationAnalysisResponse:
        start = time.perf_counter()

        words = tokenize_words(transcript)
        word_count = len(words)

        duration_ms = speaking_duration_ms or 0
        if duration_ms == 0 and segments:
            starts = [float(s["start"]) for s in segments if "start" in s and s["start"] is not None]
            ends = [float(s["end"]) for s in segments if "end" in s and s["end"] is not None]
            if starts and ends and max(ends) >= min(starts):
                duration_ms = int(round((max(ends) - min(starts)) * 1000.0))

        words_per_minute = (
            round(word_count / (duration_ms / 60000.0), 2) if duration_ms > 0 else 0.0
        )

        configured_fillers = filler_words_override or self.settings.filler_words
        filler_count, matched = count_filler_words(transcript, configured_fillers)

        segment_pauses = (
            count_pauses_from_segments(segments, self.settings.pause_threshold_ms)
            if segments
            else 0
        )
        if pause_count_override is not None:
            pause_count = max(pause_count_override, segment_pauses)
        elif segments:
            pause_count = segment_pauses
        else:
            pause_count = count_pause_markers(transcript)

        continuity = compute_speaking_continuity(
            word_count=word_count,
            duration_ms=duration_ms,
            segments=segments,
            pause_count=pause_count,
            audio_active_speech_ms=active_speech_ms,
            audio_longest_pause_ms=longest_pause_ms,
        )
        grammar = compute_grammar_indicators(transcript)

        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
        return CommunicationAnalysisResponse(
            speakingDurationMs=duration_ms,
            wordCount=word_count,
            wordsPerMinute=words_per_minute,
            fillerWordCount=filler_count,
            pauseCount=pause_count,
            fillerWordsMatched=matched,
            configuredFillerWords=list(configured_fillers),
            speakingContinuity=continuity,
            grammarIndicators=grammar,
            measurementDisclaimer=(
                "Duration, word count, WPM, fillers, and segment gaps are measured deterministically; "
                "continuity estimates without segments and lexical grammar indicators are structural heuristics."
            ),
            processingTimeMs=elapsed_ms,
            model=self.MODEL_NAME,
            device="cpu",
            status="COMPLETED",
            memoryIntensive=False,
        )
