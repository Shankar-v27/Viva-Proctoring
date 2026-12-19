from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Runtime configuration for AI-ROUTE VIVA Python AI execution layer."""

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Server
    service_name: str = Field(default="airoute-viva-ai", validation_alias="SERVICE_NAME")
    service_display_name: str = Field(
        default="AI-ROUTE VIVA AI Service", validation_alias="SERVICE_DISPLAY_NAME"
    )
    service_version: str = Field(default="1.0.0", validation_alias="SERVICE_VERSION")
    host: str = Field(default="0.0.0.0", validation_alias="HOST")
    port: int = Field(default=8001, validation_alias="PORT")
    log_level: str = Field(default="INFO", validation_alias="LOG_LEVEL")

    # Hardware & Offline constraints
    device_preference: str = Field(default="auto", validation_alias="AI_DEVICE")
    offline_mode: bool = Field(default=True, validation_alias="OFFLINE_MODE")
    max_workers: int = Field(default=2, validation_alias="AI_MAX_WORKERS")

    # File upload limits
    max_image_size_mb: int = Field(default=10, validation_alias="MAX_IMAGE_SIZE_MB")
    max_audio_size_mb: int = Field(default=25, validation_alias="MAX_AUDIO_SIZE_MB")
    max_pdf_size_mb: int = Field(default=25, validation_alias="MAX_PDF_SIZE_MB")
    pdf_ocr_min_chars_per_page: int = Field(default=25, validation_alias="PDF_OCR_MIN_CHARS_PER_PAGE")
    allowed_image_extensions: List[str] = Field(
        default=[".jpg", ".jpeg", ".png", ".webp", ".bmp"]
    )
    allowed_audio_extensions: List[str] = Field(
        default=[".wav", ".mp3", ".m4a", ".ogg", ".flac", ".webm"]
    )

    # Vision settings
    vision_face_dnn_prototxt: str = Field(
        default=str(BASE_DIR / "models" / "deploy.prototxt"),
        validation_alias="VISION_FACE_DNN_PROTOTXT",
    )
    vision_face_dnn_model: str = Field(
        default=str(BASE_DIR / "models" / "res10_300x300_ssd_iter_140000.caffemodel"),
        validation_alias="VISION_FACE_DNN_MODEL",
    )
    vision_face_confidence_threshold: float = Field(
        default=0.5, validation_alias="VISION_FACE_CONFIDENCE_THRESHOLD"
    )
    vision_face_embedding_onnx: str = Field(
        default=str(BASE_DIR / "models" / "face_recognition_sface_2021dec.onnx"),
        validation_alias="VISION_FACE_EMBEDDING_ONNX_PATH",
    )
    vision_object_onnx_path: str = Field(
        default=str(BASE_DIR / "models" / "yolox_tiny.onnx"),
        validation_alias="VISION_OBJECT_ONNX_PATH",
    )
    vision_object_confidence_threshold: float = Field(
        default=0.35, validation_alias="VISION_OBJECT_CONFIDENCE_THRESHOLD"
    )
    vision_object_nms_threshold: float = Field(
        default=0.45, validation_alias="VISION_OBJECT_NMS_THRESHOLD"
    )
    vision_proctoring_objects: List[str] = Field(
        default=["cell phone", "book", "remote", "person"],
        validation_alias="VISION_PROCTORING_OBJECTS",
    )
    enrolled_faces_dir: str = Field(
        default=str(BASE_DIR / "models" / "enrolled_faces"),
        validation_alias="ENROLLED_FACES_DIR",
    )
    identity_similarity_threshold: float = Field(
        default=0.685, validation_alias="IDENTITY_SIMILARITY_THRESHOLD"
    )

    # Speech-to-Text settings (faster-whisper)
    speech_lightweight_model: str = Field(
        default="tiny.en", validation_alias="SPEECH_LIGHTWEIGHT_MODEL"
    )
    speech_high_model: str = Field(
        default="base.en", validation_alias="SPEECH_HIGH_MODEL"
    )
    speech_compute_type: str = Field(
        default="int8", validation_alias="SPEECH_COMPUTE_TYPE"
    )
    speech_cpu_threads: int = Field(
        default=4, validation_alias="SPEECH_CPU_THREADS"
    )
    speech_model_cache_dir: str = Field(
        default=str(BASE_DIR / "models" / "whisper"),
        validation_alias="SPEECH_MODEL_CACHE_DIR",
    )

    # Answer evaluation settings (sentence-transformers)
    eval_lightweight_model: str = Field(
        default="sentence-transformers/all-MiniLM-L6-v2",
        validation_alias="EVAL_LIGHTWEIGHT_MODEL",
    )
    eval_high_model: str = Field(
        default="sentence-transformers/all-MiniLM-L12-v2",
        validation_alias="EVAL_HIGH_MODEL",
    )
    eval_high_threshold: float = Field(
        default=0.70, validation_alias="EVAL_HIGH_THRESHOLD"
    )
    eval_medium_threshold: float = Field(
        default=0.45, validation_alias="EVAL_MEDIUM_THRESHOLD"
    )
    eval_model_cache_dir: str = Field(
        default=str(BASE_DIR / "models" / "embeddings"),
        validation_alias="EVAL_MODEL_CACHE_DIR",
    )
    eval_allow_lexical_fallback: bool = Field(
        default=False, validation_alias="EVAL_ALLOW_LEXICAL_FALLBACK"
    )

    # Communication analysis settings
    filler_words: List[str] = Field(
        default=[
            "um",
            "uh",
            "uhm",
            "uh-huh",
            "er",
            "erm",
            "hmm",
            "mhm",
            "ah",
            "like",
            "you know",
            "actually",
            "basically",
            "i mean",
            "sort of",
            "kind of",
        ],
        validation_alias="FILLER_WORDS",
    )
    pause_threshold_ms: int = Field(
        default=600, validation_alias="PAUSE_THRESHOLD_MS"
    )

    # Follow-up generation settings (optional local llama.cpp GGUF)
    local_llm_model_path: str = Field(
        default="", validation_alias="LOCAL_LLM_MODEL_PATH"
    )
    local_llm_context_size: int = Field(
        default=2048, validation_alias="LOCAL_LLM_CONTEXT_SIZE"
    )
    local_llm_max_tokens: int = Field(
        default=128, validation_alias="LOCAL_LLM_MAX_TOKENS"
    )
    local_llm_threads: int = Field(
        default=4, validation_alias="LOCAL_LLM_THREADS"
    )
    local_llm_temperature: float = Field(
        default=0.2, validation_alias="LOCAL_LLM_TEMPERATURE"
    )

    # Local Ollama settings (disabled by default when using Groq Cloud + in-process local AI libraries)
    ollama_enabled: bool = Field(
        default=False, validation_alias="OLLAMA_ENABLED"
    )
    ollama_base_url: str = Field(
        default="http://localhost:11434", validation_alias="OLLAMA_BASE_URL"
    )
    ollama_model: str = Field(
        default="qwen2.5:1.5b", validation_alias="OLLAMA_MODEL"
    )
    ollama_timeout_seconds: float = Field(
        default=90.0, validation_alias="OLLAMA_TIMEOUT_SECONDS"
    )

    def resolve_device(self) -> str:
        """Resolve runtime device ('cpu' or 'cuda') without loading heavy models."""
        pref = (self.device_preference or "auto").strip().lower()
        if pref in {"cpu", "cuda"}:
            if pref == "cuda":
                try:
                    import torch

                    if torch.cuda.is_available():
                        return "cuda"
                except Exception:
                    return "cpu"
            return pref
        try:
            import torch

            return "cuda" if torch.cuda.is_available() else "cpu"
        except Exception:
            return "cpu"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
