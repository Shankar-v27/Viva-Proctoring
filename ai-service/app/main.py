from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.core.exceptions import AIServiceError
from app.core.executor import configure_executor, get_max_workers, shutdown_executor
from app.core.logging import setup_logging
from app.core.model_registry import get_model_registry
from app.models.responses import HealthResponse, ServiceInfoResponse

settings = get_settings()
if settings.offline_mode:
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
    os.environ.setdefault("HF_DATASETS_OFFLINE", "1")
configure_executor(settings.max_workers)
logger = setup_logging(settings.log_level)

from app.api.communication import router as communication_router
from app.api.documents import router as documents_router
from app.api.evaluation import router as evaluation_router
from app.api.followup import router as followup_router
from app.api.questions import router as questions_router
from app.api.speech import router as speech_router
from app.api.vision import router as vision_router


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    yield
    shutdown_executor(wait=False)


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.service_display_name,
        version=settings.service_version,
        lifespan=_lifespan,
        description=(
            "Local Python AI execution layer for AI-ROUTE VIVA. "
            "Executes vision, speech-to-text, answer evaluation, communication analysis, "
            "and follow-up generation workloads on CPU/optional GPU without routing logic."
        ),
    )

    @app.exception_handler(AIServiceError)
    async def ai_service_error_handler(request: Request, exc: AIServiceError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": exc.error_code,
                "message": exc.message,
                "path": str(request.url.path),
                "status": "FAILED",
            },
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "error": "VALIDATION_ERROR",
                "message": "Invalid request payload",
                "details": jsonable_encoder(exc.errors()),
                "path": str(request.url.path),
                "status": "FAILED",
            },
        )

    @app.exception_handler(Exception)
    async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.error("Unhandled internal error at %s: %s", request.url.path, type(exc).__name__)
        return JSONResponse(
            status_code=500,
            content={
                "error": "INTERNAL_ERROR",
                "message": "Internal AI processing error",
                "path": str(request.url.path),
                "status": "FAILED",
            },
        )

    @app.get("/health", response_model=HealthResponse, tags=["Health"])
    async def health() -> HealthResponse:
        """Lightweight liveness endpoint; never triggers heavy model loading."""
        return HealthResponse(
            status="UP",
            service=settings.service_name,
            version=settings.service_version,
        )

    @app.get("/info", response_model=ServiceInfoResponse, tags=["Info"])
    async def info() -> ServiceInfoResponse:
        """Report configured local models, device mode, and lazy model loading status."""
        device = settings.resolve_device()
        registry = get_model_registry()
        llm_path = Path(settings.local_llm_model_path) if settings.local_llm_model_path else None
        return ServiceInfoResponse(
            service=settings.service_display_name,
            version=settings.service_version,
            device=device,
            cpuGpuMode="GPU_ENABLED" if device == "cuda" else "CPU_ONLY",
            offlineMode=settings.offline_mode,
            services=[
                "vision",
                "speech",
                "evaluation",
                "communication",
                "followup",
            ],
            configuredModels={
                "vision": {
                    "faceDetector": "face_detection_yunet_2023mar.onnx",
                    "faceDetectorAvailable": (Path(settings.vision_face_embedding_onnx).parent / "face_detection_yunet_2023mar.onnx").is_file(),
                    "identityRecognizer": Path(settings.vision_face_embedding_onnx).name,
                    "identityRecognizerAvailable": Path(settings.vision_face_embedding_onnx).is_file(),
                    "objectDetection": Path(settings.vision_object_onnx_path).name,
                    "objectDetectionAvailable": Path(settings.vision_object_onnx_path).is_file(),
                },
                "speech": {
                    "lightweight": f"faster-whisper/{settings.speech_lightweight_model}",
                    "higherCapability": f"faster-whisper/{settings.speech_high_model}",
                    "computeType": settings.speech_compute_type,
                },
                "evaluation": {
                    "lightweight": settings.eval_lightweight_model,
                    "higherCapability": settings.eval_high_model,
                    "ollamaModel": settings.ollama_model,
                    "thresholds": {
                        "high": settings.eval_high_threshold,
                        "medium": settings.eval_medium_threshold,
                    },
                },
                "communication": {
                    "engine": "lexical-fluency-metrics-v1",
                    "fillerWordsCount": len(settings.filler_words),
                    "pauseThresholdMs": settings.pause_threshold_ms,
                },
                "documents": {
                    "extractor": "PyMuPDF",
                    "ocrFallback": "RapidOCR",
                },
                "followup": {
                    "ollamaBaseUrl": settings.ollama_base_url,
                    "ollamaModel": settings.ollama_model,
                    "localLlmConfigured": bool(llm_path and llm_path.is_file()),
                    "localLlmModel": llm_path.name if llm_path else None,
                    "fallback": "deterministic-viva-template-v1",
                },
            },
            modelLoadingStatus=registry.status_snapshot(),
        )

    app.include_router(vision_router)
    app.include_router(speech_router)
    app.include_router(evaluation_router)
    app.include_router(communication_router)
    app.include_router(followup_router)
    app.include_router(documents_router)
    app.include_router(questions_router)

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host=settings.host, port=settings.port, reload=False, http="h11")
