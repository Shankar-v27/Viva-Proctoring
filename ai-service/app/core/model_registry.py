from __future__ import annotations

import threading
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Optional


@dataclass
class ModelStatus:
    name: str
    loaded: bool = False
    device: str = "cpu"
    load_time_ms: Optional[float] = None
    last_error: Optional[str] = None
    memory_intensive: bool = False


class ModelRegistry:
    """Thread-safe lazy-loading registry that avoids preloading heavy models."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._instances: Dict[str, Any] = {}
        self._statuses: Dict[str, ModelStatus] = {}

    def register_descriptor(
        self, key: str, name: str, device: str = "cpu", memory_intensive: bool = False
    ) -> None:
        with self._lock:
            if key not in self._statuses:
                self._statuses[key] = ModelStatus(
                    name=name,
                    loaded=False,
                    device=device,
                    memory_intensive=memory_intensive,
                )

    def get_or_load(
        self,
        key: str,
        model_name: str,
        device: str,
        loader: Callable[[], Any],
        memory_intensive: bool = False,
    ) -> Any:
        with self._lock:
            existing = self._instances.get(key)
            if existing is not None:
                return existing

            import time

            start = time.perf_counter()
            try:
                instance = loader()
            except Exception as exc:
                self._statuses[key] = ModelStatus(
                    name=model_name,
                    loaded=False,
                    device=device,
                    last_error=str(exc),
                    memory_intensive=memory_intensive,
                )
                raise

            elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
            self._instances[key] = instance
            self._statuses[key] = ModelStatus(
                name=model_name,
                loaded=True,
                device=device,
                load_time_ms=elapsed_ms,
                last_error=None,
                memory_intensive=memory_intensive,
            )
            return instance

    def status_snapshot(self) -> Dict[str, dict]:
        with self._lock:
            return {
                key: {
                    "name": st.name,
                    "loaded": st.loaded,
                    "device": st.device,
                    "loadTimeMs": st.load_time_ms,
                    "lastError": st.last_error,
                    "memoryIntensive": st.memory_intensive,
                }
                for key, st in self._statuses.items()
            }

    def clear(self) -> None:
        with self._lock:
            self._instances.clear()
            for st in self._statuses.values():
                st.loaded = False
                st.load_time_ms = None
                st.last_error = None


_registry = ModelRegistry()


def get_model_registry() -> ModelRegistry:
    return _registry
