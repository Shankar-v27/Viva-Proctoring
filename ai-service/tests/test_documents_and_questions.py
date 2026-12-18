from __future__ import annotations

import io
from unittest.mock import patch

import pymupdf
from PIL import Image, ImageDraw
from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)


def _make_text_pdf(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text, fontsize=14)
    buf = doc.tobytes()
    doc.close()
    return buf


def _make_encrypted_pdf(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text, fontsize=14)
    buf = doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw="owner", user_pw="secret")
    doc.close()
    return buf


def _make_scanned_image_pdf(text: str) -> bytes:
    img = Image.new("RGB", (600, 180), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.text((30, 60), text, fill=(0, 0, 0))
    img_bytes = io.BytesIO()
    img.save(img_bytes, format="PNG")

    doc = pymupdf.open()
    page = doc.new_page(width=600, height=180)
    page.insert_image(page.rect, stream=img_bytes.getvalue())
    buf = doc.tobytes()
    doc.close()
    return buf


def test_extract_valid_text_pdf():
    pdf_bytes = _make_text_pdf("Operating Systems: Virtual memory uses page tables and TLB caching.")
    resp = client.post(
        "/documents/extract-pdf",
        files={"file": ("os_notes.pdf", pdf_bytes, "application/pdf")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "EXTRACTED"
    assert data["extractionMethod"] == "PYMUPDF"
    assert data["scannedPdf"] is False
    assert "Virtual memory" in data["extractedText"]


def test_reject_non_pdf_bytes():
    resp = client.post(
        "/documents/extract-pdf",
        files={"file": ("fake.pdf", b"NOT_A_PDF_HEADER", "application/pdf")},
    )
    assert resp.status_code == 400


def test_encrypted_pdf_returns_failed_status():
    pdf_bytes = _make_encrypted_pdf("Confidential viva bank")
    resp = client.post(
        "/documents/extract-pdf",
        files={"file": ("locked.pdf", pdf_bytes, "application/pdf")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "FAILED"
    assert "encrypted" in data["errorMessage"].lower()


def test_scanned_pdf_triggers_local_ocr():
    pdf_bytes = _make_scanned_image_pdf("VIRTUAL MEMORY PAGE TABLE")
    resp = client.post(
        "/documents/extract-pdf",
        files={"file": ("scanned.pdf", pdf_bytes, "application/pdf")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["scannedPdf"] is True
    assert data["extractionMethod"] == "OCR"
    assert data["status"] in {"OCR_EXTRACTED", "FAILED"}
    if data["status"] == "OCR_EXTRACTED":
        assert len(data["extractedText"]) > 0


def test_local_question_generation_with_mocked_ollama():
    mock_parsed = {
        "questions": [
            {
                "questionText": "Explain how a TLB reduces effective memory access time.",
                "expectedAnswer": "A TLB caches recent virtual-to-physical page translations in hardware.",
                "evaluationRubric": "Mentions associative lookup, hit rate, and avoiding extra RAM accesses.",
                "difficulty": "MEDIUM",
                "questionFormat": "CONCEPTUAL",
                "maxMarks": 10,
            }
        ]
    }
    with patch("app.services.question_gen_service.get_ollama_client") as mock_get:
        mock_get.return_value.chat_json.return_value = (mock_parsed, "qwen2.5:1.5b", 420.5)
        resp = client.post(
            "/questions/generate",
            json={
                "subject": "Operating Systems",
                "topic": "Virtual Memory",
                "difficulty": "MEDIUM",
                "count": 1,
                "questionFormat": "CONCEPTUAL",
                "marksPerQuestion": 10,
                "sourceText": "Translation Lookaside Buffer caches page table entries.",
            },
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["provider"] == "OLLAMA"
    assert data["executionPath"] == "LOCAL_MODEL"
    assert data["model"] == "qwen2.5:1.5b"
    assert len(data["questions"]) == 1
    assert "TLB" in data["questions"][0]["questionText"]
