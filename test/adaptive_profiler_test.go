package test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/adaptive"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/api"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/cache"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/feasibility"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/metrics"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/network"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/paths"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/quota"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/resources"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/router"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/scoring"
)

func setupAdaptiveEngine(t *testing.T, profilePath string) (*router.Engine, *adaptive.Profiler, *resources.ResourceMonitor) {
	t.Helper()
	cfg := config.DefaultConfig()
	cfg.MockExecution = true
	cfg.StrictOfflineMode = true
	cfg.Adaptive.ProfilePath = profilePath
	cfg.Adaptive.EWMAAlpha = 0.35
	cfg.Adaptive.MinSamplesForBlend = 5
	cfg.Adaptive.MatureSampleCount = 15

	lru := cache.NewLRUCache(100, 1*time.Hour)
	qm := quota.NewQuotaManager(50, 0.05)
	nm := network.NewNetworkManager()
	reg := paths.NewPathRegistry(cfg)
	resMon := resources.NewResourceMonitorWithNetwork(cfg, nm)
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       25.0,
		RAMUsage:       40.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 4900,
		NetworkStatus:  config.NetworkGood,
		LatencyMs:      20.0,
	})
	feas := feasibility.NewFilter(cfg, reg, lru, nm, qm)
	profiler := adaptive.NewProfiler(cfg.Adaptive)
	sc := scoring.NewScorer(cfg)
	sc.SetProfiler(profiler)
	coord := paths.NewExecutionCoordinator(cfg, lru, qm, nm)
	tracker := metrics.NewTracker(100)
	engine := router.NewEngine(cfg, resMon, feas, sc, reg, coord, lru, nm, qm, tracker)
	engine.SetProfiler(profiler)
	return engine, profiler, resMon
}

func TestStrictOfflineMode_BlocksCloudEvenWhenConfiguredAndRequested(t *testing.T) {
	engine, _, _ := setupAdaptiveEngine(t, "")
	resp, err := engine.Route(context.Background(), &router.RouteRequest{
		RequestID:    "REQ-STRICT-OFFLINE",
		WorkloadType: config.WorkloadQuestionGeneration,
		Payload: map[string]interface{}{
			"requestedPath":   "CLOUD_API",
			"cloudConfigured": true,
			"topic":           "Distributed Systems",
		},
	})
	if err != nil {
		t.Fatalf("Route error: %v", err)
	}
	if resp.SelectedPath == config.PathCloudAPI || resp.SelectedPath == config.PathSimulatedCloud {
		t.Fatalf("Strict offline mode MUST block cloud paths, got %s", resp.SelectedPath)
	}
	if !resp.StrictOfflineMode {
		t.Errorf("Expected StrictOfflineMode=true in response")
	}
	if resp.ReasonCode != "STRICT_OFFLINE_LOCAL_ONLY" {
		t.Errorf("Expected STRICT_OFFLINE_LOCAL_ONLY reason code, got %s", resp.ReasonCode)
	}
	if _, blocked := resp.InfeasiblePaths[config.PathCloudAPI]; !blocked {
		t.Errorf("Expected CLOUD_API to be infeasible under strict offline mode")
	}
}

func TestAdaptiveProfiler_ColdStartInsufficientWarmMatureAndEWMA(t *testing.T) {
	_, profiler, _ := setupAdaptiveEngine(t, "")

	// Cold start: not influenced
	est0 := profiler.LookupEstimate(config.WorkloadSpeechToText, config.PathLightweightLocal, "whisper-tiny", 85)
	if est0.Influenced || est0.Maturity != adaptive.MaturityColdStart {
		t.Fatalf("Expected cold start non-influenced estimate, got %+v", est0)
	}

	// 4 samples -> INSUFFICIENT_SAMPLES (below threshold of 5)
	for i := 1; i <= 4; i++ {
		resp, err := profiler.RecordFeedback(adaptive.ExecutionFeedback{
			RequestID:          fmt.Sprintf("FB-INSUF-%d", i),
			WorkloadType:       config.WorkloadSpeechToText,
			SelectedPath:       config.PathLightweightLocal,
			ModelIdentifier:    "whisper-tiny",
			ExecutionLatencyMs: 400,
			PredictedLatencyMs: 85,
			ExecutionSuccess:   true,
			MemoryBeforeMb:     4000,
			MemoryAfterMb:      3400,
		})
		if err != nil {
			t.Fatalf("RecordFeedback failed: %v", err)
		}
		if resp.Maturity != adaptive.MaturityInsufficient {
			t.Errorf("Sample %d expected INSUFFICIENT_SAMPLES, got %s", i, resp.Maturity)
		}
	}
	estInsuf := profiler.LookupEstimate(config.WorkloadSpeechToText, config.PathLightweightLocal, "whisper-tiny", 85)
	if estInsuf.Influenced {
		t.Errorf("Estimate must NOT influence scoring before MinSamplesForBlend")
	}

	// Sample 5..14 -> WARM and actively influencing
	for i := 5; i <= 14; i++ {
		resp, err := profiler.RecordFeedback(adaptive.ExecutionFeedback{
			RequestID:          fmt.Sprintf("FB-WARM-%d", i),
			WorkloadType:       config.WorkloadSpeechToText,
			SelectedPath:       config.PathLightweightLocal,
			ModelIdentifier:    "whisper-tiny",
			ExecutionLatencyMs: 420,
			PredictedLatencyMs: 85,
			ExecutionSuccess:   true,
			MemoryBeforeMb:     4000,
			MemoryAfterMb:      3200,
		})
		if err != nil {
			t.Fatalf("RecordFeedback failed: %v", err)
		}
		if resp.Maturity != adaptive.MaturityWarm {
			t.Errorf("Sample %d expected WARM, got %s", i, resp.Maturity)
		}
	}
	estWarm := profiler.LookupEstimate(config.WorkloadSpeechToText, config.PathLightweightLocal, "whisper-tiny", 85)
	if !estWarm.Influenced || estWarm.EstimatedLatencyMs <= 85 {
		t.Fatalf("Expected WARM influenced latency > 85ms, got %+v", estWarm)
	}

	// Sample 15 -> MATURE
	respMature, err := profiler.RecordFeedback(adaptive.ExecutionFeedback{
		RequestID:          "FB-MATURE-15",
		WorkloadType:       config.WorkloadSpeechToText,
		SelectedPath:       config.PathLightweightLocal,
		ModelIdentifier:    "whisper-tiny",
		ExecutionLatencyMs: 450,
		ExecutionSuccess:   true,
	})
	if err != nil || respMature.Maturity != adaptive.MaturityMature {
		t.Fatalf("Expected MATURE profile at 15 samples, got %+v (err=%v)", respMature, err)
	}
}

func TestAdaptiveProfiler_DuplicateAndInvalidFeedback(t *testing.T) {
	_, profiler, _ := setupAdaptiveEngine(t, "")

	fb := adaptive.ExecutionFeedback{
		RequestID:          "FB-DUP-1",
		WorkloadType:       config.WorkloadAnswerEvaluation,
		SelectedPath:       config.PathHigherCapabilityLocal,
		ExecutionLatencyMs: 310,
		ExecutionSuccess:   true,
	}
	r1, err := profiler.RecordFeedback(fb)
	if err != nil || r1.Status != "RECORDED" || !r1.ProfileUpdated {
		t.Fatalf("Expected RECORDED, got %+v (err=%v)", r1, err)
	}
	r2, err := profiler.RecordFeedback(fb)
	if err != nil || r2.Status != "DUPLICATE_IGNORED" || r2.ProfileUpdated {
		t.Fatalf("Expected DUPLICATE_IGNORED, got %+v (err=%v)", r2, err)
	}

	// Invalid cases
	invalids := []adaptive.ExecutionFeedback{
		{RequestID: "", WorkloadType: config.WorkloadAnswerEvaluation, SelectedPath: config.PathLocalModel, ExecutionLatencyMs: 10},
		{RequestID: "BAD-NEG", WorkloadType: config.WorkloadAnswerEvaluation, SelectedPath: config.PathLocalModel, ExecutionLatencyMs: -5},
		{RequestID: "BAD-NAN", WorkloadType: config.WorkloadAnswerEvaluation, SelectedPath: config.PathLocalModel, ExecutionLatencyMs: math.NaN()},
		{RequestID: "BAD-INF", WorkloadType: config.WorkloadAnswerEvaluation, SelectedPath: config.PathLocalModel, ExecutionLatencyMs: math.Inf(1)},
		{RequestID: "BAD-NO-WL", WorkloadType: "", SelectedPath: config.PathLocalModel, ExecutionLatencyMs: 10},
	}
	for _, inv := range invalids {
		if _, err := profiler.RecordFeedback(inv); err == nil {
			t.Errorf("Expected validation error for %+v", inv)
		}
	}
}

func TestAdaptiveProfiler_SelfCalibratingSlowdownShiftsRoutingWithoutBreakingPrivacy(t *testing.T) {
	engine, profiler, _ := setupAdaptiveEngine(t, "")

	// Before learning: HIGHER_CAPABILITY_LOCAL wins for MEDIUM complexity SpeechToText
	before, err := engine.Route(context.Background(), &router.RouteRequest{
		RequestID:    "ADAPT-BEFORE",
		WorkloadType: config.WorkloadSpeechToText,
		Complexity:   config.ComplexityMedium,
		Priority:     config.PriorityHigh,
	})
	if err != nil {
		t.Fatalf("Before route failed: %v", err)
	}
	initialPath := before.SelectedPath

	// Simulate repeated severe slowdown and failures on HIGHER_CAPABILITY_LOCAL, fast reliable LIGHTWEIGHT_LOCAL
	for i := 1; i <= 18; i++ {
		_, _ = profiler.RecordFeedback(adaptive.ExecutionFeedback{
			RequestID:          fmt.Sprintf("SIM-SLOW-HEAVY-%d", i),
			WorkloadType:       config.WorkloadSpeechToText,
			SelectedPath:       config.PathHigherCapabilityLocal,
			ModelIdentifier:    "whisper-base.en",
			ExecutionLatencyMs: 4200,
			PredictedLatencyMs: 320,
			ExecutionSuccess:   i%2 == 0, // 50% failure rate
			FailureCategory:    "TIMEOUT",
			IsSimulated:        true,
		})
		_, _ = profiler.RecordFeedback(adaptive.ExecutionFeedback{
			RequestID:          fmt.Sprintf("SIM-FAST-LIGHT-%d", i),
			WorkloadType:       config.WorkloadSpeechToText,
			SelectedPath:       config.PathLightweightLocal,
			ModelIdentifier:    "whisper-tiny.en",
			ExecutionLatencyMs: 60,
			PredictedLatencyMs: 85,
			ExecutionSuccess:   true,
			IsSimulated:        true,
		})
	}

	after, err := engine.Route(context.Background(), &router.RouteRequest{
		RequestID:    "ADAPT-AFTER",
		WorkloadType: config.WorkloadSpeechToText,
		Complexity:   config.ComplexityMedium,
		Priority:     config.PriorityHigh,
		Payload: map[string]interface{}{
			"requestedPath":   "CLOUD_API",
			"cloudConfigured": true,
		},
	})
	if err != nil {
		t.Fatalf("After route failed: %v", err)
	}
	if !after.AdaptiveInfluenced {
		t.Errorf("Expected AdaptiveInfluenced=true after 18 feedback samples")
	}
	if after.SelectedPath != config.PathLightweightLocal {
		t.Errorf("Expected slowdown calibration to shift from %s to LIGHTWEIGHT_LOCAL, got %s", initialPath, after.SelectedPath)
	}
	if after.SelectedPath == config.PathCloudAPI || after.SelectedPath == config.PathSimulatedCloud {
		t.Fatalf("Privacy breach: learning must never enable cloud execution")
	}
	if !after.PrivacyRestricted {
		t.Errorf("Expected PrivacyRestricted=true to remain enforced")
	}
}

func TestAdaptiveProfiler_PersistenceAndCorruptedFileRecovery(t *testing.T) {
	tmpDir := t.TempDir()
	profPath := filepath.Join(tmpDir, "profiles.json")

	_, p1, _ := setupAdaptiveEngine(t, profPath)
	for i := 1; i <= 6; i++ {
		if _, err := p1.RecordFeedback(adaptive.ExecutionFeedback{
			RequestID:          fmt.Sprintf("PERSIST-%d", i),
			WorkloadType:       config.WorkloadFaceDetection,
			SelectedPath:       config.PathLightweightLocal,
			ModelIdentifier:    "opencv-yunet",
			ExecutionLatencyMs: 42.5,
			ExecutionSuccess:   true,
		}); err != nil {
			t.Fatalf("Record failed: %v", err)
		}
	}
	if err := p1.SaveToDisk(); err != nil {
		t.Fatalf("SaveToDisk failed: %v", err)
	}

	// Reload from disk in new Profiler instance
	_, p2, _ := setupAdaptiveEngine(t, profPath)
	est := p2.LookupEstimate(config.WorkloadFaceDetection, config.PathLightweightLocal, "opencv-yunet", 85)
	if est.SampleCount != 6 || !est.Influenced {
		t.Fatalf("Expected persisted profile with 6 samples, got %+v", est)
	}

	// Corrupted JSON file must recover safely as cold-start
	corruptPath := filepath.Join(tmpDir, "corrupt.json")
	if err := os.WriteFile(corruptPath, []byte("{not-valid-json"), 0o600); err != nil {
		t.Fatalf("Failed writing corrupt file: %v", err)
	}
	_, p3, _ := setupAdaptiveEngine(t, corruptPath)
	if snap := p3.Snapshot(); snap.ProfileCount != 0 {
		t.Fatalf("Expected empty cold-start on corrupted file, got %d profiles", snap.ProfileCount)
	}
}

func TestAdaptiveHTTPHandlers_AndInternalToken(t *testing.T) {
	cfg := config.DefaultConfig()
	cfg.InternalServiceToken = "secret-local-token"
	lru := cache.NewLRUCache(50, time.Hour)
	qm := quota.NewQuotaManager(50, 0.05)
	nm := network.NewNetworkManager()
	reg := paths.NewPathRegistry(cfg)
	resMon := resources.NewResourceMonitorWithNetwork(cfg, nm)
	feas := feasibility.NewFilter(cfg, reg, lru, nm, qm)
	profiler := adaptive.NewProfiler(cfg.Adaptive)
	sc := scoring.NewScorer(cfg)
	sc.SetProfiler(profiler)
	coord := paths.NewExecutionCoordinator(cfg, lru, qm, nm)
	tracker := metrics.NewTracker(50)
	engine := router.NewEngine(cfg, resMon, feas, sc, reg, coord, lru, nm, qm, tracker)
	engine.SetProfiler(profiler)

	h := api.NewHandler(engine, cfg)
	srv := api.SetupRouter(h)

	body, _ := json.Marshal(adaptive.ExecutionFeedback{
		RequestID:          "HTTP-FB-1",
		WorkloadType:       config.WorkloadObjectDetection,
		SelectedPath:       config.PathLightweightLocal,
		ExecutionLatencyMs: 95,
		ExecutionSuccess:   true,
	})

	// Missing token -> 401
	recUnauth := httptest.NewRecorder()
	srv.ServeHTTP(recUnauth, httptest.NewRequest(http.MethodPost, "/execution-feedback", bytes.NewReader(body)))
	if recUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("Expected 401 without internal token, got %d", recUnauth.Code)
	}

	// Valid token -> 200
	reqOk := httptest.NewRequest(http.MethodPost, "/execution-feedback", bytes.NewReader(body))
	reqOk.Header.Set("X-Internal-Token", "secret-local-token")
	recOk := httptest.NewRecorder()
	srv.ServeHTTP(recOk, reqOk)
	if recOk.Code != http.StatusOK {
		t.Fatalf("Expected 200 with valid internal token, got %d (%s)", recOk.Code, recOk.Body.String())
	}

	// Read-only profiles endpoint
	recGet := httptest.NewRecorder()
	srv.ServeHTTP(recGet, httptest.NewRequest(http.MethodGet, "/adaptive/profiles", nil))
	if recGet.Code != http.StatusOK {
		t.Fatalf("Expected 200 from /adaptive/profiles, got %d", recGet.Code)
	}
}
