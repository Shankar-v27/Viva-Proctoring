from __future__ import annotations

import asyncio
import functools
import os
import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, TypeVar

T = TypeVar("T")

_lock = threading.Lock()
_executor: ThreadPoolExecutor | None = None
_max_workers: int = max(1, min(8, int(os.getenv("AI_MAX_WORKERS", "2"))))


def configure_executor(max_workers: int) -> None:
    """Configure bounded worker pool size before first inference dispatch."""
    global _max_workers, _executor
    bounded = max(1, min(8, int(max_workers)))
    with _lock:
        if _executor is None:
            _max_workers = bounded


def get_executor() -> ThreadPoolExecutor:
    global _executor
    with _lock:
        if _executor is None:
            _executor = ThreadPoolExecutor(
                max_workers=_max_workers,
                thread_name_prefix="ai-worker",
            )
        return _executor


def get_max_workers() -> int:
    return _max_workers


async def run_bounded(fn: Callable[..., T], *args: Any, **kwargs: Any) -> T:
    """Run blocking CPU/IO inference inside the bounded worker pool so Uvicorn's loop never stalls."""
    loop = asyncio.get_running_loop()
    bound = functools.partial(fn, *args, **kwargs)
    return await loop.run_in_executor(get_executor(), bound)


def shutdown_executor(wait: bool = False) -> None:
    global _executor
    with _lock:
        ex = _executor
        _executor = None
    if ex is not None:
        ex.shutdown(wait=wait)
