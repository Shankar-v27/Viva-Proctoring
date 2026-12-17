from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.core.model_registry import get_model_registry  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture(autouse=True)
def reset_registry():
    get_model_registry().clear()
    yield
    get_model_registry().clear()


@pytest.fixture
def client():
    app = create_app()
    return TestClient(app)
