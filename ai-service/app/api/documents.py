from __future__ import annotations

from typing import Any, Dict

from fastapi import APIRouter, File, UploadFile

from app.core.exceptions import UnsupportedMediaError
from app.core.executor import run_bounded
from app.services.pdf_service import get_pdf_service

router = APIRouter(prefix="/documents", tags=["Documents"])


@router.post("/extract-pdf")
async def extract_pdf_text(file: UploadFile = File(...)) -> Dict[str, Any]:
    if file is None:
        raise UnsupportedMediaError("PDF file is required")
    filename = file.filename or "document.pdf"
    if not filename.lower().endswith(".pdf"):
        content_type = (file.content_type or "").lower()
        if "pdf" not in content_type:
            raise UnsupportedMediaError("Only PDF files are accepted")
    data = await file.read()
    return await run_bounded(get_pdf_service().extract_pdf, data, filename=filename)
