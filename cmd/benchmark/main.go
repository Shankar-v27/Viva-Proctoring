package main

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"math/rand"
	"os"
	"sort"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/adaptive"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/cache"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/feasibility"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/metrics"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/network"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/paths"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/quota"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/resources"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/router"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/scheduler"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/scoring"
)

type scenarioResult struct {
	Sessions             int     `json:"sessions"`
	Mode                 string  `json:"mode"`
	TotalRequests        int     `json:"total_requests"`
	Completed            int     `json:"completed"`
	Deferred             int     `json:"deferred"`
	RejectedOrExpired    int     `json:"rejected_or_expired"`
	CompletionRatePct    float64 `json:"completion_rate_pct"`
	FailureRatePct       float64 `json:"failure_rate_pct"`
	P50LatencyMs         float64 `json:"p50_latency_ms"`
	P95LatencyMs         float64 `json:"p95_latency_ms"`
	AvgQueueWaitMs       float64 `json:"avg_queue_wait_ms"`
	PeakActive           int     `json:"peak_active"`
	PeakEstimatedRAMMb   int64   `json:"peak_estimated_ram_mb"`
	RAMBudgetOvercommits int64   `json:"ram_budget_overcommits"`
	JainsFairnessIndex   float64 `json:"jains_fairness_index"`
	MinSessionCompleted  int     `json:"min_session_completed"`
	MaxSessionCompleted  int     `json:"max_session_completed"`
	ElapsedMs            float64 `json:"elapsed_ms"`
	SimulatedNotice      string  `json:"simulated_notice"`
}

type calibrationDemo struct {
	InitialPath            string  `json:"initial_path"`
	InitialPredictedMs     float64 `json:"initial_predicted_ms"`
	PostSlowdownPath       string  `json:"post_slowdown_path"`
	PostSlowdownPredMs     float64 `json:"post_slowdown_predicted_ms"`
	AdaptiveInfluenced     bool    `json:"adaptive_influenced"`
	PrivacyRestrictedKept  bool    `json:"privacy_restricted_kept"`
	StrictOfflineBlocked   bool    `json:"strict_offline_blocked"`
	SimulatedSlowdownInput bool    `json:"simulated_slowdown_input"`
}

type benchmarkReport struct {
	GeneratedAt      string           `json:"generated_at"`
	HardwareProfile  string           `json:"hardware_profile"`
	ManagedRAMCapMb  uint64           `json:"managed_ram_cap_mb"`
	UsableRAMBudget  uint64           `json:"usable_ram_budget_mb"`
	ConcurrencyLimit int              `json:"max_global_concurrency"`
	SimulationNote   string           `json:"simulation_note"`
	Scenarios        []scenarioResult `json:"scenarios"`
	CalibrationDemo  calibrationDemo  `json:"calibration_demo"`
}

var workloadCatalog = []struct {
	wl      config.WorkloadType
	execMs  int
	memMb   int64
	weight  int
}{
	{config.WorkloadFaceDetection, 14, 256, 3},
	{config.WorkloadIdentityVerification, 20, 384, 2},
	{config.WorkloadObjectDetection, 22, 512, 2},
	{config.WorkloadSpeechToText, 38, 768, 2},
	{config.WorkloadAnswerEvaluation, 32, 640, 2},
	{config.WorkloadFollowUpGeneration, 28, 512, 1},
	{config.WorkloadPDFExtraction, 45, 384, 1},
}

func main() {
	sessionCounts := []int{5, 10, 20, 25}
	reqsPerSession := 4
	const hostFreeRAMMb uint64 = 4608 // Simulated 8 GB lab PC with OS/services using ~3.5 GB
	const maxGlobalConc = 4
	const maxPerSession = 2
	const usableRAMBudget uint64 = 4608

	report := benchmarkReport{
		GeneratedAt:      time.Now().UTC().Format(time.RFC3339),
		HardwareProfile:  "Simulated 8 GB RAM Lab PC (4608 MB free, CPU-only)",
		ManagedRAMCapMb:  8192,
		UsableRAMBudget:  usableRAMBudget,
		ConcurrencyLimit: maxGlobalConc,
		SimulationNote:   "Simulated multi-session request generator and synthetic inference durations driving the REAL Go fair scheduler and adaptive profiler.",
		Scenarios:        make([]scenarioResult, 0, len(sessionCounts)*2),
	}

	for _, n := range sessionCounts {
		report.Scenarios = append(report.Scenarios, runBaseline(n, reqsPerSession, int64(usableRAMBudget)))
		report.Scenarios = append(report.Scenarios, runAIFEC(n, reqsPerSession, hostFreeRAMMb, maxGlobalConc, maxPerSession))
	}
	report.CalibrationDemo = runCalibrationDemo()

	if len(os.Args) > 1 && os.Args[1] == "--json" {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(report)
		return
	}

	fmt.Println("=== AIFEC Concurrency & Adaptive Calibration Benchmark ===")
	fmt.Printf("Profile: %s\n", report.HardwareProfile)
	fmt.Printf("Note: %s\n\n", report.SimulationNote)
	fmt.Printf("%-8s %-18s %6s %6s %5s %5s %8s %8s %8s %7s %8s %6s\n",
		"Sess", "Mode", "Total", "Done", "Def", "Rej", "P50(ms)", "P95(ms)", "QWait", "PeakAct", "PeakRAM", "OOM>Cap")
	for _, r := range report.Scenarios {
		fmt.Printf("%-8d %-18s %6d %6d %5d %5d %8.1f %8.1f %8.1f %7d %6dMB %6d\n",
			r.Sessions, r.Mode, r.TotalRequests, r.Completed, r.Deferred, r.RejectedOrExpired,
			r.P50LatencyMs, r.P95LatencyMs, r.AvgQueueWaitMs, r.PeakActive, r.PeakEstimatedRAMMb, r.RAMBudgetOvercommits)
	}
	fmt.Println("\nFairness Index (Jain's) & Per-Session Completion Range:")
	for _, r := range report.Scenarios {
		fmt.Printf("  %2d sessions | %-18s | fairness=%.4f | per-session done=[%d..%d] | completion=%.1f%%\n",
			r.Sessions, r.Mode, r.JainsFairnessIndex, r.MinSessionCompleted, r.MaxSessionCompleted, r.CompletionRatePct)
	}
	fmt.Println("\nClosed-Loop Adaptive Calibration Demo (Simulated Slowdown Inputs):")
	d := report.CalibrationDemo
	fmt.Printf("  Initial route: %s (pred %.1f ms) -> Post-slowdown: %s (pred %.1f ms) | influenced=%v | privacyKept=%v | strictOfflineBlocked=%v\n",
		d.InitialPath, d.InitialPredictedMs, d.PostSlowdownPath, d.PostSlowdownPredMs,
		d.AdaptiveInfluenced, d.PrivacyRestrictedKept, d.StrictOfflineBlocked)
}

func buildWorkloadPool() []int {
	pool := make([]int, 0, 16)
	for i, w := range workloadCatalog {
		for k := 0; k < w.weight; k++ {
			pool = append(pool, i)
		}
	}
	return pool
}

func runBaseline(sessions, reqsPerSession int, ramCapMb int64) scenarioResult {
	rng := rand.New(rand.NewSource(int64(sessions * 101)))
	pool := buildWorkloadPool()
	start := time.Now()

	var mu sync.Mutex
	latencies := make([]float64, 0, sessions*reqsPerSession)
	perSessionDone := make([]int, sessions)
	var active, peakActive int64
	var estRAM, peakRAM int64
	var overcommits int64
	var completed, failed int

	var wg sync.WaitGroup
	for s := 0; s < sessions; s++ {
		wg.Add(1)
		go func(sessIdx int) {
			defer wg.Done()
			extraBurst := 0
			if sessIdx == 0 {
				extraBurst = 2 // noisy neighbor
			}
			total := reqsPerSession + extraBurst
			for r := 0; r < total; r++ {
				spec := workloadCatalog[pool[rng.Intn(len(pool))]]
				t0 := time.Now()
				curAct := atomic.AddInt64(&active, 1)
				for {
					prev := atomic.LoadInt64(&peakActive)
					if curAct <= prev || atomic.CompareAndSwapInt64(&peakActive, prev, curAct) {
						break
					}
				}
				curRAM := atomic.AddInt64(&estRAM, spec.memMb)
				for {
					prev := atomic.LoadInt64(&peakRAM)
					if curRAM <= prev || atomic.CompareAndSwapInt64(&peakRAM, prev, curRAM) {
						break
					}
				}
				oom := curRAM > ramCapMb
				if oom {
					atomic.AddInt64(&overcommits, 1)
				}

				// Contention factor grows linearly when >4 concurrent CPU-bound inferences collide
				contention := 1.0
				if curAct > 4 {
					contention = 1.0 + float64(curAct-4)*0.32
				}
				execDur := time.Duration(float64(spec.execMs)*contention) * time.Millisecond
				time.Sleep(execDur)

				atomic.AddInt64(&estRAM, -spec.memMb)
				atomic.AddInt64(&active, -1)

				lat := float64(time.Since(t0).Microseconds()) / 1000.0
				mu.Lock()
				latencies = append(latencies, lat)
				if oom {
					failed++
				} else {
					completed++
					perSessionDone[sessIdx]++
				}
				mu.Unlock()
			}
		}(s)
	}
	wg.Wait()

	total := sessions*reqsPerSession + 2
	minD, maxD, fairness := sessionStats(perSessionDone)
	return scenarioResult{
		Sessions:             sessions,
		Mode:                 "BASELINE_UNBOUNDED",
		TotalRequests:        total,
		Completed:            completed,
		Deferred:             0,
		RejectedOrExpired:    failed,
		CompletionRatePct:    round1(float64(completed) / float64(total) * 100.0),
		FailureRatePct:       round1(float64(failed) / float64(total) * 100.0),
		P50LatencyMs:         percentile(latencies, 0.50),
		P95LatencyMs:         percentile(latencies, 0.95),
		AvgQueueWaitMs:       0,
		PeakActive:           int(peakActive),
		PeakEstimatedRAMMb:   peakRAM,
		RAMBudgetOvercommits: overcommits,
		JainsFairnessIndex:   fairness,
		MinSessionCompleted:  minD,
		MaxSessionCompleted:  maxD,
		ElapsedMs:            round1(float64(time.Since(start).Microseconds()) / 1000.0),
		SimulatedNotice:      "Simulated contention & OOM threshold (>4608 MB)",
	}
}

func runAIFEC(sessions, reqsPerSession int, freeRAMMb uint64, maxConc, maxPerSess int) scenarioResult {
	rng := rand.New(rand.NewSource(int64(sessions * 101)))
	pool := buildWorkloadPool()

	cfg := config.DefaultConfig()
	cfg.Adaptive.ProfilePath = ""
	resMon := resources.NewResourceMonitor(cfg)
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       62.0,
		RAMUsage:       float64(8192-freeRAMMb) / 8192.0 * 100.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: freeRAMMb,
	})
	profiler := adaptive.NewProfiler(cfg.Adaptive)
	sCfg := config.SchedulerConfig{
		Enabled:              true,
		ManagedRAMBudgetMb:   8192,
		SafetyReserveRAMMb:   8192 - freeRAMMb,
		MaxGlobalConcurrency: maxConc,
		MaxPerSession:        maxPerSess,
		MaxQueueDepth:        128,
		MaxQueuePerSession:   16,
		DefaultDeadlineMs:    12000,
		LeaseTTLSeconds:      30,
		AgingIntervalMs:      250,
		DeferCPUThresholdPct: 88.0,
	}
	sched := scheduler.NewScheduler(sCfg, resMon, profiler)
	sched.Start()
	defer sched.Stop()

	start := time.Now()
	var mu sync.Mutex
	latencies := make([]float64, 0, sessions*reqsPerSession)
	waits := make([]float64, 0, sessions*reqsPerSession)
	perSessionDone := make([]int, sessions)
	var active, peakActive int64
	var estRAM, peakRAM int64
	var overcommits int64
	var completed, deferred, rejected int

	var wg sync.WaitGroup
	for s := 0; s < sessions; s++ {
		wg.Add(1)
		go func(sessIdx int) {
			defer wg.Done()
			sessRef := fmt.Sprintf("SES-BENCH-%02d", sessIdx+1)
			extraBurst := 0
			if sessIdx == 0 {
				extraBurst = 2 // same noisy neighbor
			}
			total := reqsPerSession + extraBurst
			for r := 0; r < total; r++ {
				spec := workloadCatalog[pool[rng.Intn(len(pool))]]
				reqID := fmt.Sprintf("B-%d-%d-%d", sessions, sessIdx, r)
				t0 := time.Now()
				acq := sched.Acquire(context.Background(), scheduler.AcquireRequest{
					RequestID:        reqID,
					SessionReference: sessRef,
					WorkloadType:     spec.wl,
					DeadlineMs:       12000,
				})
				if acq.Status != "ADMITTED" {
					mu.Lock()
					if acq.Status == "DEFERRED" {
						deferred++
					} else {
						rejected++
					}
					mu.Unlock()
					continue
				}

				curAct := atomic.AddInt64(&active, 1)
				for {
					prev := atomic.LoadInt64(&peakActive)
					if curAct <= prev || atomic.CompareAndSwapInt64(&peakActive, prev, curAct) {
						break
					}
				}
				curRAM := atomic.AddInt64(&estRAM, int64(acq.ReservedMemoryMb))
				for {
					prev := atomic.LoadInt64(&peakRAM)
					if curRAM <= prev || atomic.CompareAndSwapInt64(&peakRAM, prev, curRAM) {
						break
					}
				}
				if curRAM > int64(freeRAMMb) {
					atomic.AddInt64(&overcommits, 1)
				}

				execStart := time.Now()
				time.Sleep(time.Duration(spec.execMs) * time.Millisecond)
				execMs := float64(time.Since(execStart).Microseconds()) / 1000.0

				atomic.AddInt64(&estRAM, -int64(acq.ReservedMemoryMb))
				atomic.AddInt64(&active, -1)

				_, _ = profiler.RecordFeedback(adaptive.ExecutionFeedback{
					RequestID:          reqID,
					WorkloadType:       spec.wl,
					SelectedPath:       config.PathLightweightLocal,
					ModelIdentifier:    "benchmark-local",
					ExecutionLatencyMs: execMs,
					ExecutionSuccess:   true,
					SessionReference:   sessRef,
					IsSimulated:        true,
				})
				_, _ = sched.Release(scheduler.ReleaseRequest{
					LeaseID:          acq.LeaseID,
					RequestID:        reqID,
					ExecutionSuccess: true,
				})

				lat := float64(time.Since(t0).Microseconds()) / 1000.0
				mu.Lock()
				latencies = append(latencies, lat)
				waits = append(waits, acq.QueueWaitMs)
				completed++
				perSessionDone[sessIdx]++
				mu.Unlock()
			}
		}(s)
	}
	wg.Wait()

	total := sessions*reqsPerSession + 2
	minD, maxD, fairness := sessionStats(perSessionDone)
	var waitSum float64
	for _, w := range waits {
		waitSum += w
	}
	avgWait := 0.0
	if len(waits) > 0 {
		avgWait = round1(waitSum / float64(len(waits)))
	}
	return scenarioResult{
		Sessions:             sessions,
		Mode:                 "AIFEC_FAIR_SCHED",
		TotalRequests:        total,
		Completed:            completed,
		Deferred:             deferred,
		RejectedOrExpired:    rejected,
		CompletionRatePct:    round1(float64(completed) / float64(total) * 100.0),
		FailureRatePct:       round1(float64(rejected) / float64(total) * 100.0),
		P50LatencyMs:         percentile(latencies, 0.50),
		P95LatencyMs:         percentile(latencies, 0.95),
		AvgQueueWaitMs:       avgWait,
		PeakActive:           int(peakActive),
		PeakEstimatedRAMMb:   peakRAM,
		RAMBudgetOvercommits: overcommits,
		JainsFairnessIndex:   fairness,
		MinSessionCompleted:  minD,
		MaxSessionCompleted:  maxD,
		ElapsedMs:            round1(float64(time.Since(start).Microseconds()) / 1000.0),
		SimulatedNotice:      "Real Go Scheduler + simulated inference sleep",
	}
}

func runCalibrationDemo() calibrationDemo {
	cfg := config.DefaultConfig()
	cfg.StrictOfflineMode = true
	cfg.Adaptive.ProfilePath = ""
	cfg.Adaptive.MinSamplesForBlend = 5
	cfg.Adaptive.MatureSampleCount = 15

	lru := cache.NewLRUCache(50, time.Hour)
	qm := quota.NewQuotaManager(50, 0.05)
	nm := network.NewNetworkManager()
	reg := paths.NewPathRegistry(cfg)
	resMon := resources.NewResourceMonitorWithNetwork(cfg, nm)
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       25,
		RAMUsage:       40,
		RAMTotalMb:     8192,
		RAMAvailableMb: 4900,
		NetworkStatus:  config.NetworkGood,
	})
	feas := feasibility.NewFilter(cfg, reg, lru, nm, qm)
	profiler := adaptive.NewProfiler(cfg.Adaptive)
	sc := scoring.NewScorer(cfg)
	sc.SetProfiler(profiler)
	coord := paths.NewExecutionCoordinator(cfg, lru, qm, nm)
	tracker := metrics.NewTracker(100)
	engine := router.NewEngine(cfg, resMon, feas, sc, reg, coord, lru, nm, qm, tracker)
	engine.SetProfiler(profiler)

	before, _ := engine.Route(context.Background(), &router.RouteRequest{
		RequestID:    "CAL-BEFORE",
		WorkloadType: config.WorkloadSpeechToText,
		Complexity:   config.ComplexityMedium,
		Priority:     config.PriorityHigh,
	})

	for i := 1; i <= 15; i++ {
		_, _ = profiler.RecordFeedback(adaptive.ExecutionFeedback{
			RequestID:          fmt.Sprintf("CAL-SLOW-%d", i),
			WorkloadType:       config.WorkloadSpeechToText,
			SelectedPath:       config.PathHigherCapabilityLocal,
			ModelIdentifier:    "whisper-base.en",
			ExecutionLatencyMs: 3600,
			PredictedLatencyMs: 320,
			ExecutionSuccess:   i%2 == 0,
			IsSimulated:        true,
		})
		_, _ = profiler.RecordFeedback(adaptive.ExecutionFeedback{
			RequestID:          fmt.Sprintf("CAL-FAST-%d", i),
			WorkloadType:       config.WorkloadSpeechToText,
			SelectedPath:       config.PathLightweightLocal,
			ModelIdentifier:    "whisper-tiny.en",
			ExecutionLatencyMs: 65,
			PredictedLatencyMs: 85,
			ExecutionSuccess:   true,
			IsSimulated:        true,
		})
	}

	after, _ := engine.Route(context.Background(), &router.RouteRequest{
		RequestID:    "CAL-AFTER",
		WorkloadType: config.WorkloadSpeechToText,
		Complexity:   config.ComplexityMedium,
		Priority:     config.PriorityHigh,
		Payload:      map[string]interface{}{"requestedPath": "CLOUD_API", "cloudConfigured": true},
	})
	qgen, _ := engine.Route(context.Background(), &router.RouteRequest{
		RequestID:    "CAL-QGEN-OFFLINE",
		WorkloadType: config.WorkloadQuestionGeneration,
		Payload:      map[string]interface{}{"requestedPath": "CLOUD_API", "cloudConfigured": true},
	})

	return calibrationDemo{
		InitialPath:            string(before.SelectedPath),
		InitialPredictedMs:     before.PredictedLatencyMs,
		PostSlowdownPath:       string(after.SelectedPath),
		PostSlowdownPredMs:     after.PredictedLatencyMs,
		AdaptiveInfluenced:     after.AdaptiveInfluenced,
		PrivacyRestrictedKept:  after.PrivacyRestricted && after.SelectedPath != config.PathCloudAPI,
		StrictOfflineBlocked:   qgen.SelectedPath != config.PathCloudAPI && qgen.StrictOfflineMode,
		SimulatedSlowdownInput: true,
	}
}

func sessionStats(counts []int) (int, int, float64) {
	if len(counts) == 0 {
		return 0, 0, 1.0
	}
	minV, maxV := counts[0], counts[0]
	var sum, sumSq float64
	for _, c := range counts {
		if c < minV {
			minV = c
		}
		if c > maxV {
			maxV = c
		}
		sum += float64(c)
		sumSq += float64(c * c)
	}
	j := 1.0
	if sumSq > 0 {
		j = math.Round(((sum*sum)/(float64(len(counts))*sumSq))*10000) / 10000
	}
	return minV, maxV, j
}

func percentile(vals []float64, q float64) float64 {
	if len(vals) == 0 {
		return 0
	}
	cp := append([]float64(nil), vals...)
	sort.Float64s(cp)
	pos := q * float64(len(cp)-1)
	lo := int(math.Floor(pos))
	hi := int(math.Ceil(pos))
	if lo == hi {
		return round1(cp[lo])
	}
	frac := pos - float64(lo)
	return round1(cp[lo]*(1.0-frac) + cp[hi]*frac)
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}
