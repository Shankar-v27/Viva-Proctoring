# AI-ROUTE VIVA — Python AI Execution Layer

## 1. Purpose

This service implements the **local Python AI execution layer** for **AI-ROUTE VIVA** (PS1: Low-Cost AI Request Router for Indian College Labs + PS5: Multimodal Viva Proctoring).

It executes actual local AI inference on CPU (or optional GPU) **after** the Go routing engine (`router`) has made a resource-aware routing decision and the Spring Boot control plane (`ExecutionDispatcher`) has selected the execution adapter.

**Strict Responsibility Boundary:**
- This service performs **only AI inference and media/text processing**.
- It does **not** perform routing, resource scoring, LRU routing caching, session orchestration, or external paid API calls.

---

## 2. Architecture

```text
React UI
   │
   ▼
Spring Boot Control Plane (Port 8080)
   ├──► Go Router (Port 8082) ──► Routing Decision (LIGHTWEIGHT_LOCAL / HIGHER_CAPABILITY_LOCAL / CACHE / SIMULATED_CLOUD / OFFLINE_FALLBACK)
   │
   └──► ExecutionDispatcher
           └──► PythonAIClient ──► Python AI Execution Service (Port 8001)
                                      ├── POST /vision/analyze
                                      ├── POST /speech/transcribe
                                      ├── POST /answer/evaluate
                                      ├── POST /communication/analyze
                                      └── POST /followup/generate
```

---

## 3. Services

| Service | Endpoint | Responsibility |
| :--- | :--- | :--- |
| **Vision** | `POST /vision/analyze` | `FACE_DETECTION`, `MULTIPLE_FACE_DETECTION`, `IDENTITY_VERIFICATION`, `OBJECT_DETECTION` (no emotion/psychological profiling) |
| **Speech-to-Text** | `POST /speech/transcribe` | Local Whisper transcription (`faster-whisper`) with segment timestamps and duration |
| **Answer Evaluation** | `POST /answer/evaluate` | Local semantic similarity (`sentence-transformers`) with configurable `HIGH` / `MEDIUM` / `LOW` thresholds and key concept coverage |
| **Communication Analysis** | `POST /communication/analyze` | Deterministic speaking duration, word count, WPM, configurable filler word count, and pause count (no emotion/personality metrics) |
| **Follow-up Generation** | `POST /followup/generate` | Local quantized GGUF LLM via `llama.cpp` when configured (`LOCAL_LLM`), or explicit deterministic `RULE_BASED_FALLBACK` |

---

## 4. Models

All models are configurable via environment variables and lazy-loaded on first use:

| Workload | Lightweight Path (`LIGHTWEIGHT_LOCAL`) | Higher-Capability Path (`HIGHER_CAPABILITY_LOCAL`) |
| :--- | :--- | :--- |
| Face Detection | OpenCV `haarcascade_frontalface_default.xml` | OpenCV DNN `res10_300x300_ssd_iter_140000.caffemodel` (optional; falls back to Haar if absent) |
| Identity Verification | `local_face_comparison` (64x64 CLAHE spatial cosine + histogram correlation) | OpenCV SFace `face_recognition_sface_2021dec.onnx` (optional; falls back to `local_face_comparison`) |
| Object Detection | ONNX Runtime `yolox_nano.onnx` (COCO 80 classes; proctoring filter: `cell phone`, `book`, `laptop`, `remote`, `tv`, `person`) | ONNX Runtime `yolox_nano.onnx` |
| Speech-to-Text | `Systran/faster-whisper-tiny.en` (`tiny.en`, INT8) | `Systran/faster-whisper-base.en` (`base.en`, INT8) |
| Answer Evaluation | `sentence-transformers/all-MiniLM-L6-v2` | `sentence-transformers/all-MiniLM-L12-v2` |
| Communication Analysis | `lexical-fluency-metrics-v1` (deterministic rule-based) | `lexical-fluency-metrics-v1` |
| Follow-up Generation | `deterministic-viva-template-v1` (`RULE_BASED_FALLBACK`) | Optional GGUF model via `LOCAL_LLM_MODEL_PATH` (`LOCAL_LLM`) or `RULE_BASED_FALLBACK` |

---

## 5. Model Licenses

Python library licenses do **not** automatically apply to model weights. Both library and weight licenses are listed separately below and verified for hackathon prototype usage:

| Component | Exact Name | License | Notes |
| :--- | :--- | :--- | :--- |
| Face Haar Cascade (weights) | `haarcascade_frontalface_default.xml` (OpenCV) | 3-Clause BSD / Intel License Agreement | Bundled with OpenCV; permissive for prototype use |
| Face SSD Detector (weights, optional) | `res10_300x300_ssd_iter_140000.caffemodel` (OpenCV samples) | Apache-2.0 | OpenCV 4.x sample model |
| Face Embedding (weights, optional) | `face_recognition_sface_2021dec.onnx` (OpenCV Zoo) | MIT | Permissive for prototype use |
| Object Detector (weights) | `yolox_nano.onnx` (Megvii YOLOX) | Apache-2.0 | Permissive; detects COCO classes (`cell phone`, `book`, `laptop`, `person`, etc.) |
| Whisper Weights (`tiny.en`, `base.en`) | OpenAI Whisper converted by Systran (`faster-whisper-tiny.en`, `faster-whisper-base.en`) | MIT | Permissive for prototype use |
| `faster-whisper` / `ctranslate2` (libraries) | `faster-whisper`, `ctranslate2` | MIT | Permissive |
| MiniLM Embeddings (weights) | `sentence-transformers/all-MiniLM-L6-v2`, `all-MiniLM-L12-v2` | Apache-2.0 | Permissive for prototype use |
| `sentence-transformers` (library) | `sentence-transformers` | Apache-2.0 | Permissive |
| Optional Local LLM Runtime | `llama-cpp-python` | MIT | Requires separate permissive GGUF weights (e.g., Qwen2.5-1.5B-Instruct Apache-2.0) |

---

## 6. Installation

Requires **Python 3.11+**.

```bash
cd ai-service
python -m venv .venv
# Windows: .venv\Scripts\activate
# Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
```

Optional: place `yolox_nano.onnx` inside `ai-service/models/yolox_nano.onnx` (or configure `VISION_OBJECT_ONNX_PATH`) for `OBJECT_DETECTION`.

---

## 7. Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `HOST` | `0.0.0.0` | Bind host |
| `PORT` | `8001` | Server port |
| `AI_DEVICE` | `auto` | `auto`, `cpu`, or `cuda` |
| `OFFLINE_MODE` | `false` | Set `true` to prevent any model hub downloads (`local_files_only=True`) |
| `MAX_IMAGE_SIZE_MB` | `10` | Max image upload/base64 size |
| `MAX_AUDIO_SIZE_MB` | `25` | Max audio upload/base64 size |
| `VISION_OBJECT_ONNX_PATH` | `models/yolox_nano.onnx` | Path to COCO YOLOX ONNX model |
| `ENROLLED_FACES_DIR` | `models/enrolled_faces` | Directory containing `<candidateId>.jpg/.png` enrolled photos |
| `IDENTITY_SIMILARITY_THRESHOLD` | `0.65` | Threshold for local face comparison (`0.0 - 1.0`) |
| `SPEECH_LIGHTWEIGHT_MODEL` | `tiny.en` | Whisper model size for `LIGHTWEIGHT_LOCAL` |
| `SPEECH_HIGH_MODEL` | `base.en` | Whisper model size for `HIGHER_CAPABILITY_LOCAL` |
| `SPEECH_COMPUTE_TYPE` | `int8` | CTranslate2 quantization (`int8` recommended for 8 GB CPU) |
| `EVAL_LIGHTWEIGHT_MODEL` | `sentence-transformers/all-MiniLM-L6-v2` | Embedding model for `LIGHTWEIGHT_LOCAL` |
| `EVAL_HIGH_MODEL` | `sentence-transformers/all-MiniLM-L12-v2` | Embedding model for `HIGHER_CAPABILITY_LOCAL` |
| `EVAL_HIGH_THRESHOLD` | `0.70` | Cosine similarity threshold for `HIGH` (`CORRECT`) |
| `EVAL_MEDIUM_THRESHOLD` | `0.45` | Cosine similarity threshold for `MEDIUM` (`PARTIALLY_CORRECT`) |
| `FILLER_WORDS` | `["um","uh","like","you know","actually","basically"]` | JSON list of filler phrases |
| `PAUSE_THRESHOLD_MS` | `700` | Inter-segment silence threshold (ms) counted as a pause |
| `LOCAL_LLM_MODEL_PATH` | `""` | Optional path to local `.gguf` model for `llama.cpp` |

---

## 8. Running Locally

```bash
cd ai-service
uvicorn app.main:app --host 0.0.0.0 --port 8001 --http h11
```

> Note: `--http h11` ensures clean interoperability with Spring Boot's Java 21 `RestClient` (`HttpClient` `h2c` upgrade headers) even if `httptools` is installed globally.

To connect the Spring Boot control plane to this Python AI service:
```bash
AI_VISION_URL=http://localhost:8001/vision
AI_SPEECH_URL=http://localhost:8001/speech
AI_EVALUATION_URL=http://localhost:8001/answer
AI_COMMUNICATION_URL=http://localhost:8001/communication
AI_FOLLOWUP_URL=http://localhost:8001/followup
PYTHON_STUB_ENABLED=false
```

Run tests:
```bash
cd ai-service
pytest -v
```

---

## 9. Running with Docker

```bash
cd ai-service
docker build -t airoute-viva-ai:latest .
docker run --rm -p 8001:8001 -v "$(pwd)/models:/app/models" airoute-viva-ai:latest
```

The Docker image does **not** download large models during `docker build`. The container starts immediately even when optional models are absent.

---

## 10. API Endpoints

- `GET /health` — Liveness probe (no heavy models loaded)
- `GET /info` — Service capabilities, configured models, CPU/GPU mode, and model load status
- `POST /vision/analyze` — Accepts JSON (`VisionAnalysisRequest`) or `multipart/form-data` (`file`, optional `reference_file`, `workloadType`, `candidateId`)
- `POST /speech/transcribe` — Accepts JSON (`SpeechTranscriptionRequest`) or `multipart/form-data` (`file`, `language`, `durationMs`)
- `POST /answer/evaluate` — Accepts JSON (`question` or `questionText`, `studentAnswer`, optional `referenceAnswer`, `complexity`, `executionPath`)
- `POST /communication/analyze` — Accepts JSON (`transcript`, optional `speakingDurationMs`, `durationMs`, `segments`, `pauseCount`, `fillerWords`)
- `POST /followup/generate` — Accepts JSON (`question`, `studentAnswer`, `topic`, `depth`, `executionPath`)

---

## 11. Example Requests

### Vision (`POST /vision/analyze`)
```json
{
  "workloadType": "FACE_DETECTION",
  "imageBase64": "<base64-encoded-jpeg>",
  "candidateId": "STU-DEMO-01"
}
```

### Answer Evaluation (`POST /answer/evaluate`)
```json
{
  "question": "Explain write-through vs write-back cache.",
  "studentAnswer": "Write-through updates memory immediately, while write-back updates memory on eviction.",
  "referenceAnswer": "In write-through caches, writes update both cache and main memory immediately. In write-back caches, writes only update cache and dirty blocks are flushed on eviction."
}
```

### Communication Analysis (`POST /communication/analyze`)
```json
{
  "transcript": "In a write-through cache, um, every write updates memory, like, immediately.",
  "speakingDurationMs": 8200
}
```

### Follow-Up Generation (`POST /followup/generate`)
```json
{
  "question": "What is cache coherence?",
  "studentAnswer": "It ensures all processor cores see consistent cached data.",
  "topic": "Computer Architecture"
}
```

---

## 12. Example Responses

### Health (`GET /health`)
```json
{
  "status": "UP",
  "service": "airoute-viva-ai",
  "version": "1.0.0"
}
```

### Answer Evaluation (`POST /answer/evaluate`)
```json
{
  "semanticScore": 84.62,
  "evaluation": "CORRECT",
  "feedback": "Semantic similarity band: HIGH (84.6/100 against reference answer). ...",
  "cosineSimilarity": 0.8462,
  "scoreBand": "HIGH",
  "keyConceptCoverage": ["write", "cache", "memory", "eviction"],
  "missingConcepts": ["dirty", "blocks"],
  "referenceUsed": "REFERENCE_ANSWER",
  "disclaimer": "Semantic similarity is an automated embedding indicator and is NOT equivalent to human grading. Final academic judgment remains with the human evaluator.",
  "processingTimeMs": 28.4,
  "model": "sentence-transformers/all-MiniLM-L6-v2",
  "device": "cpu",
  "status": "COMPLETED",
  "memoryIntensive": false
}
```

---

## 13. Hardware Requirements

- **Minimum**: x86_64 / ARM64 CPU, 4+ GB RAM (8 GB RAM target for Indian college labs), no GPU required.
- **Optional GPU**: CUDA-capable GPU automatically used for PyTorch / CTranslate2 when `AI_DEVICE=auto` and CUDA is available.

---

## 14. 8 GB RAM Considerations

- **Lazy Loading**: Models are loaded only when their specific endpoint is invoked; `/health` and `/info` load zero heavy models.
- **INT8 Quantization**: `faster-whisper` runs with `compute_type="int8"` on CPU (`tiny.en` / `base.en`).
- **Compact Embeddings**: `all-MiniLM-L6-v2` (~90 MB) and `all-MiniLM-L12-v2` (~134 MB) keep RAM footprint modest compared to multi-billion-parameter LLMs.
- **Optional Local LLM**: `llama.cpp` is optional and disabled unless `LOCAL_LLM_MODEL_PATH` points to a quantized GGUF model on disk.

---

## 15. Offline Operation

- Set `OFFLINE_MODE=true` after pre-populating `models/whisper` and `models/embeddings` (or HuggingFace cache).
- Vision face detection, identity comparison, ONNX object detection, communication analysis, and deterministic follow-up fallback require zero network access out of the box.
- No external cloud APIs (OpenAI, Gemini, Claude, etc.) are imported or called anywhere.

---

## 16. Privacy

- All inference runs locally on the host machine.
- Raw images, audio clips, transcripts, and student identifiers are never uploaded externally and are never written to application logs.
- Uploaded/decoded audio files are written only to isolated temporary directories with randomized filenames and deleted immediately after inference.
- Client-supplied filenames are never used as filesystem paths.

---

## 17. Known Limitations

- **Identity Verification**: The default `local_face_comparison` uses lightweight OpenCV spatial/histogram face matching suitable for a hackathon MVP; for higher accuracy under varying lighting/pose, configure OpenCV SFace ONNX (`VISION_FACE_EMBEDDING_ONNX_PATH`).
- **Object Detection**: Limited to COCO classes supported by the configured ONNX detector (`cell phone`, `book`, `laptop`, `tv`, `remote`, `person`). Handwritten notes or arbitrary small objects outside COCO classes cannot be detected.
- **Answer Evaluation**: Cosine similarity captures semantic proximity, not factual correctness of negated statements or mathematical proofs; final academic grading belongs to the human evaluator.
- **Follow-Up Generation**: Without a configured GGUF model at `LOCAL_LLM_MODEL_PATH`, follow-up questions are generated by the deterministic `RULE_BASED_FALLBACK` template engine.
