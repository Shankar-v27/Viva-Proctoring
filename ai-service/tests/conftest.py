from __future__ import annotations

import ctypes
import os
import sys
from pathlib import Path

# Prevent Windows OpenMP thread-pool deadlocks and redundant hub checks during multi-runtime tests
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("OFFLINE_MODE", "true")

import cv2
import onnxruntime as _ort  # noqa: F401 - load before torch
import pytest
from fastapi.testclient import TestClient

cv2.setNumThreads(0)

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.core.model_registry import get_model_registry  # noqa: E402
from app.main import create_app  # noqa: E402


class _Win32CleanExitPlugin:
    def __init__(self) -> None:
        self.exitstatus: int | None = None

    def pytest_sessionfinish(self, session: pytest.Session, exitstatus: int) -> None:
        self.exitstatus = int(exitstatus)

    @pytest.hookimpl(trylast=True)
    def pytest_unconfigure(self, config: pytest.Config) -> None:
        # Work around Windows DLL_PROCESS_DETACH deadlock between OpenCV and PyTorch worker threads
        if sys.platform == "win32" and self.exitstatus is not None:
            sys.stdout.flush()
            sys.stderr.flush()
            kernel32 = ctypes.windll.kernel32
            kernel32.GetCurrentProcess.restype = ctypes.c_void_p
            kernel32.TerminateProcess.argtypes = [ctypes.c_void_p, ctypes.c_uint]
            kernel32.TerminateProcess(kernel32.GetCurrentProcess(), self.exitstatus)


@pytest.fixture(scope="session", autouse=True)
def _register_win32_clean_exit(request: pytest.FixtureRequest) -> None:
    if sys.platform == "win32" and not request.config.pluginmanager.has_plugin("win32_clean_exit"):
        request.config.pluginmanager.register(_Win32CleanExitPlugin(), name="win32_clean_exit")


@pytest.fixture(autouse=True)
def reset_registry():
    get_model_registry().clear()
    yield
    get_model_registry().clear()


@pytest.fixture(scope="session")
def client():
    app = create_app()
    with TestClient(app) as test_client:
        yield test_client
