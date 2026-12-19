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


def test_face_occlusion_detected_for_lower_eyes_and_person_cover(client, monkeypatch):
    import cv2
    from app.services.vision_service import VisionService

    raw_img = cv2.imread(str(FIXTURES / "single_face.jpg"))
    assert raw_img is not None
    h, w = raw_img.shape[:2]

    # Locate face bbox first
    yunet = cv2.FaceDetectorYN.create(
        str(Path(__file__).resolve().parents[1] / "models" / "face_detection_yunet_2023mar.onnx"),
        "",
        (w, h),
        0.5,
        0.3,
        5000,
    )
    _, dets = yunet.detect(raw_img)
    assert dets is not None and len(dets) > 0
    fx, fy, fw, fh = [int(v) for v in dets[0][:4]]

    # 1. Cover lower face (hand/object over mouth + nose)
    lower_occ = raw_img.copy()
    cv2.rectangle(lower_occ, (fx - 4, fy + int(fh * 0.44)), (fx + fw + 4, fy + fh + 4), (150, 175, 205), -1)
    _, enc_low = cv2.imencode(".jpg", lower_occ)
    resp_low = client.post(
        "/vision/analyze",
        json={"workloadType": "FACE_DETECTION", "imageBase64": base64.b64encode(enc_low.tobytes()).decode("ascii")},
    )
    assert resp_low.status_code == 200
    d_low = resp_low.json()
    assert d_low["faceOccluded"] is True
    assert d_low["status"] == "FACE_OCCLUDED"
    assert d_low["occlusionReason"] == "LOWER_FACE_COVERED"

    # 2. Cover eyes (hand/object over eyes)
    eyes_occ = raw_img.copy()
    cv2.rectangle(eyes_occ, (fx - 4, fy), (fx + fw + 4, fy + int(fh * 0.54)), (150, 175, 205), -1)
    _, enc_eyes = cv2.imencode(".jpg", eyes_occ)
    resp_eyes = client.post(
        "/vision/analyze",
        json={"workloadType": "FACE_DETECTION", "imageBase64": base64.b64encode(enc_eyes.tobytes()).decode("ascii")},
    )
    assert resp_eyes.status_code == 200
    d_eyes = resp_eyes.json()
    assert d_eyes["faceOccluded"] is True
    assert d_eyes["status"] == "FACE_OCCLUDED"
    assert d_eyes["occlusionReason"] == "EYES_COVERED"

    # 3. Full face covered so YuNet sees 0 faces while YOLOX sees person in seat
    monkeypatch.setattr(
        VisionService,
        "_detect_faces_internal",
        lambda self, image, prefer_high_capability=False: ([], [], "opencv-yunet-mock"),
    )
    monkeypatch.setattr(
        VisionService,
        "_detect_objects_yolox",
        lambda self, image: ([{"label": "person", "classId": 0, "confidence": 0.91, "bbox": [40, 20, 180, 240]}], "yolox_tiny.onnx"),
    )
    resp_full = client.post(
        "/vision/analyze",
        json={"workloadType": "FACE_DETECTION", "imageBase64": _b64("single_face.jpg")},
    )
    assert resp_full.status_code == 200
    d_full = resp_full.json()
    assert d_full["faceOccluded"] is True
    assert d_full["status"] == "FACE_OCCLUDED"


def test_head_pose_looking_away_and_frontal_center(client, monkeypatch):
    from app.services.vision_service import VisionService

    # Normal straight face -> CENTER, lookingAway False
    resp_center = client.post(
        "/vision/analyze",
        json={"workloadType": "FACE_DETECTION", "imageBase64": _b64("single_face.jpg")},
    )
    assert resp_center.status_code == 200
    dc = resp_center.json()
    assert dc["lookingAway"] is False
    assert dc["faceOccluded"] is False
    assert dc["gazeDirection"] == "CENTER"

    # Turned head (nose shifted strongly right relative to eye/mouth center)
    turned_face = {
        "label": "face",
        "confidence": 0.91,
        "bbox": [110, 40, 60, 70],
        "landmarks": [
            [128, 63],  # viewer-left eye
            [148, 63],  # viewer-right eye
            [147, 78],  # nose shifted near viewer-right eye
            [129, 90],  # mouth left
            [147, 89],  # mouth right
        ],
    }
    monkeypatch.setattr(
        VisionService,
        "_detect_faces_internal",
        lambda self, image, prefer_high_capability=False: ([turned_face], [None], "opencv-yunet-mock"),
    )
    monkeypatch.setattr(
        VisionService,
        "_assess_face_occlusion",
        lambda self, image, face_dict: (False, None),
    )

    resp_away = client.post(
        "/vision/analyze",
        json={"workloadType": "FACE_DETECTION", "imageBase64": _b64("single_face.jpg")},
    )
    assert resp_away.status_code == 200
    da = resp_away.json()
    assert da["lookingAway"] is True
    assert da["status"] == "LOOKING_AWAY"
    assert da["gazeDirection"] == "RIGHT"
