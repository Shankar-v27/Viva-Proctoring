# AIFEC Architecture — Adaptive Intelligence and Fair Execution Control

This document describes the implemented **Adaptive Intelligence and Fair Execution Control (AIFEC)** upgrade integrated into **AI-ROUTE VIVA**.

All AI execution is strictly **offline/local by default** (`STRICT_OFFLINE_MODE=true`). No external cloud AI APIs, third-party hosted inference services, model downloads, or external telemetry services are reachable in the default runtime configuration.

---

## 1. System Architecture

```mermaid
flowchart LR
    React["React + TS Frontend\n(RoutingPage: Pipeline, Adaptive, Scheduler tabs)"]
    SB["Spring Boot Control Plane\n(AIOrchestrationService + Strict Offline Guard)"]
    DB[("PostgreSQL\n(AIRequest, RoutingDecision, ResourceSnapshot)")]
    Py["Python FastAPI AI Service\n(Bounded ThreadPoolExecutor, offline_mode=True)"]
    Models["Local Models on Disk\n(YuNet, SFace, YOLOX, Faster-Whisper, MiniLM)"]

    subgraph GoRouter["Go AI Router (stdlib only, :8082)"]
        ResMon["Resource Monitor\n(CPU, RAM, optional GPU)"]
        Feas["Feasibility + Privacy\n+ Strict Offline Filter"]
        Scorer["Multi-Objective Scorer\n(Adaptive Latency + Reliability)"]
        Profiler["Adaptive Performance Profiler\n(EWMA, P50/P95, Memory Delta)\nAtomic Local JSON Store"]
        Sched["Fair Scheduler & Admission Control\n(WRR Tiers + Session RR + Aging\n8192 MB Hard RAM Budget)"]
        Cache["LRU Cache\n(Versioned Keys)"]
    end

    React -->|"JWT + REST / WebSocket"| SB
    SB --> DB
    SB -->|"1. POST /route (execute=false)"| Feas
    Feas --> Cache
    Feas --> Scorer
    Profiler -.->|"Blended latency & success rate"| Scorer
    Profiler -.->|"Learned memory footprint"| Sched
    ResMon --> Feas
    ResMon --> Sched
    SB -->|"2. POST /admission/acquire\n(skipped on CACHE hit)"| Sched
    SB -->|"3. Local Inference Dispatch\n(bounded workers)"| Py
    Py --> Models
    SB -->|"4. POST /execution-feedback\n(best-effort, opaque session ref)"| Profiler
    SB -->|"5. POST /admission/release\n(guaranteed finally block)"| Sched
    SB -->|"GET /api/routing/adaptive/profiles\nGET /api/routing/admission/status"| React
```

---

## 2. Novelty One — Closed-Loop Self-Calibrating AI Router

- **Package:** `internal/adaptive/profiler.go`
- **Feedback Source:** Spring Boot `AIOrchestrationService` (at the real `ExecutionDispatcher` boundary) and `QuestionBankService.uploadAndExtractPdf` (background PDF extraction).
- **Privacy Guarantee:** Zero student answers, audio, video, images, prompts, credentials, or raw session IDs are accepted or persisted. Session references use an opaque SHA-256 prefix (`SES-<12 hex chars>`).
- **Profile Key:** `WORKLOAD_TYPE|EXECUTION_PATH|MODEL_IDENTIFIER` (bounded max `128` profiles; rolling window `64` latency/outcome samples).
- **Idempotency & Validation:** Bounded deduplication ring (`2048` request IDs); rejects empty fields, negative values, `NaN`, `Inf`, and outliers (`> 600,000 ms`).

### EWMA & Maturity Blending Methodology

For each observed latency sample $x_t$ (with default smoothing factor $\alpha = 0.30$):

$$\text{EWMA}_t = \alpha \cdot x_t + (1 - \alpha) \cdot \text{EWMA}_{t-1}$$

Failed executions apply half smoothing weight ($0.5\alpha$) so transient errors do not distort latency alone, while separately penalizing the bounded reliability factor in `[0.55, 1.0]`.

| Maturity State | Sample Count (`n`) | Blend Weight (`w`) | Influences Scoring? |
|---|---|---|---|
| `COLD_START` | `n = 0` | `0.00` | No (uses static baseline) |
| `INSUFFICIENT_SAMPLES` | `1 <= n < 5` | `0.00` | No |
| `WARM` | `5 <= n < 20` | linear `0 -> 0.80` | Yes |
| `MATURE` | `n >= 20` | `0.80` | Yes |

$$\hat{L} = (1 - w) \cdot L_{\text{base}} + w \cdot \text{EWMA}_{\text{latency}}$$

Adaptive estimates **never** override strict offline mode, hard privacy rules, hardware feasibility checks, or the 8 GB RAM budget. Profiles persist atomically (temp file + rename) to `./data/adaptive_profiles.json` and recover cleanly to cold-start if missing or corrupted.

---

## 3. Novelty Two — Multi-Session Fair Scheduler with Predictive Admission Control

- **Package:** `internal/scheduler/scheduler.go`
- **Priority Tiers (Server-Derived Only; client hints ignored):**

| Tier | WRR Weight | Workloads |
|---|---|---|
| `CRITICAL` | 5 | `IDENTITY_VERIFICATION`, `FACE_DETECTION`, `MULTIPLE_FACE_DETECTION`, `STUDENT_ABSENCE_DETECTION` |
| `HIGH` | 4 | `SPEECH_TO_TEXT`, `OBJECT_DETECTION` |
| `NORMAL` | 3 | `ANSWER_EVALUATION`, `COMMUNICATION_ANALYSIS` |
| `LOW` | 2 | `FOLLOW_UP_GENERATION`, `QUESTION_GENERATION` |
| `BACKGROUND` | 1 | `PDF_EXTRACTION` |

- **Fair Queueing:** Weighted Round-Robin across priority tiers + Round-Robin across opaque `session_reference` queues inside each tier.
- **Starvation Prevention:** Priority aging promotes queued items up one tier per `AgingIntervalMs` (default `3000 ms`) relative to their original assigned tier.
- **Predictive Admission & 8 GB RAM Protection:**
  - Hard ceiling: `ManagedRAMBudgetMb <= 8192 MB` minus `SafetyReserveRAMMb` (`1536 MB` default → `6656 MB` usable pool).
  - Effective allocatable RAM = `min(realFreeRAMMb, usablePool) - reservedRAMMb` updated atomically under mutex.
  - Consumes learned memory estimates from `adaptive.Profiler` when `memory_sample_count >= MinSamplesForBlend`.
  - Outcomes: `ADMIT_NOW`, `QUEUE`, `DEFER` (e.g., `BACKGROUND`/`LOW` under high CPU with active critical tasks), `REJECT`, and `EXPIRED` (deadline/context cancel).
  - Abandoned leases are reclaimed automatically by the background TTL reaper (`LeaseTTLSeconds = 90`).
  - Cache hits bypass admission lease acquisition completely.

---

## 4. Internal & Management API Contracts

### Go Router (`:8082`)
- **PS1 Compatibility (preserved):**
  - `POST /api/v1/route`
  - `GET /api/v1/resource-status`
  - `GET /api/v1/health`
- **AIFEC Internal APIs** (protected by optional `X-Internal-Token` when `INTERNAL_SERVICE_TOKEN` is set; 2 MB max JSON body):
  - `POST /execution-feedback` — record actual execution outcome idempotently.
  - `GET /adaptive/profiles` — inspect learned EWMA, P50/P95, reliability, and memory profiles.
  - `POST /admission/acquire` — acquire atomic execution lease (queues up to deadline).
  - `POST /admission/release` — idempotent lease release.
  - `GET /admission/status` — concurrency, queue depth, RAM reservations, Jain's fairness index, and per-session stats.

### Spring Boot (`:8080`, `ADMIN`/`TEACHER` only)
- `GET /api/routing/adaptive/profiles`
- `GET /api/routing/admission/status`

---

## 5. Configuration Parameters

| Variable | Default | Purpose |
|---|---|---|
| `STRICT_OFFLINE_MODE` | `true` | Unconditionally blocks `CLOUD_API` and `SIMULATED_CLOUD` in Go & Spring Boot |
| `INTERNAL_SERVICE_TOKEN` | `""` | Optional shared token required on `POST /execution-feedback`, `/admission/acquire`, `/admission/release` |
| `ADAPTIVE_PROFILE_PATH` | `./data/adaptive_profiles.json` | Atomic local JSON persistence path |
| `MANAGED_RAM_BUDGET_MB` | `8192` | Hard ceiling (clamped to `<= 8192 MB`) |
| `SAFETY_RESERVE_RAM_MB` | `1536` | Reserve for OS + app services |
| `SCHEDULER_MAX_CONCURRENCY` | `4` | Max simultaneous AI executions |
| `SCHEDULER_MAX_PER_SESSION` | `2` | Max simultaneous AI executions per session |
| `SCHEDULER_MAX_QUEUE_DEPTH` | `64` | Global bounded queue cap |
| `SCHEDULER_ENABLED` | `true` | Toggle Spring Boot lease acquisition |
| `ADAPTIVE_FEEDBACK_ENABLED` | `true` | Toggle Spring Boot feedback emission |
| `OFFLINE_MODE` (Python) | `true` | Enforces `HF_HUB_OFFLINE=1` & `TRANSFORMERS_OFFLINE=1` |
| `AI_MAX_WORKERS` (Python) | `2` | Bounded `ThreadPoolExecutor` size for CPU/IO inference |

---

## 6. Offline Execution Guarantees

1. **Go Router:** `internal/feasibility/filter.go` and `internal/paths/adapter.go` unconditionally reject `CLOUD_API` and `SIMULATED_CLOUD` when `StrictOfflineMode` is `true`, even if API keys or `cloudConfigured=true` are supplied.
2. **Spring Boot:** `CloudQuestionGenerationService`, `CloudQuestionGenerationAdapter`, `SimulatedCloudAdapter`, and `AIOrchestrationService` all enforce `app.strict-offline-mode=true` (hard privacy policy throws `403 AccessDeniedException` for student/proctoring workloads; strict offline guard throws `503 ServiceUnavailable` for cloud execution paths).
3. **Python AI Service:** `offline_mode=True` default sets `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`, and `HF_DATASETS_OFFLINE=1` at startup. All ONNX/Whisper/SentenceTransformer weights are loaded from local disk under `ai-service/models/`.

---

## 7. Repeatable Concurrency & Adaptive Benchmark Results

Executed via `go run ./cmd/benchmark` on **2026-12-19**.
> **Simulation disclosure:** The benchmark drives the **real Go `Scheduler` and `Profiler`** with a **simulated multi-session request generator and synthetic inference sleep durations** (simulated 8 GB RAM lab PC, 4,608 MB free, CPU-only, max global concurrency = 4, max per-session = 2, plus 1 noisy-neighbor burst session).

| Sessions | Mode | Total | Done | Def | Rej/OOM | P50 (ms) | P95 (ms) | Avg QWait (ms) | Peak Active | Peak RAM | Overcommits (>4608 MB) | Jain's Fairness | Per-Session Done |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 5 | `BASELINE_UNBOUNDED` | 22 | 22 | 0 | 0 | 37.1 | 63.7 | 0.0 | 5 | 2944 MB | 0 | 0.9680 | `[4..6]` |
| 5 | `AIFEC_FAIR_SCHED` | 22 | 22 | 0 | 0 | 35.0 | 62.6 | 5.9 | 4 | 2560 MB | 0 | 0.9680 | `[4..6]` |
| 10 | `BASELINE_UNBOUNDED` | 42 | 16 | 0 | 26 | 61.6 | 123.9 | 0.0 | 10 | 5888 MB | 26 | 0.7529 | `[1..4]` |
| 10 | `AIFEC_FAIR_SCHED` | 42 | 42 | 0 | 0 | 61.2 | 170.7 | 36.9 | 4 | 2816 MB | 0 | 0.9800 | `[4..6]` |
| 20 | `BASELINE_UNBOUNDED` | 82 | 10 | 0 | 72 | 126.4 | 281.7 | 0.0 | 20 | 11520 MB | 72 | 0.4167 | `[0..2]` |
| 20 | `AIFEC_FAIR_SCHED` | 82 | 82 | 0 | 0 | 124.6 | 278.6 | 109.9 | 4 | 2944 MB | 0 | 0.9888 | `[4..6]` |
| 25 | `BASELINE_UNBOUNDED` | 102 | 12 | 0 | 90 | 156.4 | 339.3 | 0.0 | 25 | 13568 MB | 90 | 0.4800 | `[0..1]` |
| 25 | `AIFEC_FAIR_SCHED` | 102 | 102 | 0 | 0 | 186.1 | 282.7 | 141.9 | 4 | 2944 MB | 0 | 0.9909 | `[4..6]` |

**Closed-Loop Adaptive Calibration Demo (Simulated Slowdown Inputs):**
- Initial route: `HIGHER_CAPABILITY_LOCAL` (predicted `320.0 ms`)
- After 15 simulated slowdown/failure samples on `HIGHER_CAPABILITY_LOCAL` and 15 fast samples on `LIGHTWEIGHT_LOCAL`: routed to `LIGHTWEIGHT_LOCAL` (predicted `69.0 ms`), `adaptiveInfluenced=true`, `privacyRestricted=true`, `strictOfflineBlocked=true`.

---

## 8. Commands to Run & Verify Locally

```powershell
# Go tests
go test -v ./...

# Rebuild Go router binary
go build -o ai-router.exe ./cmd/router

# Run reproducible concurrency & adaptive calibration benchmark
go run ./cmd/benchmark
go run ./cmd/benchmark --json

# Spring Boot tests (offline, excludes live Go test)
cd backend; mvn test -Dtest="!LiveGoRouterIntegrationTest"

# Python AI tests (offline)
cd ai-service; python -m pytest tests -q

# Frontend tests & production build
cd frontend; npm run test; npm run build
```

---

## 9. Known Limitations

- Spring Boot measures JVM heap free delta rather than OS-wide RSS of the separate Python inference process; accurate per-model Python RSS deltas can be reported later via response headers if desired.
- Go Router's `POST /admission/acquire` holds an HTTP request open while waiting in the bounded queue (bounded by `deadline_ms <= WriteTimeout`).
- `LiveGoRouterIntegrationTest` and full 25-student live webcam/microphone end-to-end stress tests require running PostgreSQL, Go Router, Spring Boot, Python AI Service, and React concurrently on target 8 GB lab hardware.
