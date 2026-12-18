from __future__ import annotations

import re
from typing import Any, Dict, List, Sequence, Tuple


WORD_RE = re.compile(r"\b[\w']+\b", re.UNICODE)
PAUSE_MARKER_RE = re.compile(r"(\.{3,}|\[pause\]|\(pause\)|—)", re.IGNORECASE)

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "could",
    "did", "do", "does", "explain", "for", "from", "had", "has", "have", "how",
    "i", "if", "in", "into", "is", "it", "its", "may", "might", "must", "not",
    "of", "on", "or", "our", "should", "so", "such", "than", "that", "the",
    "their", "them", "then", "there", "these", "they", "this", "to", "was",
    "we", "were", "what", "when", "where", "which", "while", "who", "why",
    "will", "with", "would", "you", "your", "define", "describe", "difference",
    "between", "about", "using", "used", "use", "only", "when", "also",
}


def tokenize_words(text: str) -> List[str]:
    return WORD_RE.findall(text)


def count_filler_words(text: str, filler_words: Sequence[str]) -> Tuple[int, Dict[str, int]]:
    normalized = text.lower()
    matched: Dict[str, int] = {}
    total = 0
    for raw_phrase in filler_words:
        phrase = raw_phrase.strip().lower()
        if not phrase:
            continue
        pattern = re.compile(rf"(?<!\w){re.escape(phrase)}(?!\w)")
        hits = len(pattern.findall(normalized))
        if hits > 0:
            matched[phrase] = hits
            total += hits
    return total, matched


def count_pauses_from_segments(
    segments: Sequence[dict], pause_threshold_ms: int
) -> int:
    if len(segments) < 2:
        return 0
    pauses = 0
    prev_end: float | None = None
    for seg in segments:
        start = seg.get("start")
        end = seg.get("end")
        if start is None or end is None:
            continue
        try:
            start_f = float(start)
            end_f = float(end)
        except (TypeError, ValueError):
            continue
        if prev_end is not None:
            gap_ms = (start_f - prev_end) * 1000.0
            if gap_ms >= pause_threshold_ms:
                pauses += 1
        prev_end = max(prev_end, end_f) if prev_end is not None else end_f
    return pauses


def count_pause_markers(text: str) -> int:
    return len(PAUSE_MARKER_RE.findall(text))


def extract_key_concepts(text: str, max_concepts: int = 12) -> List[str]:
    """Extract ordered unique domain/content keywords for transparent coverage reporting."""
    seen: set[str] = set()
    concepts: List[str] = []
    for token in tokenize_words(text.lower()):
        clean = token.strip("'")
        if len(clean) < 3 or clean in STOPWORDS or clean.isdigit():
            continue
        if clean not in seen:
            seen.add(clean)
            concepts.append(clean)
        if len(concepts) >= max_concepts:
            break
    return concepts


def compute_speaking_continuity(
    *,
    word_count: int,
    duration_ms: int,
    segments: Sequence[dict] | None,
    pause_count: int,
) -> Dict[str, Any]:
    """Compute continuity metrics distinguishing timestamp-measured gaps from text-only estimates."""
    if segments:
        sorted_segs = sorted(
            (s for s in segments if s.get("start") is not None and s.get("end") is not None),
            key=lambda s: float(s["start"]),
        )
        active_ms = 0.0
        longest_pause_ms = 0.0
        prev_end: float | None = None
        for seg in sorted_segs:
            st = float(seg["start"])
            en = float(seg["end"])
            if en > st:
                active_ms += (en - st) * 1000.0
            if prev_end is not None and st > prev_end:
                longest_pause_ms = max(longest_pause_ms, (st - prev_end) * 1000.0)
            prev_end = max(prev_end, en) if prev_end is not None else en

        total_span = float(duration_ms) if duration_ms > 0 else active_ms
        continuity_ratio = round(min(1.0, active_ms / total_span), 3) if total_span > 0 else 0.0
        return {
            "measurementBasis": "MEASURED_SEGMENTS",
            "activeSpeechMs": int(round(active_ms)),
            "longestPauseMs": int(round(longest_pause_ms)),
            "continuityRatio": continuity_ratio,
            "segmentCount": len(sorted_segs),
        }

    # Text-only / duration-only fallback estimate
    estimated_pause_penalty = min(0.6, pause_count * 0.08)
    ratio = round(max(0.1, 1.0 - estimated_pause_penalty), 3) if word_count > 0 else 0.0
    return {
        "measurementBasis": "HEURISTIC_TEXT_ESTIMATE",
        "activeSpeechMs": duration_ms if duration_ms > 0 else None,
        "longestPauseMs": None,
        "continuityRatio": ratio,
        "segmentCount": 0,
    }


def compute_grammar_indicators(transcript: str) -> Dict[str, Any]:
    """Compute lightweight deterministic structural/lexical indicators (not syntactic grading)."""
    words = tokenize_words(transcript)
    raw_sentences = [s.strip() for s in re.split(r"[.!?]+", transcript) if s.strip()]
    sentence_count = max(1, len(raw_sentences)) if words else 0
    avg_words_per_sentence = round(len(words) / sentence_count, 2) if sentence_count > 0 else 0.0

    # Immediate adjacent word repetitions (e.g. "the the", "is is")
    lower_words = [w.lower() for w in words]
    repeated_words = sum(1 for i in range(1, len(lower_words)) if lower_words[i] == lower_words[i - 1])
    short_fragments = sum(1 for s in raw_sentences if 0 < len(tokenize_words(s)) < 4)
    capitalized_starts = sum(1 for s in raw_sentences if s and s[0].isupper())
    cap_ratio = round(capitalized_starts / len(raw_sentences), 3) if raw_sentences else 0.0

    return {
        "measurementBasis": "HEURISTIC_LEXICAL_STRUCTURE",
        "sentenceCount": sentence_count,
        "avgWordsPerSentence": avg_words_per_sentence,
        "repeatedWordCount": repeated_words,
        "shortFragmentCount": short_fragments,
        "capitalizedSentenceRatio": cap_ratio,
        "note": "Deterministic structural/lexical indicators only; no emotional confidence inferred.",
    }
