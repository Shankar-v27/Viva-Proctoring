from __future__ import annotations

import re
from typing import Dict, List, Sequence, Tuple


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
