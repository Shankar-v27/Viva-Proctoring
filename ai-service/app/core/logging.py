from __future__ import annotations

import json
import logging
import sys
from datetime import datetime, timezone
from typing import Any


class StructuredFormatter(logging.Formatter):
    """Privacy-safe structured JSON log formatter."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        for key in (
            "request_id",
            "workload_type",
            "processing_time_ms",
            "model",
            "device",
            "status",
            "error_code",
        ):
            val = getattr(record, key, None)
            if val is not None:
                payload[key] = val
        return json.dumps(payload, default=str)


def setup_logging(level: str = "INFO") -> logging.Logger:
    root = logging.getLogger("airoute_viva")
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    if not root.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(StructuredFormatter())
        root.addHandler(handler)
    root.propagate = False
    return root


def get_logger(name: str = "airoute_viva") -> logging.Logger:
    return logging.getLogger(name)


def log_inference(
    logger: logging.Logger,
    *,
    request_id: str,
    workload_type: str,
    processing_time_ms: float,
    model: str,
    device: str,
    status: str,
    error_code: str | None = None,
) -> None:
    """Emit structured inference audit log without any raw media or PII."""
    level = logging.INFO if error_code is None else logging.WARNING
    logger.log(
        level,
        "inference_event",
        extra={
            "request_id": request_id,
            "workload_type": workload_type,
            "processing_time_ms": round(processing_time_ms, 2),
            "model": model,
            "device": device,
            "status": status,
            "error_code": error_code,
        },
    )
