from __future__ import annotations

import base64
from pathlib import Path

import numpy as np

from app.core.config import get_settings


FIXTURES = Path(__file__).resolve().parent / "fixtures"


def _b64(filename: str) -> str:
    return base64.b64encode((FIXTURES / filename).read_bytes()).decode("ascii")


def test_face_detection_single_face_json_and_multipart(client):
    resp_json = client.post(
        "/vision/analyze",
        json={
            "workloadType": "FACE_DETECTION",
            "imageBase64": _b64("single_face.jpg"),
            "candidateId": "STU-001",
        },
    )
    assert resp_json.status_code == 200
    data = resp_json.json()
    assert data["faceCount"] == 1
    assert data["facesDetected"] == 1
    assert data["facePresent"] is True
    assert data["multipleFaces"] is False
    assert data["confidence"] > 0.0
    assert data["status"] == "FACE_DETECTED"
    assert data["timestamp"]
    assert data["processingTimeMs"] >= 0

    with (FIXTURES / "single_face.jpg").open("rb") as f:
        resp_mp = client.post(
            "/vision/analyze",
            data={"workloadType": "FACE_DETECTION", "candidateId": "STU-001"},
            files={"file": ("frame.jpg", f, "image/jpeg")},
        )
    assert resp_mp.status_code == 200
    assert resp_mp.json()["facesDetected"] == 1


def test_face_detection_no_face(client):
    resp = client.post(
        "/vision/analyze",
        json={"workloadType": "FACE_DETECTION", "imageBase64": _b64("no_face.jpg")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["faceCount"] == 0
    assert data["facePresent"] is False
    assert data["multipleFaces"] is False
    assert data["status"] == "NO_FACE_DETECTED"


def test_multiple_face_detection(client):
    resp = client.post(
        "/vision/analyze",
        json={
            "workloadType": "MULTIPLE_FACE_DETECTION",
            "imageBase64": _b64("multiple_faces.jpg"),
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["faceCount"] >= 2
    assert data["facesDetected"] >= 2
    assert data["multipleFaces"] is True
    assert data["status"] == "MULTIPLE_FACES_DETECTED"


def test_identity_verification_no_reference_returns_controlled_state(client, tmp_path, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "enrolled_faces_dir", str(tmp_path))

    resp = client.post(
        "/vision/analyze",
        json={
            "workloadType": "IDENTITY_VERIFICATION",
            "imageBase64": _b64("single_face.jpg"),
            "candidateId": "STU-UNKNOWN",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["verified"] is False
    assert data["confidence"] == 0.0
    assert data["reason"] == "NO_REFERENCE_IMAGE"


def test_identity_verification_with_enrolled_reference(client, tmp_path, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "enrolled_faces_dir", str(tmp_path))
    enrolled = tmp_path / "STU-101.jpg"
    enrolled.write_bytes((FIXTURES / "single_face.jpg").read_bytes())

    resp = client.post(
        "/vision/analyze",
        json={
            "workloadType": "IDENTITY_VERIFICATION",
            "imageBase64": _b64("single_face.jpg"),
            "candidateId": "STU-101",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["verified"] is True
    assert data["confidence"] >= settings.identity_similarity_threshold
    assert data["method"] in {"sface_onnx_cosine", "local_face_comparison"}
    assert data["status"] == "VERIFIED"


def test_identity_verification_rejects_multiple_faces_in_reference(client):
    resp = client.post(
        "/vision/analyze",
        json={
            "workloadType": "IDENTITY_VERIFICATION",
            "imageBase64": _b64("single_face.jpg"),
            "referenceImageBase64": _b64("multiple_faces.jpg"),
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["verified"] is False
    assert data["status"] == "UNVERIFIED_INVALID_REFERENCE"
    assert data["reason"] == "MULTIPLE_FACES_IN_REFERENCE"


def test_object_detection_missing_model_returns_503(client, tmp_path, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(
        settings, "vision_object_onnx_path", str(tmp_path / "missing_yolox.onnx")
    )

    resp = client.post(
        "/vision/analyze",
        json={
            "workloadType": "OBJECT_DETECTION",
            "imageBase64": _b64("single_face.jpg"),
        },
    )
    assert resp.status_code == 503
    assert resp.json()["error"] == "MODEL_UNAVAILABLE"


def test_object_detection_with_onnx_session(client, monkeypatch):
    from app.services.vision_service import VisionService

    class _FakeInput:
        name = "images"
        shape = [1, 3, 416, 416]

    class _FakeSession:
        def get_inputs(self):
            return [_FakeInput()]

        def run(self, _outputs, _feeds):
            # [1, 1, 85] post-decoded prediction for 'cell phone' (COCO class 67)
            pred = np.zeros((1, 1, 85), dtype=np.float32)
            pred[0, 0, 0] = 208.0
            pred[0, 0, 1] = 208.0
            pred[0, 0, 2] = 80.0
            pred[0, 0, 3] = 120.0
            pred[0, 0, 4] = 0.92
            pred[0, 0, 5 + 67] = 0.95
            return [pred]

    monkeypatch.setattr(VisionService, "_load_object_session", lambda self: _FakeSession())

    resp = client.post(
        "/vision/analyze",
        json={
            "workloadType": "OBJECT_DETECTION",
            "imageBase64": _b64("single_face.jpg"),
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert "cell phone" in data["detectedObjects"]
    assert data["status"] == "UNAUTHORIZED_OBJECT_DETECTED"
    assert data["verified"] is False


def test_vision_invalid_and_unsupported_requests(client, monkeypatch):
    # Missing imageBase64
    resp_missing = client.post(
        "/vision/analyze",
        json={"workloadType": "FACE_DETECTION"},
    )
    assert resp_missing.status_code == 400

    # Invalid base64
    resp_bad_b64 = client.post(
        "/vision/analyze",
        json={"workloadType": "FACE_DETECTION", "imageBase64": "not-valid-base64!!!"},
    )
    assert resp_bad_b64.status_code == 400

    # Path traversal candidateId
    resp_trav = client.post(
        "/vision/analyze",
        json={
            "workloadType": "IDENTITY_VERIFICATION",
            "imageBase64": _b64("single_face.jpg"),
            "candidateId": "../../secret",
        },
    )
    assert resp_trav.status_code == 400

    # Unsupported file upload
    resp_unsupported = client.post(
        "/vision/analyze",
        data={"workloadType": "FACE_DETECTION"},
        files={"file": ("notes.txt", b"hello world", "text/plain")},
    )
    assert resp_unsupported.status_code == 400

    # Oversized file upload (413)
    settings = get_settings()
    monkeypatch.setattr(settings, "max_image_size_mb", 1)
    oversized = b"\xff\xd8\xff" + (b"\x00" * (1024 * 1024 + 64))
    resp_large = client.post(
        "/vision/analyze",
        data={"workloadType": "FACE_DETECTION"},
        files={"file": ("huge.jpg", oversized, "image/jpeg")},
    )
    assert resp_large.status_code == 413


def test_object_detection_real_yolox_onnx_when_present(client):
    """Runs real ONNX Runtime YOLOX-Nano inference when yolox_nano.onnx is present."""
    settings = get_settings()
    if not Path(settings.vision_object_onnx_path).is_file():
        return

    resp = client.post(
        "/vision/analyze",
        json={
            "workloadType": "OBJECT_DETECTION",
            "imageBase64": _b64("single_face.jpg"),
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert "person" in data["detectedObjects"]
    assert data["model"] == Path(settings.vision_object_onnx_path).name
    assert data["processingTimeMs"] > 0
