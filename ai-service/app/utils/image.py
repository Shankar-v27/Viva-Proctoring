from __future__ import annotations

import base64
import binascii
import re
from pathlib import Path
from typing import Iterable, Optional

import cv2
import numpy as np
from fastapi import UploadFile

from app.core.exceptions import (
    FileTooLargeError,
    InvalidRequestError,
    UnsupportedMediaError,
)


CANDIDATE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
DATA_URI_RE = re.compile(r"^data:([^;]+);base64,(.*)$", re.DOTALL)


def validate_image_size(data: bytes, max_mb: int) -> None:
    if not data:
        raise InvalidRequestError("Image payload is empty")
    max_bytes = max_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise FileTooLargeError(f"Image exceeds maximum allowed size of {max_mb} MB")


def decode_base64_image(image_b64: str, max_mb: int) -> np.ndarray:
    raw_b64 = image_b64.strip()
    if not raw_b64:
        raise InvalidRequestError("imageBase64 must not be empty")

    match = DATA_URI_RE.match(raw_b64)
    if match:
        mime = match.group(1).lower()
        if not mime.startswith("image/"):
            raise UnsupportedMediaError(f"Unsupported image data URI mime type: {mime}")
        raw_b64 = match.group(2).strip()

    try:
        data = base64.b64decode(raw_b64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise InvalidRequestError(f"Invalid base64 image encoding: {exc}") from exc

    validate_image_size(data, max_mb)
    return decode_image_bytes(data)


async def read_upload_image(
    upload: UploadFile,
    *,
    allowed_extensions: Iterable[str],
    max_mb: int,
) -> np.ndarray:
    filename = upload.filename or ""
    ext = Path(filename).suffix.lower() if filename else ""
    allowed = {e.lower() for e in allowed_extensions}
    if ext and ext not in allowed:
        raise UnsupportedMediaError(
            f"Unsupported image extension '{ext}'. Allowed: {sorted(allowed)}"
        )

    content_type = (upload.content_type or "").lower()
    if content_type and not (
        content_type.startswith("image/")
        or (content_type == "application/octet-stream" and ext in allowed)
    ):
        raise UnsupportedMediaError(f"Unsupported image content type: {content_type}")

    # Read up to max_bytes + 1 so oversized uploads fail fast without unbounded buffering
    max_bytes = max_mb * 1024 * 1024
    data = await upload.read(max_bytes + 1)
    validate_image_size(data, max_mb)
    return decode_image_bytes(data)


def decode_image_bytes(data: bytes) -> np.ndarray:
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None or img.size == 0:
        raise InvalidRequestError("Unable to decode valid image from supplied bytes")
    return img


def find_enrolled_face_image(
    candidate_id: Optional[str], enrolled_dir: Path, allowed_extensions: Iterable[str]
) -> Optional[np.ndarray]:
    """Safely look up an enrolled reference image for a candidateId without path traversal."""
    if not candidate_id:
        return None
    cleaned = candidate_id.strip()
    if not CANDIDATE_ID_RE.match(cleaned):
        raise InvalidRequestError(
            "candidateId must contain only alphanumeric characters, '-' or '_' (max 64 chars)"
        )

    if not enrolled_dir.exists() or not enrolled_dir.is_dir():
        return None

    base_resolved = enrolled_dir.resolve()
    for ext in allowed_extensions:
        candidate_path = (base_resolved / f"{cleaned}{ext}").resolve()
        if candidate_path.parent != base_resolved:
            continue
        if candidate_path.is_file():
            data = candidate_path.read_bytes()
            return decode_image_bytes(data)
    return None
