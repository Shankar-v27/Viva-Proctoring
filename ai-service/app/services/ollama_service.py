from __future__ import annotations

import json
import re
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.core.config import get_settings
from app.core.exceptions import ModelUnavailableError
from app.core.logging import get_logger

logger = get_logger("airoute.ollama")

# Preferred lightweight-first model resolution order when configured model is not pulled locally
PREFERRED_COMPLETION_MODELS = (
    "qwen2.5:1.5b",
    "llama3.2:1b",
    "qwen2.5:3b",
    "llama3.2:3b",
    "phi3:mini",
    "gemma2:2b",
    "llama3:latest",
)

EMBEDDING_ONLY_HINTS = ("embed", "bge-", "whisper")


class OllamaClient:
    """Client for local Ollama HTTP API (/api/tags and /api/chat). Never calls cloud endpoints."""

    def __init__(self) -> None:
        self.settings = get_settings()

    def _base_url(self) -> str:
        return self.settings.ollama_base_url.rstrip("/")

    def list_local_models(self) -> Tuple[bool, List[str], Optional[str]]:
        """Query local Ollama /api/tags without triggering inference."""
        try:
            with httpx.Client(timeout=3.0) as client:
                resp = client.get(f"{self._base_url()}/api/tags")
                resp.raise_for_status()
                payload = resp.json()
        except Exception as exc:
            return False, [], f"Ollama unreachable at {self._base_url()}: {exc}"

        raw_models = payload.get("models") or []
        names: List[str] = []
        for entry in raw_models:
            if not isinstance(entry, dict):
                continue
            name = str(entry.get("name") or "").strip()
            if not name:
                continue
            caps = [str(c).lower() for c in (entry.get("capabilities") or [])]
            lowered = name.lower()
            if caps and "completion" not in caps:
                continue
            if not caps and any(h in lowered for h in EMBEDDING_ONLY_HINTS):
                continue
            names.append(name)
        return True, names, None

    def resolve_model(self) -> str:
        ok, available, err = self.list_local_models()
        if not ok:
            raise ModelUnavailableError(err or "Local Ollama server is unavailable")
        if not available:
            raise ModelUnavailableError(
                f"Ollama is running at {self._base_url()} but no completion models are installed"
            )

        configured = (self.settings.ollama_model or "").strip()
        if configured:
            for m in available:
                if m == configured or m.split(":")[0] == configured.split(":")[0]:
                    return m

        for pref in PREFERRED_COMPLETION_MODELS:
            if pref in available:
                return pref

        return available[0]

    def chat_json(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
        num_predict: int = 1200,
    ) -> Tuple[Dict[str, Any], str, float]:
        """Execute a structured JSON chat completion against local Ollama."""
        model_name = self.resolve_model()
        t0 = time.perf_counter()
        request_body = {
            "model": model_name,
            "stream": False,
            "format": "json",
            "options": {
                "temperature": temperature,
                "num_predict": num_predict,
            },
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        try:
            with httpx.Client(timeout=self.settings.ollama_timeout_seconds) as client:
                resp = client.post(f"{self._base_url()}/api/chat", json=request_body)
                resp.raise_for_status()
                data = resp.json()
        except httpx.TimeoutException as exc:
            raise ModelUnavailableError(f"Local Ollama timed out using model '{model_name}': {exc}") from exc
        except httpx.HTTPStatusError as exc:
            raise ModelUnavailableError(
                f"Local Ollama error ({exc.response.status_code}) for model '{model_name}': {exc.response.text}"
            ) from exc
        except Exception as exc:
            raise ModelUnavailableError(f"Local Ollama invocation failed: {exc}") from exc

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        content = ((data.get("message") or {}).get("content") or "").strip()
        if not content:
            raise ModelUnavailableError(f"Local Ollama model '{model_name}' returned empty content")

        parsed = self._parse_json_object(content)
        return parsed, model_name, elapsed_ms

    @staticmethod
    def _parse_json_object(raw_text: str) -> Dict[str, Any]:
        cleaned = raw_text.strip()
        if cleaned.startswith("```"):
            cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
            cleaned = re.sub(r"\s*```$", "", cleaned)
        try:
            obj = json.loads(cleaned)
            if isinstance(obj, dict):
                return obj
            if isinstance(obj, list):
                return {"questions": obj}
        except json.JSONDecodeError:
            pass

        match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if match:
            try:
                obj = json.loads(match.group(0))
                if isinstance(obj, dict):
                    return obj
            except json.JSONDecodeError:
                pass
        raise ModelUnavailableError("Local Ollama returned non-JSON structured output")


_ollama_client: Optional[OllamaClient] = None


def get_ollama_client() -> OllamaClient:
    global _ollama_client
    if _ollama_client is None:
        _ollama_client = OllamaClient()
    return _ollama_client
