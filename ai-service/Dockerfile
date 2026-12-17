FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8001 \
    HOST=0.0.0.0 \
    AI_DEVICE=cpu

WORKDIR /app

# Minimal runtime system libs for OpenCV headless and audio decoding
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 \
    libgomp1 \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
RUN mkdir -p /app/models/enrolled_faces /app/models/whisper /app/models/embeddings

# Models are NOT bundled during image build to keep the image small and respect model licensing.
# Mount /app/models or configure model paths/caches via environment variables.
VOLUME ["/app/models"]

EXPOSE 8001

CMD ["sh", "-c", "uvicorn app.main:app --host ${HOST} --port ${PORT} --http h11"]
