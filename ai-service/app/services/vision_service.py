from __future__ import annotations

import math
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

from app.core.config import Settings
from app.core.exceptions import InvalidRequestError, ModelUnavailableError
from app.core.model_registry import ModelRegistry
from app.models.responses import VisionAnalysisResponse
from app.utils.image import find_enrolled_face_image


# Standard 80 COCO class names (Apache-2.0 YOLOX / ONNX COCO models)
COCO_CLASSES: Tuple[str, ...] = (
    "person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck",
    "boat", "traffic light", "fire hydrant", "stop sign", "parking meter", "bench",
    "bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra",
    "giraffe", "backpack", "umbrella", "handbag", "tie", "suitcase", "frisbee",
    "skis", "snowboard", "sports ball", "kite", "baseball bat", "baseball glove",
    "skateboard", "surfboard", "tennis racket", "bottle", "wine glass", "cup",
    "fork", "knife", "spoon", "bowl", "banana", "apple", "sandwich", "orange",
    "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "chair", "couch",
    "potted plant", "bed", "dining table", "toilet", "tv", "laptop", "mouse",
    "remote", "keyboard", "cell phone", "microwave", "oven", "toaster", "sink",
    "refrigerator", "book", "clock", "vase", "scissors", "teddy bear",
    "hair drier", "toothbrush",
)


class VisionService:
    """Local OpenCV + ONNX Runtime vision analysis for PS5 proctoring workloads."""

    def __init__(self, settings: Settings, registry: ModelRegistry) -> None:
        self.settings = settings
        self.registry = registry
        self.device = "cpu"  # OpenCV & CPU ONNX Runtime run reliably on 8 GB CPU machines

        self.registry.register_descriptor(
            "vision_face_haar",
            "opencv-haarcascade-frontalface-default",
            device="cpu",
            memory_intensive=False,
        )
        self.registry.register_descriptor(
            "vision_object_onnx",
            Path(settings.vision_object_onnx_path).name,
            device="cpu",
            memory_intensive=False,
        )

    def _load_haar_cascade(self) -> cv2.CascadeClassifier:
        def _loader() -> cv2.CascadeClassifier:
            xml_path = str(Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml")
            cascade = cv2.CascadeClassifier(xml_path)
            if cascade.empty():
                raise ModelUnavailableError("Failed to load OpenCV Haar cascade face detector")
            return cascade

        return self.registry.get_or_load(
            "vision_face_haar",
            "opencv-haarcascade-frontalface-default",
            "cpu",
            _loader,
            memory_intensive=False,
        )

    def _load_dnn_face_net(self) -> Optional[cv2.dnn.Net]:
        proto = Path(self.settings.vision_face_dnn_prototxt)
        model = Path(self.settings.vision_face_dnn_model)
        if not (proto.is_file() and model.is_file()):
            return None

        def _loader() -> cv2.dnn.Net:
            return cv2.dnn.readNetFromCaffe(str(proto), str(model))

        return self.registry.get_or_load(
            "vision_face_dnn",
            "opencv-res10-300x300-ssd",
            "cpu",
            _loader,
            memory_intensive=False,
        )

    def _load_sface_recognizer(self) -> Optional[Any]:
        onnx_path = Path(self.settings.vision_face_embedding_onnx)
        if not onnx_path.is_file() or not hasattr(cv2, "FaceRecognizerSF"):
            return None

        def _loader() -> Any:
            return cv2.FaceRecognizerSF.create(str(onnx_path), "")

        return self.registry.get_or_load(
            "vision_face_sface",
            onnx_path.name,
            "cpu",
            _loader,
            memory_intensive=False,
        )

    def _load_object_session(self) -> Any:
        onnx_path = Path(self.settings.vision_object_onnx_path)
        if not onnx_path.is_file():
            raise ModelUnavailableError(
                f"Required local object detection ONNX model not found at '{onnx_path}'. "
                "Place a COCO YOLOX-Nano ONNX model at VISION_OBJECT_ONNX_PATH."
            )

        def _loader() -> Any:
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = 1
            opts.inter_op_num_threads = 1
            return ort.InferenceSession(
                str(onnx_path),
                sess_options=opts,
                providers=["CPUExecutionProvider"],
            )

        return self.registry.get_or_load(
            "vision_object_onnx",
            onnx_path.name,
            "cpu",
            _loader,
            memory_intensive=False,
        )

    def _detect_faces(
        self, image: np.ndarray, prefer_high_capability: bool = False
    ) -> Tuple[List[Dict[str, Any]], str]:
        h, w = image.shape[:2]

        if prefer_high_capability:
            net = self._load_dnn_face_net()
            if net is not None:
                blob = cv2.dnn.blobFromImage(
                    cv2.resize(image, (300, 300)),
                    1.0,
                    (300, 300),
                    (104.0, 177.0, 123.0),
                )
                net.setInput(blob)
                detections = net.forward()
                faces: List[Dict[str, Any]] = []
                for i in range(detections.shape[2]):
                    conf = float(detections[0, 0, i, 2])
                    if conf >= self.settings.vision_face_confidence_threshold:
                        box = detections[0, 0, i, 3:7] * np.array([w, h, w, h])
                        x1, y1, x2, y2 = box.astype(int)
                        x1, y1 = max(0, x1), max(0, y1)
                        x2, y2 = min(w, x2), min(h, y2)
                        if x2 > x1 and y2 > y1:
                            faces.append(
                                {
                                    "label": "face",
                                    "confidence": round(conf, 4),
                                    "bbox": [int(x1), int(y1), int(x2 - x1), int(y2 - y1)],
                                }
                            )
                return faces, "opencv-res10-300x300-ssd"

        cascade = self._load_haar_cascade()
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        gray = cv2.equalizeHist(gray)
        min_dim = max(24, int(min(h, w) * 0.08))
        rects, _reject_levels, weights = cascade.detectMultiScale3(
            gray,
            scaleFactor=1.1,
            minNeighbors=5,
            minSize=(min_dim, min_dim),
            outputRejectLevels=True,
        )

        faces = []
        if len(rects) > 0:
            for idx, (x, y, bw, bh) in enumerate(rects):
                raw_w = float(weights[idx]) if len(weights) > idx else 1.0
                # Map Haar stage weight smoothly into [0.5, 0.99]
                conf = round(1.0 / (1.0 + math.exp(-0.5 * raw_w)), 4)
                faces.append(
                    {
                        "label": "face",
                        "confidence": conf,
                        "bbox": [int(x), int(y), int(bw), int(bh)],
                    }
                )
        return faces, "opencv-haarcascade-frontalface-default"

    @staticmethod
    def _crop_face(image: np.ndarray, bbox: List[int]) -> np.ndarray:
        x, y, bw, bh = bbox
        h, w = image.shape[:2]
        x1 = max(0, x)
        y1 = max(0, y)
        x2 = min(w, x + bw)
        y2 = min(h, y + bh)
        return image[y1:y2, x1:x2]

    def _compare_faces(
        self,
        probe_img: np.ndarray,
        probe_bbox: List[int],
        ref_img: np.ndarray,
        ref_bbox: List[int],
    ) -> Tuple[float, str]:
        sface = self._load_sface_recognizer()
        if sface is not None:
            probe_crop = cv2.resize(self._crop_face(probe_img, probe_bbox), (112, 112))
            ref_crop = cv2.resize(self._crop_face(ref_img, ref_bbox), (112, 112))
            feat1 = sface.feature(probe_crop)
            feat2 = sface.feature(ref_crop)
            cos_sim = float(sface.match(feat1, feat2, cv2.FaceRecognizerSF_FR_COSINE))
            normalized = max(0.0, min(1.0, (cos_sim + 1.0) / 2.0))
            return round(normalized, 4), "sface_onnx_cosine"

        # Lightweight local face comparison (CLAHE grayscale spatial cosine + histogram correlation)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))

        def _prepare(img: np.ndarray, bbox: List[int]) -> Tuple[np.ndarray, np.ndarray]:
            crop = self._crop_face(img, bbox)
            gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
            resized = cv2.resize(gray, (64, 64), interpolation=cv2.INTER_AREA)
            eq = clahe.apply(resized)
            vec = eq.astype(np.float32).flatten()
            vec = vec - np.mean(vec)
            norm = np.linalg.norm(vec)
            if norm > 1e-6:
                vec /= norm
            hist = cv2.calcHist([eq], [0], None, [32], [0, 256])
            cv2.normalize(hist, hist)
            return vec, hist

        vec1, hist1 = _prepare(probe_img, probe_bbox)
        vec2, hist2 = _prepare(ref_img, ref_bbox)
        spatial_cos = max(0.0, float(np.dot(vec1, vec2)))
        hist_corr = max(0.0, float(cv2.compareHist(hist1, hist2, cv2.HISTCMP_CORREL)))
        combined = 0.65 * spatial_cos + 0.35 * hist_corr
        return round(max(0.0, min(1.0, combined)), 4), "local_face_comparison"

    def _detect_objects_yolox(self, image: np.ndarray) -> Tuple[List[Dict[str, Any]], str]:
        session = self._load_object_session()
        input_meta = session.get_inputs()[0]
        input_shape = input_meta.shape
        in_h = int(input_shape[2]) if isinstance(input_shape[2], int) else 416
        in_w = int(input_shape[3]) if isinstance(input_shape[3], int) else 416

        orig_h, orig_w = image.shape[:2]
        ratio = min(in_h / float(orig_h), in_w / float(orig_w))
        resized = cv2.resize(
            image,
            (int(orig_w * ratio), int(orig_h * ratio)),
            interpolation=cv2.INTER_LINEAR,
        )
        padded = np.full((in_h, in_w, 3), 114, dtype=np.uint8)
        padded[: resized.shape[0], : resized.shape[1]] = resized

        # YOLOX ONNX models expect BGR or RGB NCHW float32
        blob = padded.transpose((2, 0, 1))[np.newaxis, ...].astype(np.float32)
        outputs = session.run(None, {input_meta.name: blob})
        predictions = outputs[0][0]  # shape: [N, 85]

        # Build YOLOX grid/strides for decoding if raw grid outputs are returned
        strides = [8, 16, 32]
        expected_anchors = sum((in_h // s) * (in_w // s) for s in strides)
        if predictions.shape[0] == expected_anchors and predictions.shape[1] >= 85:
            grids = []
            expanded_strides = []
            for stride in strides:
                hs, ws = in_h // stride, in_w // stride
                xv, yv = np.meshgrid(np.arange(ws), np.arange(hs))
                grid = np.stack((xv, yv), 2).reshape(1, -1, 2)
                grids.append(grid)
                expanded_strides.append(np.full((*grid.shape[:2], 1), stride))
            grids_np = np.concatenate(grids, 1)[0]
            strides_np = np.concatenate(expanded_strides, 1)[0]
            predictions = predictions.copy()
            predictions[:, :2] = (predictions[:, :2] + grids_np) * strides_np
            predictions[:, 2:4] = np.exp(predictions[:, 2:4]) * strides_np

        boxes: List[List[int]] = []
        scores: List[float] = []
        class_ids: List[int] = []

        allowed_classes = {c.lower() for c in self.settings.vision_proctoring_objects}
        obj_conf = predictions[:, 4:5]
        cls_scores = predictions[:, 5:]
        combined_scores = obj_conf * cls_scores
        best_cls = np.argmax(combined_scores, axis=1)
        best_score = combined_scores[np.arange(len(predictions)), best_cls]

        mask = best_score >= self.settings.vision_object_confidence_threshold
        for pred, cid, sc in zip(predictions[mask], best_cls[mask], best_score[mask]):
            if cid >= len(COCO_CLASSES):
                continue
            label = COCO_CLASSES[int(cid)]
            if allowed_classes and label.lower() not in allowed_classes:
                continue
            cx, cy, bw, bh = pred[:4]
            x1 = max(0, int((cx - bw / 2.0) / ratio))
            y1 = max(0, int((cy - bh / 2.0) / ratio))
            w_box = max(1, int(bw / ratio))
            h_box = max(1, int(bh / ratio))
            boxes.append([x1, y1, w_box, h_box])
            scores.append(float(sc))
            class_ids.append(int(cid))

        detections: List[Dict[str, Any]] = []
        if boxes:
            indices = cv2.dnn.NMSBoxes(
                boxes,
                scores,
                self.settings.vision_object_confidence_threshold,
                self.settings.vision_object_nms_threshold,
            )
            if len(indices) > 0:
                for idx in np.array(indices).flatten():
                    detections.append(
                        {
                            "label": COCO_CLASSES[class_ids[idx]],
                            "confidence": round(scores[idx], 4),
                            "bbox": boxes[idx],
                        }
                    )

        model_name = Path(self.settings.vision_object_onnx_path).name
        return detections, model_name

    def analyze(
        self,
        *,
        workload_type: str,
        image: np.ndarray,
        candidate_id: Optional[str] = None,
        reference_image: Optional[np.ndarray] = None,
        execution_path: Optional[str] = None,
    ) -> VisionAnalysisResponse:
        start = time.perf_counter()
        timestamp = datetime.now(timezone.utc).isoformat()
        prefer_high = (execution_path or "").upper() == "HIGHER_CAPABILITY_LOCAL"

        if workload_type in {"FACE_DETECTION", "MULTIPLE_FACE_DETECTION"}:
            faces, model_name = self._detect_faces(image, prefer_high_capability=prefer_high)
            face_count = len(faces)
            multiple_faces = face_count > 1
            face_present = face_count > 0
            avg_conf = (
                round(sum(f["confidence"] for f in faces) / face_count, 4)
                if face_count > 0
                else 0.0
            )
            if workload_type == "MULTIPLE_FACE_DETECTION":
                status = (
                    "MULTIPLE_FACES_DETECTED"
                    if multiple_faces
                    else ("NORMAL" if face_present else "NO_FACE_DETECTED")
                )
            else:
                status = (
                    "MULTIPLE_FACES_DETECTED"
                    if multiple_faces
                    else ("FACE_DETECTED" if face_present else "NO_FACE_DETECTED")
                )

            elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
            return VisionAnalysisResponse(
                verified=face_count == 1,
                faceCount=face_count,
                detectedObjects=[],
                confidence=avg_conf,
                status=status,
                workloadType=workload_type,
                facesDetected=face_count,
                multipleFaces=multiple_faces,
                facePresent=face_present,
                timestamp=timestamp,
                detections=faces,
                processingTimeMs=elapsed_ms,
                model=model_name,
                device=self.device,
                memoryIntensive=False,
            )

        if workload_type == "IDENTITY_VERIFICATION":
            faces, detector_name = self._detect_faces(image, prefer_high_capability=prefer_high)
            face_count = len(faces)
            multiple_faces = face_count > 1
            face_present = face_count > 0

            if face_count == 0:
                elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
                return VisionAnalysisResponse(
                    verified=False,
                    faceCount=0,
                    detectedObjects=[],
                    confidence=0.0,
                    status="UNVERIFIED_NO_FACE",
                    workloadType=workload_type,
                    facesDetected=0,
                    multipleFaces=False,
                    facePresent=False,
                    timestamp=timestamp,
                    method="local_face_comparison",
                    reason="NO_FACE_IN_FRAME",
                    detections=[],
                    processingTimeMs=elapsed_ms,
                    model=detector_name,
                    device=self.device,
                    memoryIntensive=False,
                )

            if face_count > 1:
                elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
                return VisionAnalysisResponse(
                    verified=False,
                    faceCount=face_count,
                    detectedObjects=[],
                    confidence=0.0,
                    status="UNVERIFIED_MULTIPLE_FACES",
                    workloadType=workload_type,
                    facesDetected=face_count,
                    multipleFaces=True,
                    facePresent=True,
                    timestamp=timestamp,
                    method="local_face_comparison",
                    reason="MULTIPLE_FACES_IN_FRAME",
                    detections=faces,
                    processingTimeMs=elapsed_ms,
                    model=detector_name,
                    device=self.device,
                    memoryIntensive=False,
                )

            ref_img = reference_image
            if ref_img is None:
                ref_img = find_enrolled_face_image(
                    candidate_id,
                    Path(self.settings.enrolled_faces_dir),
                    self.settings.allowed_image_extensions,
                )

            if ref_img is None:
                elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
                return VisionAnalysisResponse(
                    verified=False,
                    faceCount=1,
                    detectedObjects=[],
                    confidence=0.0,
                    status="UNVERIFIED_NO_REFERENCE",
                    workloadType=workload_type,
                    facesDetected=1,
                    multipleFaces=False,
                    facePresent=True,
                    timestamp=timestamp,
                    method="local_face_comparison",
                    reason="NO_REFERENCE_IMAGE",
                    detections=faces,
                    processingTimeMs=elapsed_ms,
                    model=detector_name,
                    device=self.device,
                    memoryIntensive=False,
                )

            ref_faces, _ = self._detect_faces(ref_img, prefer_high_capability=prefer_high)
            if not ref_faces:
                elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
                return VisionAnalysisResponse(
                    verified=False,
                    faceCount=1,
                    detectedObjects=[],
                    confidence=0.0,
                    status="UNVERIFIED_INVALID_REFERENCE",
                    workloadType=workload_type,
                    facesDetected=1,
                    multipleFaces=False,
                    facePresent=True,
                    timestamp=timestamp,
                    method="local_face_comparison",
                    reason="NO_FACE_IN_REFERENCE",
                    detections=faces,
                    processingTimeMs=elapsed_ms,
                    model=detector_name,
                    device=self.device,
                    memoryIntensive=False,
                )

            similarity, method = self._compare_faces(
                image,
                faces[0]["bbox"],
                ref_img,
                ref_faces[0]["bbox"],
            )
            verified = similarity >= self.settings.identity_similarity_threshold
            elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
            return VisionAnalysisResponse(
                verified=verified,
                faceCount=1,
                detectedObjects=[],
                confidence=similarity,
                status="VERIFIED" if verified else "IDENTITY_MISMATCH",
                workloadType=workload_type,
                facesDetected=1,
                multipleFaces=False,
                facePresent=True,
                timestamp=timestamp,
                method=method,
                reason=None if verified else "SIMILARITY_BELOW_THRESHOLD",
                detections=faces,
                processingTimeMs=elapsed_ms,
                model=f"{detector_name}+{method}",
                device=self.device,
                memoryIntensive=False,
            )

        if workload_type == "OBJECT_DETECTION":
            detections, model_name = self._detect_objects_yolox(image)
            labels = [d["label"] for d in detections]
            unauthorized = [
                d for d in detections if d["label"] != "person"
            ]
            person_count = sum(1 for lbl in labels if lbl == "person")
            proctoring_alert = bool(unauthorized) or person_count > 1

            avg_conf = (
                round(sum(d["confidence"] for d in detections) / len(detections), 4)
                if detections
                else 1.0
            )
            status = "UNAUTHORIZED_OBJECT_DETECTED" if proctoring_alert else "CLEAR"
            elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
            return VisionAnalysisResponse(
                verified=not proctoring_alert,
                faceCount=person_count,
                detectedObjects=sorted(set(labels)),
                confidence=avg_conf,
                status=status,
                workloadType=workload_type,
                facesDetected=person_count,
                multipleFaces=person_count > 1,
                facePresent=person_count > 0,
                timestamp=timestamp,
                detections=detections,
                processingTimeMs=elapsed_ms,
                model=model_name,
                device=self.device,
                memoryIntensive=False,
            )

        raise InvalidRequestError(f"Unsupported vision workloadType: {workload_type}")
