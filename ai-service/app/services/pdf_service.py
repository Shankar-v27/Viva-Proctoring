from __future__ import annotations

import threading
import time
from typing import Any, Dict, List, Optional

import numpy as np
import pymupdf

from app.core.config import get_settings
from app.core.exceptions import FileTooLargeError, UnsupportedMediaError
from app.core.logging import get_logger

logger = get_logger("airoute.pdf")


class PdfExtractionService:
    """Local PDF text extraction using PyMuPDF with RapidOCR fallback for scanned PDFs."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self._ocr_engine: Any = None
        self._ocr_lock = threading.Lock()
        self._ocr_init_error: Optional[str] = None

    def _get_ocr_engine(self) -> Any:
        if self._ocr_engine is not None:
            return self._ocr_engine
        with self._ocr_lock:
            if self._ocr_engine is not None:
                return self._ocr_engine
            try:
                from rapidocr_onnxruntime import RapidOCR

                self._ocr_engine = RapidOCR()
                self._ocr_init_error = None
                return self._ocr_engine
            except Exception as exc:
                self._ocr_init_error = str(exc)
                logger.warning("RapidOCR unavailable: %s", exc)
                return None

    def extract_pdf(self, pdf_bytes: bytes, filename: str = "document.pdf") -> Dict[str, Any]:
        t0 = time.perf_counter()
        max_bytes = self.settings.max_pdf_size_mb * 1024 * 1024
        if not pdf_bytes:
            raise UnsupportedMediaError("Uploaded PDF file is empty")
        if len(pdf_bytes) > max_bytes:
            raise FileTooLargeError(f"PDF exceeds maximum size of {self.settings.max_pdf_size_mb} MB")
        if not pdf_bytes.lstrip().startswith(b"%PDF-"):
            raise UnsupportedMediaError("Invalid file content: missing %PDF- header")

        try:
            doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
        except Exception as exc:
            return {
                "status": "FAILED",
                "extractionMethod": "NONE",
                "pageCount": 0,
                "scannedPdf": False,
                "extractedText": "",
                "charCount": 0,
                "errorMessage": f"Malformed or unreadable PDF ({filename}): {exc}",
                "processingTimeMs": round((time.perf_counter() - t0) * 1000.0, 2),
            }

        try:
            if doc.is_encrypted:
                return {
                    "status": "FAILED",
                    "extractionMethod": "NONE",
                    "pageCount": len(doc),
                    "scannedPdf": False,
                    "extractedText": "",
                    "charCount": 0,
                    "errorMessage": "PDF is encrypted or password-protected and cannot be extracted",
                    "processingTimeMs": round((time.perf_counter() - t0) * 1000.0, 2),
                }

            page_count = len(doc)
            if page_count == 0:
                return {
                    "status": "FAILED",
                    "extractionMethod": "NONE",
                    "pageCount": 0,
                    "scannedPdf": False,
                    "extractedText": "",
                    "charCount": 0,
                    "errorMessage": "PDF contains zero pages",
                    "processingTimeMs": round((time.perf_counter() - t0) * 1000.0, 2),
                }

            page_texts: List[str] = []
            for idx, page in enumerate(doc):
                txt = (page.get_text("text") or "").strip()
                if txt:
                    page_texts.append(f"--- Page {idx + 1} ---\n{txt}")

            combined_text = "\n\n".join(page_texts).strip()
            non_ws_chars = len("".join(combined_text.split()))
            avg_chars_per_page = non_ws_chars / max(1, page_count)

            if avg_chars_per_page >= self.settings.pdf_ocr_min_chars_per_page:
                return {
                    "status": "EXTRACTED",
                    "extractionMethod": "PYMUPDF",
                    "pageCount": page_count,
                    "scannedPdf": False,
                    "extractedText": combined_text,
                    "charCount": len(combined_text),
                    "errorMessage": None,
                    "processingTimeMs": round((time.perf_counter() - t0) * 1000.0, 2),
                }

            # Likely scanned / image-based PDF -> run local OCR
            ocr_engine = self._get_ocr_engine()
            if ocr_engine is None:
                if combined_text:
                    return {
                        "status": "EXTRACTED",
                        "extractionMethod": "PYMUPDF",
                        "pageCount": page_count,
                        "scannedPdf": True,
                        "extractedText": combined_text,
                        "charCount": len(combined_text),
                        "errorMessage": f"Scanned PDF detected; OCR engine unavailable ({self._ocr_init_error})",
                        "processingTimeMs": round((time.perf_counter() - t0) * 1000.0, 2),
                    }
                return {
                    "status": "FAILED",
                    "extractionMethod": "OCR",
                    "pageCount": page_count,
                    "scannedPdf": True,
                    "extractedText": "",
                    "charCount": 0,
                    "errorMessage": f"Scanned PDF contains no embedded text and local OCR is unavailable ({self._ocr_init_error})",
                    "processingTimeMs": round((time.perf_counter() - t0) * 1000.0, 2),
                }

            ocr_pages: List[str] = []
            max_ocr_pages = min(page_count, 25)
            for idx in range(max_ocr_pages):
                page = doc[idx]
                pix = page.get_pixmap(dpi=150, alpha=False)
                img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
                result, _ = ocr_engine(img)
                if result:
                    lines = [str(row[1]).strip() for row in result if len(row) >= 2 and str(row[1]).strip()]
                    if lines:
                        ocr_pages.append(f"--- Page {idx + 1} (OCR) ---\n" + "\n".join(lines))

            ocr_text = "\n\n".join(ocr_pages).strip()
            final_text = ocr_text if ocr_text else combined_text
            if not final_text:
                return {
                    "status": "FAILED",
                    "extractionMethod": "OCR",
                    "pageCount": page_count,
                    "scannedPdf": True,
                    "extractedText": "",
                    "charCount": 0,
                    "errorMessage": "No readable text could be extracted from scanned PDF pages",
                    "processingTimeMs": round((time.perf_counter() - t0) * 1000.0, 2),
                }

            return {
                "status": "OCR_EXTRACTED",
                "extractionMethod": "OCR",
                "pageCount": page_count,
                "scannedPdf": True,
                "extractedText": final_text,
                "charCount": len(final_text),
                "errorMessage": None,
                "processingTimeMs": round((time.perf_counter() - t0) * 1000.0, 2),
            }
        finally:
            doc.close()


_pdf_service: Optional[PdfExtractionService] = None


def get_pdf_service() -> PdfExtractionService:
    global _pdf_service
    if _pdf_service is None:
        _pdf_service = PdfExtractionService()
    return _pdf_service
