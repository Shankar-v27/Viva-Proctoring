package test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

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

// setupTestEngine helper to initialize router with mocked environment
func setupTestEngine(t *testing.T) (*router.Engine, *resources.ResourceMonitor, *network.NetworkManager, *quota.QuotaManager, *cache.LRUCache) {
	cfg := config.DefaultConfig()
	cfg.MockExecution = true

	lru := cache.NewLRUCache(100, 1*time.Hour)
	qm := quota.NewQuotaManager(50, 0.05)
	nm := network.NewNetworkManager()
	reg := paths.NewPathRegistry(cfg)
	resMon := resources.NewResourceMonitorWithNetwork(cfg, nm)
	feas := feasibility.NewFilter(cfg, reg, lru, nm, qm)
	sc := scoring.NewScorer(cfg)
	coord := paths.NewExecutionCoordinator(cfg, lru, qm, nm)
	tracker := metrics.NewTracker(100)

	engine := router.NewEngine(cfg, resMon, feas, sc, reg, coord, lru, nm, qm, tracker)
	return engine, resMon, nm, qm, lru
}

// -------------------------------------------------------------
// PRIMARY PS1 DEMONSTRATION SCENARIOS (1 to 5)
// -------------------------------------------------------------

// SCENARIO 1: Normal resources -> Higher-capability local execution when feasible
func TestScenario1_NormalResources_HigherCapabilitySelected(t *testing.T) {
	engine, resMon, _, _, _ := setupTestEngine(t)

	// Healthy college lab PC: 40% RAM usage, 4900 MB free, 25% CPU
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       25.0,
		RAMUsage:       40.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 4900,
		GPUAvailable:   false,
		NetworkStatus:  config.NetworkGood,
		LatencyMs:      20.0,
	})

	req := &router.RouteRequest{
		RequestID:    "TEST-SCENARIO-1",
		WorkloadType: config.WorkloadAnswerEvaluation, // Complex viva task
		Complexity:   config.ComplexityHigh,
		Priority:     config.PriorityHigh,
	}

	resp, err := engine.Route(context.Background(), req)
	if err != nil {
		t.Fatalf("Unexpected error: %v", err)
	}

	if resp.SelectedPath != config.PathHigherCapabilityLocal {
		t.Errorf("Expected %s under healthy resources, got %s", config.PathHigherCapabilityLocal, resp.SelectedPath)
	}

	if resp.Reasoning == "" {
		t.Error("Expected human-readable reasoning to be generated")
	}
}

// SCENARIO 2: High resource pressure -> Higher-capability becomes infeasible -> Lightweight local selected
func TestScenario2_HighResourcePressure_LightweightSelected(t *testing.T) {
	engine, resMon, _, _, _ := setupTestEngine(t)

	// Heavy RAM pressure: 87% used, only 1050 MB available (< 2048 MB required for heavy model)
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       55.0,
		RAMUsage:       87.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 1050,
		GPUAvailable:   false,
		NetworkStatus:  config.NetworkGood,
		LatencyMs:      20.0,
	})

	req := &router.RouteRequest{
		RequestID:    "TEST-SCENARIO-2",
		WorkloadType: config.WorkloadSpeechToText,
		Complexity:   config.ComplexityMedium,
		Priority:     config.PriorityHigh,
	}

	resp, err := engine.Route(context.Background(), req)
	if err != nil {
		t.Fatalf("Unexpected error: %v", err)
	}

	if resp.SelectedPath != config.PathLightweightLocal {
		t.Errorf("Expected %s under high RAM pressure, got %s", config.PathLightweightLocal, resp.SelectedPath)
	}

	// Verify HIGHER_CAPABILITY_LOCAL was marked infeasible
	if _, ok := resp.InfeasiblePaths[config.PathHigherCapabilityLocal]; !ok {
		t.Errorf("Expected HIGHER_CAPABILITY_LOCAL to be infeasible under 87%% RAM")
	}
}

// SCENARIO 3: Network failure -> Cloud path becomes infeasible -> Local/offline selected
func TestScenario3_NetworkFailure_CloudInfeasible(t *testing.T) {
	engine, _, netMgr, _, _ := setupTestEngine(t)

	// Set network to OFFLINE
	netMgr.SetStatus(config.NetworkOffline)

	req := &router.RouteRequest{
		RequestID:    "TEST-SCENARIO-3",
		WorkloadType: config.WorkloadObjectDetection,
		Complexity:   config.ComplexityMedium,
		Priority:     config.PriorityMedium,
	}

	resp, err := engine.Route(context.Background(), req)
	if err != nil {
		t.Fatalf("Unexpected error: %v", err)
	}

	if resp.SelectedPath == config.PathSimulatedCloud {
		t.Errorf("Router must NEVER select SIMULATED_CLOUD when network is offline")
	}

	// Verify SIMULATED_CLOUD is in infeasible paths with proper reason
	reason, ok := resp.InfeasiblePaths[config.PathSimulatedCloud]
	if !ok {
		t.Errorf("Expected SIMULATED_CLOUD to be flagged as infeasible")
	}
	if reason == "" {
		t.Errorf("Expected descriptive rejection reason for offline network")
	}
}

// SCENARIO 4: Repeated request -> Deterministic cache hit with immediate response
func TestScenario4_RepeatedRequest_CacheHit(t *testing.T) {
	engine, resMon, _, _, _ := setupTestEngine(t)
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       25.0,
		RAMUsage:       40.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 4900,
		GPUAvailable:   false,
		NetworkStatus:  config.NetworkGood,
		LatencyMs:      20.0,
	})

	reqPayload := map[string]interface{}{
		"studentId": "STU-9921",
		"answer":    "Polymorphism allows objects to take multiple forms through method overriding.",
	}

	req1 := &router.RouteRequest{
		RequestID:    "REQ-VIVA-01",
		WorkloadType: config.WorkloadAnswerEvaluation,
		Complexity:   config.ComplexityHigh,
		Priority:     config.PriorityHigh,
		Payload:      reqPayload,
		Execute:      true,
	}

	// 1st request -> executes and caches result
	resp1, err := engine.Route(context.Background(), req1)
	if err != nil {
		t.Fatalf("First request failed: %v", err)
	}
	if resp1.CacheHit {
		t.Errorf("First request should be cache miss")
	}

	// 2nd identical request -> cache hit
	req2 := &router.RouteRequest{
		RequestID:    "REQ-VIVA-02",
		WorkloadType: config.WorkloadAnswerEvaluation,
		Complexity:   config.ComplexityHigh,
		Priority:     config.PriorityHigh,
		Payload:      reqPayload,
		Execute:      true,
	}

	resp2, err := engine.Route(context.Background(), req2)
	if err != nil {
		t.Fatalf("Second request failed: %v", err)
	}

	if !resp2.CacheHit || resp2.SelectedPath != config.PathCache {
		t.Errorf("Expected CACHE path on repeated request, got %s (cacheHit: %v)", resp2.SelectedPath, resp2.CacheHit)
	}

	// Cache latency should be drastically lower
	if resp2.LatencyMs > resp1.LatencyMs {
		t.Errorf("Cache latency (%.2fms) should be lower than first run (%.2fms)", resp2.LatencyMs, resp1.LatencyMs)
	}
}

// SCENARIO 5: Resource recovery -> Router detects improved resources -> Higher-capability feasible again
func TestScenario5_ResourceRecovery_HigherCapabilityRestored(t *testing.T) {
	engine, resMon, _, _, _ := setupTestEngine(t)

	// Step 1: Stress state -> Lightweight selected
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       85.0,
		RAMUsage:       86.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 1100,
	})

	reqStress := &router.RouteRequest{
		RequestID:    "TEST-STRESS",
		WorkloadType: config.WorkloadFollowUpGeneration,
		Complexity:   config.ComplexityHigh,
		Priority:     config.PriorityMedium,
	}
	respStress, err := engine.Route(context.Background(), reqStress)
	if err != nil {
		t.Fatalf("Stress route failed: %v", err)
	}
	if respStress.SelectedPath == config.PathHigherCapabilityLocal {
		t.Errorf("Heavy path should not be selected under stress")
	}

	// Step 2: System recovers -> Clear overrides or set healthy state
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       20.0,
		RAMUsage:       42.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 4750,
	})

	reqRecovered := &router.RouteRequest{
		RequestID:    "TEST-RECOVERED",
		WorkloadType: config.WorkloadFollowUpGeneration,
		Complexity:   config.ComplexityHigh,
		Priority:     config.PriorityMedium,
	}
	respRecovered, err := engine.Route(context.Background(), reqRecovered)
	if err != nil {
		t.Fatalf("Recovered route failed: %v", err)
	}

	if respRecovered.SelectedPath != config.PathHigherCapabilityLocal {
		t.Errorf("Expected %s after resource recovery, got %s", config.PathHigherCapabilityLocal, respRecovered.SelectedPath)
	}
}

// -------------------------------------------------------------
// COMPREHENSIVE EDGE-CASE & UNIT TESTS
// -------------------------------------------------------------

func TestHighCPUPressure(t *testing.T) {
	engine, resMon, _, _, _ := setupTestEngine(t)

	// CPU saturated at 94%
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       94.0,
		RAMUsage:       50.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 4096,
	})

	req := &router.RouteRequest{
		RequestID:    "TEST-HIGH-CPU",
		WorkloadType: config.WorkloadAnswerEvaluation,
		Complexity:   config.ComplexityHigh,
		Priority:     config.PriorityHigh,
	}

	resp, err := engine.Route(context.Background(), req)
	if err != nil {
		t.Fatalf("Route failed: %v", err)
	}

	if resp.SelectedPath == config.PathHigherCapabilityLocal {
		t.Errorf("Higher capability path should be disqualified under 94%% CPU")
	}
}

func TestCloudQuotaExhaustion(t *testing.T) {
	engine, _, _, quotaMgr, _ := setupTestEngine(t)

	// Exhaust quota
	quotaMgr.SetRemaining(0)

	req := &router.RouteRequest{
		RequestID:    "TEST-QUOTA",
		WorkloadType: config.WorkloadAnswerEvaluation,
		Complexity:   config.ComplexityHigh,
		Priority:     config.PriorityLow,
	}

	resp, err := engine.Route(context.Background(), req)
	if err != nil {
		t.Fatalf("Route failed: %v", err)
	}

	if resp.SelectedPath == config.PathSimulatedCloud {
		t.Errorf("Router must not select cloud when quota is 0")
	}
	if _, ok := resp.InfeasiblePaths[config.PathSimulatedCloud]; !ok {
		t.Errorf("SIMULATED_CLOUD should be listed in InfeasiblePaths when quota is 0")
	}
}

func TestNoComplexitySupplied(t *testing.T) {
	engine, _, _, _, _ := setupTestEngine(t)

	// Request without complexity
	req := &router.RouteRequest{
		RequestID:    "TEST-NO-COMPLEXITY",
		WorkloadType: config.WorkloadAnswerEvaluation,
		// Complexity left empty
	}

	resp, err := engine.Route(context.Background(), req)
	if err != nil {
		t.Fatalf("Expected router to handle missing complexity gracefully: %v", err)
	}

	if resp.SelectedPath == "" {
		t.Error("Selected path should not be empty")
	}
}

func TestPriorityRules_HighVsLow(t *testing.T) {
	engine, _, _, _, _ := setupTestEngine(t)

	reqHigh := &router.RouteRequest{
		RequestID:    "TEST-PRIO-HIGH",
		WorkloadType: config.WorkloadSpeechToText,
		Priority:     config.PriorityHigh,
	}
	respHigh, err := engine.Route(context.Background(), reqHigh)
	if err != nil {
		t.Fatalf("High priority route failed: %v", err)
	}

	reqLow := &router.RouteRequest{
		RequestID:    "TEST-PRIO-LOW",
		WorkloadType: config.WorkloadSpeechToText,
		Priority:     config.PriorityLow,
	}
	respLow, err := engine.Route(context.Background(), reqLow)
	if err != nil {
		t.Fatalf("Low priority route failed: %v", err)
	}

	// Verify scoring weight differences applied
	highScores := respHigh.ScoreDetails[respHigh.SelectedPath]
	lowScores := respLow.ScoreDetails[respLow.SelectedPath]

	if highScores.AppliedWeights.WeightLatency <= lowScores.AppliedWeights.WeightLatency {
		t.Errorf("High priority should assign higher weight to latency (got %v vs %v)",
			highScores.AppliedWeights.WeightLatency, lowScores.AppliedWeights.WeightLatency)
	}
}

func TestBaselineComparison(t *testing.T) {
	engine, resMon, _, _, _ := setupTestEngine(t)

	// Under high pressure, fixed HIGHER_CAPABILITY_LOCAL should fail, while AI-ROUTE adapts
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       85.0,
		RAMUsage:       91.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 720,
	})

	req := &router.RouteRequest{
		RequestID:    "BENCHMARK-01",
		WorkloadType: config.WorkloadAnswerEvaluation,
		Complexity:   config.ComplexityHigh,
		Priority:     config.PriorityHigh,
	}

	comp, err := engine.CompareWithBaseline(context.Background(), req, config.PathHigherCapabilityLocal)
	if err != nil {
		t.Fatalf("Baseline comparison failed: %v", err)
	}

	if comp.BaselineSuccess {
		t.Errorf("Baseline fixed execution should fail under 91%% RAM pressure")
	}
	if !comp.AIRouteSuccess {
		t.Errorf("AI-ROUTE should succeed by adapting path")
	}
	if !comp.AdaptationObserved {
		t.Errorf("Expected adaptation to be recorded")
	}
}

func TestHardPrivacyPolicy_ProhibitsCloudForAllStudentAndProctoringWorkloads(t *testing.T) {
	engine, resMon, _, _, _ := setupTestEngine(t)

	// Even when host is under severe RAM pressure and network+quota are healthy,
	// student/proctoring workloads MUST NEVER route to CLOUD_API or SIMULATED_CLOUD.
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       88.0,
		RAMUsage:       92.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 256,
		NetworkStatus:  config.NetworkGood,
		LatencyMs:      10.0,
	})

	prohibited := []config.WorkloadType{
		config.WorkloadIdentityVerification,
		config.WorkloadFaceDetection,
		config.WorkloadMultipleFaceDetection,
		config.WorkloadStudentAbsenceDetection,
		config.WorkloadObjectDetection,
		config.WorkloadSpeechToText,
		config.WorkloadAnswerEvaluation,
		config.WorkloadCommunicationAnalysis,
		config.WorkloadFollowUpGeneration,
	}

	for _, wl := range prohibited {
		resp, err := engine.Route(context.Background(), &router.RouteRequest{
			WorkloadType: wl,
			Complexity:   config.ComplexityHigh,
			Priority:     config.PriorityHigh,
			Payload: map[string]interface{}{
				"requestedPath":   "CLOUD_API",
				"cloudConfigured": true,
			},
		})
		if err != nil {
			t.Fatalf("Workload %s errored: %v", wl, err)
		}
		if resp.SelectedPath == config.PathCloudAPI || resp.SelectedPath == config.PathSimulatedCloud {
			t.Fatalf("Privacy policy breach: workload %s routed to %s", wl, resp.SelectedPath)
		}
		if !resp.PrivacyRestricted {
			t.Errorf("Expected PrivacyRestricted=true for %s", wl)
		}
		if _, blocked := resp.InfeasiblePaths[config.PathCloudAPI]; !blocked {
			t.Errorf("Expected CLOUD_API in InfeasiblePaths for %s", wl)
		}
	}
}

func TestQuestionGenerationRouting_CloudLocalQuotaAndOffline(t *testing.T) {
	// Legacy PS1 contract test with strict offline mode explicitly opted out to verify
	// quota/offline/requestedPath policy checks. Strict-offline-by-default is verified in adaptive_profiler_test.go.
	cfg := config.DefaultConfig()
	cfg.MockExecution = true
	cfg.StrictOfflineMode = false
	cfg.CloudConfigured = true
	lru := cache.NewLRUCache(100, 1*time.Hour)
	quotaMgr := quota.NewQuotaManager(50, 0.05)
	netMgr := network.NewNetworkManager()
	reg := paths.NewPathRegistry(cfg)
	resMon := resources.NewResourceMonitorWithNetwork(cfg, netMgr)
	feas := feasibility.NewFilter(cfg, reg, lru, netMgr, quotaMgr)
	sc := scoring.NewScorer(cfg)
	coord := paths.NewExecutionCoordinator(cfg, lru, quotaMgr, netMgr)
	tracker := metrics.NewTracker(100)
	engine := router.NewEngine(cfg, resMon, feas, sc, reg, coord, lru, netMgr, quotaMgr, tracker)
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       25.0,
		RAMUsage:       40.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 4900,
		GPUAvailable:   false,
		NetworkStatus:  config.NetworkGood,
		LatencyMs:      20.0,
	})

	// 1. CLOUD_API allowed when configured, online, and quota > 0
	respCloud, err := engine.Route(context.Background(), &router.RouteRequest{
		WorkloadType: config.WorkloadQuestionGeneration,
		Payload: map[string]interface{}{
			"requestedPath":   "CLOUD_API",
			"cloudConfigured": true,
			"topic":           "Operating Systems",
		},
	})
	if err != nil {
		t.Fatalf("Cloud QGen failed: %v", err)
	}
	if respCloud.SelectedPath != config.PathCloudAPI || respCloud.ReasonCode != "CLOUD_ALLOWED_QGEN" {
		t.Errorf("Expected CLOUD_API (CLOUD_ALLOWED_QGEN), got %s (%s)", respCloud.SelectedPath, respCloud.ReasonCode)
	}

	// 2. LOCAL_MODEL explicitly requested -> selects LOCAL_MODEL
	respLocal, err := engine.Route(context.Background(), &router.RouteRequest{
		WorkloadType: config.WorkloadQuestionGeneration,
		Payload: map[string]interface{}{
			"requestedPath":   "LOCAL_MODEL",
			"cloudConfigured": true,
			"topic":           "Operating Systems",
		},
	})
	if err != nil || respLocal.SelectedPath != config.PathLocalModel {
		t.Fatalf("Expected LOCAL_MODEL when requested, got %s (err=%v)", respLocal.SelectedPath, err)
	}

	// 3. Quota exhausted -> CLOUD_API rejected -> LOCAL_MODEL selected
	quotaMgr.SetRemaining(0)
	respQuota, err := engine.Route(context.Background(), &router.RouteRequest{
		WorkloadType: config.WorkloadQuestionGeneration,
		Payload: map[string]interface{}{
			"requestedPath":   "CLOUD_API",
			"cloudConfigured": true,
			"topic":           "Computer Networks",
		},
	})
	if err != nil || respQuota.SelectedPath != config.PathLocalModel || !respQuota.FallbackUsed {
		t.Fatalf("Expected LOCAL_MODEL fallback on quota exhaustion, got %s (fallback=%v, err=%v)", respQuota.SelectedPath, respQuota.FallbackUsed, err)
	}

	// 4. Offline network -> CLOUD_API rejected -> LOCAL_MODEL selected
	quotaMgr.Reset()
	netMgr.SetStatus(config.NetworkOffline)
	respOff, err := engine.Route(context.Background(), &router.RouteRequest{
		WorkloadType: config.WorkloadQuestionGeneration,
		Payload: map[string]interface{}{
			"requestedPath":   "CLOUD_API",
			"cloudConfigured": true,
			"topic":           "Databases",
		},
	})
	if err != nil || respOff.SelectedPath != config.PathLocalModel {
		t.Fatalf("Expected LOCAL_MODEL fallback when offline, got %s (err=%v)", respOff.SelectedPath, err)
	}
}

func TestV1CompatibilityEndpointsAndNetworkSync(t *testing.T) {
	cfg := config.DefaultConfig()
	cfg.MockExecution = true
	lru := cache.NewLRUCache(100, 1*time.Hour)
	qm := quota.NewQuotaManager(50, 0.05)
	nm := network.NewNetworkManager()
	reg := paths.NewPathRegistry(cfg)
	resMon := resources.NewResourceMonitorWithNetwork(cfg, nm)
	feas := feasibility.NewFilter(cfg, reg, lru, nm, qm)
	sc := scoring.NewScorer(cfg)
	coord := paths.NewExecutionCoordinator(cfg, lru, qm, nm)
	tracker := metrics.NewTracker(100)
	engine := router.NewEngine(cfg, resMon, feas, sc, reg, coord, lru, nm, qm, tracker)

	h := api.NewHandler(engine, cfg)
	routerHandler := api.SetupRouter(h)

	nm.SetStatus(config.NetworkDegraded)

	reqRes := httptest.NewRequest(http.MethodGet, "/api/v1/resource-status", nil)
	recRes := httptest.NewRecorder()
	routerHandler.ServeHTTP(recRes, reqRes)
	if recRes.Code != http.StatusOK {
		t.Fatalf("Expected 200 from /api/v1/resource-status, got %d", recRes.Code)
	}
	var state resources.ResourceState
	if err := json.Unmarshal(recRes.Body.Bytes(), &state); err != nil {
		t.Fatalf("Failed to decode resource status: %v", err)
	}
	if state.NetworkStatus != config.NetworkDegraded {
		t.Errorf("Expected synchronized DEGRADED network status, got %s", state.NetworkStatus)
	}

	body, _ := json.Marshal(map[string]interface{}{
		"workloadType": "FOLLOW_UP_GENERATION",
	})
	reqRoute := httptest.NewRequest(http.MethodPost, "/api/v1/route", bytes.NewReader(body))
	recRoute := httptest.NewRecorder()
	routerHandler.ServeHTTP(recRoute, reqRoute)
	if recRoute.Code != http.StatusOK {
		t.Fatalf("Expected 200 from /api/v1/route, got %d", recRoute.Code)
	}

	reqHealth := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	recHealth := httptest.NewRecorder()
	routerHandler.ServeHTTP(recHealth, reqHealth)
	if recHealth.Code != http.StatusOK {
		t.Fatalf("Expected 200 from /api/v1/health, got %d", recHealth.Code)
	}

	// Verify Spring Boot cross-session cache store -> subsequent route produces CACHE_HIT with stored output
	sharedPayload := map[string]interface{}{
		"questionText":  "Explain virtual memory paging.",
		"studentAnswer": "Virtual memory maps pages to physical frames using page tables.",
	}
	storeBody, _ := json.Marshal(map[string]interface{}{
		"workloadType": "ANSWER_EVALUATION",
		"complexity":   "HIGH",
		"priority":     "HIGH",
		"payload":      sharedPayload,
		"result": map[string]interface{}{
			"semanticScore": 89.5,
			"evaluation":    "CORRECT",
		},
		"executionMs": 115.0,
	})
	recStore := httptest.NewRecorder()
	routerHandler.ServeHTTP(recStore, httptest.NewRequest(http.MethodPost, "/cache/store", bytes.NewReader(storeBody)))
	if recStore.Code != http.StatusOK {
		t.Fatalf("Expected 200 from /cache/store, got %d", recStore.Code)
	}

	repeatBody, _ := json.Marshal(map[string]interface{}{
		"requestId":    "REQ-SESSION2-CACHE",
		"workloadType": "ANSWER_EVALUATION",
		"complexity":   "HIGH",
		"priority":     "HIGH",
		"payload":      sharedPayload,
		"execute":      false,
	})
	recCacheRoute := httptest.NewRecorder()
	routerHandler.ServeHTTP(recCacheRoute, httptest.NewRequest(http.MethodPost, "/api/v1/route", bytes.NewReader(repeatBody)))
	if recCacheRoute.Code != http.StatusOK {
		t.Fatalf("Expected 200 on cached route, got %d", recCacheRoute.Code)
	}
	var cachedResp router.RouteResponse
	if err := json.Unmarshal(recCacheRoute.Body.Bytes(), &cachedResp); err != nil {
		t.Fatalf("Failed to decode cached route response: %v", err)
	}
	if cachedResp.SelectedPath != config.PathCache || !cachedResp.CacheHit {
		t.Fatalf("Expected CACHE hit after /cache/store, got %s (cacheHit=%v)", cachedResp.SelectedPath, cachedResp.CacheHit)
	}
	if cachedResp.ExecutionResult == nil || cachedResp.ExecutionResult.Output == nil {
		t.Fatalf("Expected cached ExecutionResult.Output to be returned on CACHE hit")
	}
}
