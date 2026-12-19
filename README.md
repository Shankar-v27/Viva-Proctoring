# AI-ROUTE VIVA
### Resource-Aware Local AI Infrastructure for Multimodal Viva Proctoring
**HackWithAMYPO 2026** — Problem Statement 1 (**PS1**) Integrated with **PS5** (Viva Proctoring)

---

## 1. Overview & Core Objective

**AI-ROUTE VIVA** is a lightweight, high-performance Go-based AI Request Router that dynamically selects the most optimal execution path for each AI workload generated during multimodal viva voce examinations. 

The router is specifically engineered for constrained Indian college computer lab environments:
- **Host Hardware Target**: $\le$ 8 GB RAM, standard x86 CPU (GPU optional, CPU-only execution fully supported).
- **Network Resilience**: Fluctuating, degraded, and offline networks handled gracefully.
- **Cost**: Zero external paid AI API dependency (100% self-hosted & local inference).
- **Design Philosophy**: **RULE-BASED + RESOURCE-AWARE + MULTI-OBJECTIVE + DYNAMIC**. No ML routing model is used or needed.

```
                      ┌───────────────────┐
                      │    REACT UI       │
                      │  Student & Admin  │
                      └─────────┬─────────┘
                                │
                                ▼
                      ┌───────────────────┐
                      │   SPRING BOOT     │
                      │ Control Plane / DB│
                      └─────────┬─────────┘
                                │ POST /route
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                    GO ROUTER (AI-ROUTE VIVA)                    │
│                                                                 │
│  Request Validator ──► Complexity Analyzer ──► Resource Monitor │
│                                                      │          │
│  Route Selector    ◄── Multi-Objective     ◄── Feasibility      │
│         │                  Scorer                  Filter       │
│         ▼                                                       │
│  Execution Coordinator                                          │
└──────────────┬──────────────────┬─────────────────┬─────────────┘
               │                  │                 │
               ▼                  ▼                 ▼
   ┌───────────────────────┐  ┌─────────┐   ┌────────────────┐
   │   PYTHON AI WORKERS   │  │ IN-MEM  │   │  SIMULATED     │
   │ Lightweight / HighCap │  │   LRU   │   │     CLOUD      │
   │ (Whisper/Vision/Eval) │  │  CACHE  │   │ (Benchmarking) │
   └───────────────────────┘  └─────────┘   └────────────────┘
```

---

## 2. Supported Workload Types

| Workload Type | Default Complexity | Default Priority | Typical Viva Function |
| :--- | :--- | :--- | :--- |
| `IDENTITY_VERIFICATION` | `LOW` | `HIGH` | Candidate facial match before examination |
| `FACE_DETECTION` | `LOW` | `HIGH` | Continuous single face tracking in camera stream |
| `MULTIPLE_FACE_DETECTION` | `LOW` | `HIGH` | Malpractice detection (presence of multiple faces) |
| `OBJECT_DETECTION` | `MEDIUM` | `MEDIUM` | Unauthorized cell phone / book detection |
| `SPEECH_TO_TEXT` | `MEDIUM` | `HIGH` | Real-time candidate vocal transcription |
| `ANSWER_EVALUATION` | `HIGH` | `HIGH` | Deep semantic grading of candidate's answer |
| `COMMUNICATION_ANALYSIS` | `MEDIUM` | `MEDIUM` | Fluency, articulation, and sentiment analysis |
| `FOLLOW_UP_GENERATION` | `HIGH` | `MEDIUM` | Contextual follow-up question synthesis |

*Note: Workload defaults are fully configurable via JSON or environment, ensuring deterministic fallback when optional fields are omitted.*

---

## 3. Execution Paths & Registry

1. **`LIGHTWEIGHT_LOCAL`**
   - **Target**: Low-footprint, quantized, CPU-optimized models (MobileNet, TinyWhisper, 4-bit quantization).
   - **RAM Requirements**: $\ge$ 512 MB.
   - **Cost**: Free ($0).
   - **Base Latency**: ~85 ms.
2. **`HIGHER_CAPABILITY_LOCAL`**
   - **Target**: Full-precision deep models (Whisper-medium, large vision embedding, full LLM grading).
   - **RAM Requirements**: $\ge$ 2048 MB free RAM, CPU < 80%. GPU preferred if available.
   - **Cost**: Free ($0).
   - **Base Latency**: ~320 ms.
3. **`CACHE`**
   - **Target**: Thread-safe in-process LRU Cache with deterministic SHA-256 keying.
   - **Footprint**: Near-zero RAM, 0% CPU.
   - **Latency**: $\le$ 2 ms.
4. **`SIMULATED_CLOUD`**
   - **Target**: Benchmarking remote cloud APIs under fluctuating network latency and simulated quota exhaustion.
   - **Requirements**: Active network connection + remaining quota balance.
5. **`OFFLINE_FALLBACK`**
   - **Target**: Emergency rule-based heuristic evaluator when hardware is severely strained or offline.
   - **RAM Requirements**: $\ge$ 32 MB.

---

## 4. Decision Pipeline

### Step 1: Resource Sampling
Continuously samples real OS metrics on Windows (`kernel32.dll` `GlobalMemoryStatusEx`, `GetSystemTimes`) and cross-platform:
- CPU Usage (%) & Pressure (`LOW` < 60%, `MEDIUM` 60–80%, `HIGH` > 80%)
- RAM Usage (%) & Free Available RAM (MB)
- GPU Availability & GPU Usage
- Network State (`GOOD`, `DEGRADED`, `POOR`, `OFFLINE`) and Latency (ms)

### Step 2: Feasibility Filtering
Prunes all invalid candidates using hard constraints:
- Disqualifies `HIGHER_CAPABILITY_LOCAL` if host RAM pressure is `HIGH` or free RAM < 2048 MB.
- Disqualifies `SIMULATED_CLOUD` if network is `OFFLINE` or cloud quota is 0.
- Activates `CACHE` if and only if an identical valid evaluation exists in memory.

### Step 3: Multi-Objective Utility Scoring
$$Score = (S_{res} \cdot W_{res}) + (S_{lat} \cdot W_{lat}) + (S_{cost} \cdot W_{cost}) + (S_{cap} \cdot W_{cap}) + (S_{prio} \cdot W_{prio})$$

Dynamic weight scaling automatically prioritizes latency ($W_{lat} \uparrow$) for real-time high-priority tasks and capability ($W_{cap} \uparrow$) for complex evaluations.

### Step 4: Human-Readable Reasoning Generation
Every single decision produces explicit, auditable reasoning detailing the chosen path and why alternative candidates were disqualified or scored lower.

---

## 5. API Specification

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/health` | `GET` | Service status, operational mode, and path readiness |
| `/resources` | `GET` | Real runtime host hardware and network metrics |
| `/route` | `POST` | Core routing endpoint consumed by Spring Boot |
| `/metrics` | `GET` | Aggregated performance, adaptations, peak RAM/CPU, latency |
| `/routing/history` | `GET` | In-memory audit trail of routing decisions |
| `/simulate/condition` | `POST` | Dynamic testing hook for hardware stress and network degradation |
| `/benchmark/compare` | `POST` | Side-by-side benchmark against `FIXED_EXECUTION` baseline |
| `/cache/clear` | `POST` | Invalidate all LRU cache entries |

### Route Request Example:
```json
POST /route
{
  "requestId": "REQ-001",
  "workloadType": "ANSWER_EVALUATION",
  "complexity": "HIGH",
  "priority": "HIGH",
  "payload": {
    "question": "Explain ACID properties.",
    "studentAnswer": "Atomicity ensures all or nothing..."
  }
}
```

### Route Response Example:
```json
{
  "requestId": "REQ-001",
  "selectedPath": "HIGHER_CAPABILITY_LOCAL",
  "reasoning": "Selected HIGHER_CAPABILITY_LOCAL because host resources are healthy (RAM: 40.0% used, 4900 MB available; CPU: 25.0%), satisfying the HIGH complexity demand of ANSWER_EVALUATION with high-fidelity local inference",
  "latencyMs": 320.0,
  "estimatedCost": 0.0,
  "resourceState": {
    "cpuUsage": 25.0,
    "ramUsage": 40.0,
    "ramAvailableMb": 4900,
    "gpuAvailable": true,
    "networkStatus": "GOOD",
    "latencyMs": 24.0,
    "cpuPressure": "LOW",
    "ramPressure": "LOW",
    "timestamp": "2026-10-05T05:12:37Z"
  },
  "scores": {
    "HIGHER_CAPABILITY_LOCAL": 92.8,
    "LIGHTWEIGHT_LOCAL": 79.2,
    "SIMULATED_CLOUD": 81.8,
    "OFFLINE_FALLBACK": 47.7
  },
  "feasiblePaths": ["HIGHER_CAPABILITY_LOCAL", "LIGHTWEIGHT_LOCAL", "SIMULATED_CLOUD", "OFFLINE_FALLBACK"],
  "cacheHit": false,
  "timestamp": "2026-10-05T05:12:37Z"
}
```

---

## 6. The 5 Primary Demonstration Scenarios

| Scenario | Condition | System Action | Resulting Path |
| :--- | :--- | :--- | :--- |
| **Scenario 1** | Normal Resources (Healthy RAM/CPU) | Allocates maximum local intelligence for complex viva evaluation | `HIGHER_CAPABILITY_LOCAL` |
| **Scenario 2** | High Resource Pressure (RAM > 80%) | Disqualifies heavy model to avoid OOM crash; chooses quantized fast path | `LIGHTWEIGHT_LOCAL` |
| **Scenario 3** | Network Failure (`OFFLINE`) | Disqualifies remote cloud path; ensures 100% offline exam continuity | `LIGHTWEIGHT_LOCAL` / `OFFLINE_FALLBACK` |
| **Scenario 4** | Repeated Request | Deterministic SHA-256 match in LRU cache | `CACHE` ($\le$ 2 ms latency) |
| **Scenario 5** | Resource Recovery | Senses released RAM & lower CPU; seamlessly restores high capability | `HIGHER_CAPABILITY_LOCAL` |

---

## 7. Running & Testing

### Compile the Binary
```powershell
go build -o bin/router.exe ./cmd/router
```

### Run Unit & Scenario Test Suite
```powershell
go test -v ./test/...
```

### Start the Router
```powershell
./bin/router.exe
```

### Run the Interactive 5-Scenario Demo
In PowerShell:
```powershell
powershell -ExecutionPolicy Bypass -File ./scripts/demo_scenarios.ps1
```
In Linux / macOS / Git Bash:
```bash
chmod +x ./scripts/demo_scenarios.sh
./scripts/demo_scenarios.sh
```

---

## 6. AIFEC Upgrade — Adaptive Intelligence & Fair Execution Control

AI-ROUTE VIVA now includes:
1. **Closed-Loop Self-Calibrating AI Request Router** (`internal/adaptive/profiler.go`): EWMA latency & memory calibration, bounded rolling P50/P95 windows, maturity-gated blending, idempotent feedback ingestion (`POST /execution-feedback`), and atomic local JSON persistence.
2. **Multi-Session Fair Scheduler with Predictive Admission Control** (`internal/scheduler/scheduler.go`): server-derived priority tiers (`CRITICAL`–`BACKGROUND`), weighted round-robin across tiers + round-robin across opaque sessions, priority aging, and strict **8192 MB** managed RAM reservations (`POST /admission/acquire`, `POST /admission/release`, `GET /admission/status`).
3. **Strict Offline Guard by Default** (`STRICT_OFFLINE_MODE=true` across Go, Spring Boot, and Python `OFFLINE_MODE=true`).

See [docs/AIFEC_ARCHITECTURE.md](docs/AIFEC_ARCHITECTURE.md) for the updated Mermaid architecture diagram, math, API contracts, configuration variables, benchmark methodology, and reproducible results (`go run ./cmd/benchmark`).
