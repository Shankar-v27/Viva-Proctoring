from __future__ import annotations

import math
import os
import threading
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

    _yunet_lock = threading.Lock()
    _sface_lock = threading.Lock()

    def __init__(self, settings: Settings, registry: ModelRegistry) -> None:
        self.settings = settings
        self.registry = registry
        self.device = "cpu"  # OpenCV & CPU ONNX Runtime run reliably on 8 GB CPU machines

        self.registry.register_descriptor(
            "vision_face_yunet",
            self._yunet_path().name,
            device="cpu",
            memory_intensive=False,
        )
        self.registry.register_descriptor(
            "vision_face_sface",
            Path(settings.vision_face_embedding_onnx).name,
            device="cpu",
            memory_intensive=False,
        )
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

    def _yunet_path(self) -> Path:
        override = os.getenv("VISION_FACE_YUNET_ONNX", "").strip()
        if override:
            return Path(override)
        return Path(self.settings.vision_face_embedding_onnx).parent / "face_detection_yunet_2023mar.onnx"

    def _load_yunet_detector(self) -> Optional[Any]:
        onnx_path = self._yunet_path()
        if not onnx_path.is_file() or not hasattr(cv2, "FaceDetectorYN"):
            return None

        score_thresh = float(self.settings.vision_face_confidence_threshold)

        def _loader() -> Any:
            return cv2.FaceDetectorYN.create(
                str(onnx_path),
                "",
                (320, 320),
                score_thresh,
                0.3,
                5000,
            )

        return self.registry.get_or_load(
            "vision_face_yunet",
            onnx_path.name,
            "cpu",
            _loader,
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

    @staticmethod
    def _enhance_low_light(image: np.ndarray) -> np.ndarray:
        lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
        l_eq = clahe.apply(l_ch)
        enhanced = cv2.cvtColor(cv2.merge((l_eq, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
        inv_gamma = 1.0 / 1.4
        table = np.array([((i / 255.0) ** inv_gamma) * 255.0 for i in range(256)], dtype=np.uint8)
        return cv2.LUT(enhanced, table)

    def _detect_faces_internal(
        self, image: np.ndarray, prefer_high_capability: bool = False
    ) -> Tuple[List[Dict[str, Any]], List[Optional[np.ndarray]], str]:
        if image is None or image.size == 0 or image.shape[0] < 16 or image.shape[1] < 16:
            return [], [], "invalid-image"

        h, w = image.shape[:2]
        gray_check = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        if float(np.std(gray_check)) < 2.0:
            # Uniform/blank frame (e.g. covered webcam lens or solid color canvas)
            yunet_name = self._yunet_path().name
            return [], [], (f"opencv-yunet-{yunet_name}" if self._yunet_path().is_file() else "opencv-haarcascade-frontalface-default")

        yunet = self._load_yunet_detector()
        if yunet is not None:
            scale = 960.0 / float(max(h, w)) if max(h, w) > 960 else 1.0
            work_img = (
                cv2.resize(image, (int(round(w * scale)), int(round(h * scale))), interpolation=cv2.INTER_LINEAR)
                if scale < 1.0
                else image
            )
            wh, ww = work_img.shape[:2]
            score_thresh = float(self.settings.vision_face_confidence_threshold)

            with self._yunet_lock:
                yunet.setInputSize((ww, wh))
                if hasattr(yunet, "setScoreThreshold"):
                    yunet.setScoreThreshold(score_thresh)
                _, raw_faces = yunet.detect(work_img)
                if (raw_faces is None or len(raw_faces) == 0) and float(np.mean(gray_check)) < 75.0:
                    enhanced = self._enhance_low_light(work_img)
                    _, raw_faces = yunet.detect(enhanced)

            faces: List[Dict[str, Any]] = []
            rows: List[Optional[np.ndarray]] = []
            if raw_faces is not None and len(raw_faces) > 0:
                inv_scale = 1.0 / scale
                items: List[Tuple[float, int, Dict[str, Any], np.ndarray]] = []
                for det in raw_faces:
                    conf = float(det[14]) if len(det) > 14 else 0.0
                    if conf < score_thresh:
                        continue
                    scaled_row = det.astype(np.float32).copy()
                    scaled_row[:14] = scaled_row[:14] * inv_scale
                    x1 = max(0, int(round(float(scaled_row[0]))))
                    y1 = max(0, int(round(float(scaled_row[1]))))
                    bw = min(w - x1, int(round(float(scaled_row[2]))))
                    bh = min(h - y1, int(round(float(scaled_row[3]))))
                    if bw < 16 or bh < 16:
                        continue
                    landmarks = [
                        [int(round(float(scaled_row[4 + idx * 2]))), int(round(float(scaled_row[5 + idx * 2])))]
                        for idx in range(5)
                    ]
                    items.append((
                        conf,
                        bw * bh,
                        {
                            "label": "face",
                            "confidence": round(min(1.0, max(0.0, conf)), 4),
                            "bbox": [x1, y1, bw, bh],
                            "landmarks": landmarks,
                        },
                        scaled_row,
                    ))
                items.sort(key=lambda t: (t[1], t[0]), reverse=True)
                for _conf, _area, face_dict, row in items:
                    faces.append(face_dict)
                    rows.append(row)
            return faces, rows, f"opencv-yunet-{self._yunet_path().name}"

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
                faces = []
                rows = []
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
                            rows.append(None)
                return faces, rows, "opencv-res10-300x300-ssd"

        cascade = self._load_haar_cascade()
        gray = cv2.equalizeHist(gray_check)
        min_dim = max(24, int(min(h, w) * 0.08))
        rects, _reject_levels, weights = cascade.detectMultiScale3(
            gray,
            scaleFactor=1.1,
            minNeighbors=5,
            minSize=(min_dim, min_dim),
            outputRejectLevels=True,
        )

        faces = []
        rows = []
        if len(rects) > 0:
            for idx, (x, y, bw, bh) in enumerate(rects):
                raw_w = float(weights[idx]) if len(weights) > idx else 1.0
                conf = round(1.0 / (1.0 + math.exp(-0.5 * raw_w)), 4)
                faces.append(
                    {
                        "label": "face",
                        "confidence": conf,
                        "bbox": [int(x), int(y), int(bw), int(bh)],
                    }
                )
                rows.append(None)
        return faces, rows, "opencv-haarcascade-frontalface-default"

    def _detect_faces(
        self, image: np.ndarray, prefer_high_capability: bool = False
    ) -> Tuple[List[Dict[str, Any]], str]:
        faces, _rows, model_name = self._detect_faces_internal(
            image, prefer_high_capability=prefer_high_capability
        )
        return faces, model_name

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
        probe_row: Optional[np.ndarray] = None,
        ref_row: Optional[np.ndarray] = None,
    ) -> Tuple[float, str]:
        sface = self._load_sface_recognizer()
        if sface is not None:
            with self._sface_lock:
                probe_aligned = (
                    sface.alignCrop(probe_img, probe_row)
                    if probe_row is not None
                    else cv2.resize(self._crop_face(probe_img, probe_bbox), (112, 112))
                )
                ref_aligned = (
                    sface.alignCrop(ref_img, ref_row)
                    if ref_row is not None
                    else cv2.resize(self._crop_face(ref_img, ref_bbox), (112, 112))
                )
                feat1 = sface.feature(probe_aligned)
                feat2 = sface.feature(ref_aligned)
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

        # YOLOX ONNX models expect BGR NCHW float32
        blob = np.ascontiguousarray(padded.transpose((2, 0, 1))[np.newaxis, ...], dtype=np.float32)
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
            if hasattr(cv2.dnn, "NMSBoxesBatched"):
                indices = cv2.dnn.NMSBoxesBatched(
                    boxes,
                    scores,
                    class_ids,
                    self.settings.vision_object_confidence_threshold,
                    self.settings.vision_object_nms_threshold,
                )
            else:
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
                            "classId": int(class_ids[idx]),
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

        if workload_type in {"FACE_DETECTION", "MULTIPLE_FACE_DETECTION", "STUDENT_ABSENCE_DETECTION"}:
            faces, _rows, model_name = self._detect_faces_internal(image, prefer_high_capability=prefer_high)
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
            elif workload_type == "STUDENT_ABSENCE_DETECTION":
                status = "NO_FACE_DETECTED" if not face_present else ("MULTIPLE_FACES_DETECTED" if multiple_faces else "FACE_DETECTED")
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
            faces, probe_rows, detector_name = self._detect_faces_internal(
                image, prefer_high_capability=prefer_high
            )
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
                    method="sface_onnx_cosine" if self._load_sface_recognizer() is not None else "local_face_comparison",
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
                    method="sface_onnx_cosine" if self._load_sface_recognizer() is not None else "local_face_comparison",
                    reason="MULTIPLE_FACES_IN_FRAME",
                    detections=faces,
                    processingTimeMs=elapsed_ms,
                    model=detector_name,
                    device=self.device,
                    memoryIntensive=False,
                )

            ref_img = reference_image
            if ref_img is None and candidate_id:
                repo_root = Path(__file__).resolve().parents[3]
                candidate_dirs = [
                    Path(self.settings.enrolled_faces_dir),
                    repo_root / "backend" / "data" / "evidence" / "enrolled_faces",
                    repo_root / "data" / "evidence" / "enrolled_faces",
                ]
                for search_dir in candidate_dirs:
                    if search_dir.is_dir():
                        ref_img = find_enrolled_face_image(
                            candidate_id,
                            search_dir,
                            self.settings.allowed_image_extensions,
                        )
                        if ref_img is not None:
                            break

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
                    method="sface_onnx_cosine" if self._load_sface_recognizer() is not None else "local_face_comparison",
                    reason="NO_REFERENCE_IMAGE",
                    detections=faces,
                    processingTimeMs=elapsed_ms,
                    model=detector_name,
                    device=self.device,
                    memoryIntensive=False,
                )

            ref_faces, ref_rows, _ = self._detect_faces_internal(
                ref_img, prefer_high_capability=prefer_high
            )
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
                    method="sface_onnx_cosine" if self._load_sface_recognizer() is not None else "local_face_comparison",
                    reason="NO_FACE_IN_REFERENCE",
                    detections=faces,
                    processingTimeMs=elapsed_ms,
                    model=detector_name,
                    device=self.device,
                    memoryIntensive=False,
                )

            if len(ref_faces) > 1:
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
                    method="sface_onnx_cosine" if self._load_sface_recognizer() is not None else "local_face_comparison",
                    reason="MULTIPLE_FACES_IN_REFERENCE",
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
                probe_row=probe_rows[0] if probe_rows else None,
                ref_row=ref_rows[0] if ref_rows else None,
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
