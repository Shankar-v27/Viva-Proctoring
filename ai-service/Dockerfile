FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8001 \
    HOST=0.0.0.0 \
    AI_DEVICE=cpu \
    OFFLINE_MODE=true \
    HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1 \
    HF_DATASETS_OFFLINE=1 \
    AI_MAX_WORKERS=2 \
    OMP_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    ENROLLED_FACES_DIR=/app/evidence/enrolled_faces

WORKDIR /app

# Minimal runtime system libs for OpenCV headless and audio decoding
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 \
    libgomp1 \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# Install CPU-only PyTorch first to avoid ~2.5 GB CUDA wheels on 8 GB CPU lab machines
COPY requirements.txt .
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu "torch>=2.2.0,<2.6.0" \
    && pip install --no-cache-dir -r requirements.txt

COPY app ./app

# Create non-root runtime user (UID/GID 1000) and required mount directories
RUN groupadd -g 1000 appgroup \
    && useradd -u 1000 -g appgroup -m -s /usr/sbin/nologin appuser \
    && mkdir -p /app/models/enrolled_faces /app/models/whisper /app/models/embeddings /app/evidence/enrolled_faces \
    && chown -R appuser:appgroup /app

USER appuser

EXPOSE 8001

CMD ["sh", "-c", "exec uvicorn app.main:app --host ${HOST} --port ${PORT} --http h11"]
