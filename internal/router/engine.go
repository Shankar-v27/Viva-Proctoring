package router

import (
	"context"
	"fmt"
	"log/slog"
	"math"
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
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/scheduler"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/scoring"
)

// Engine is the central AI request routing engine for AI-ROUTE VIVA
type Engine struct {
	cfg         *config.Config
	resMonitor  *resources.ResourceMonitor
	feasFilter  *feasibility.Filter
	scorer      *scoring.Scorer
	registry    *paths.Registry
	coordinator *paths.ExecutionCoordinator
	cache       *cache.LRUCache
	networkMgr  *network.NetworkManager
	quotaMgr    *quota.QuotaManager
	tracker     *metrics.Tracker
	profiler    *adaptive.Profiler
	sched       *scheduler.Scheduler
}

// SetProfiler attaches an adaptive performance profiler to the engine and scorer.
func (e *Engine) SetProfiler(p *adaptive.Profiler) {
	e.profiler = p
	if e.scorer != nil {
		e.scorer.SetProfiler(p)
	}
}

// GetProfiler returns the adaptive performance profiler.
func (e *Engine) GetProfiler() *adaptive.Profiler {
	return e.profiler
}

// SetScheduler attaches a fair execution scheduler to the engine.
func (e *Engine) SetScheduler(s *scheduler.Scheduler) {
	e.sched = s
}

// GetScheduler returns the fair execution scheduler.
func (e *Engine) GetScheduler() *scheduler.Scheduler {
	return e.sched
}

// NewEngine creates and wires all components of the routing engine
func NewEngine(
	cfg *config.Config,
	resMonitor *resources.ResourceMonitor,
	feasFilter *feasibility.Filter,
	scorer *scoring.Scorer,
	registry *paths.Registry,
	coordinator *paths.ExecutionCoordinator,
	cache *cache.LRUCache,
	networkMgr *network.NetworkManager,
	quotaMgr *quota.QuotaManager,
	tracker *metrics.Tracker,
) *Engine {
	return &Engine{
		cfg:         cfg,
		resMonitor:  resMonitor,
		feasFilter:  feasFilter,
		scorer:      scorer,
		registry:    registry,
		coordinator: coordinator,
		cache:       cache,
		networkMgr:  networkMgr,
		quotaMgr:    quotaMgr,
		tracker:     tracker,
	}
}

// Route processes an incoming viva AI workload request through the entire routing pipeline
func (e *Engine) Route(ctx context.Context, req *RouteRequest) (*RouteResponse, error) {
	routeStart := time.Now()

	// 1. Request Validator
	if req.RequestID == "" {
		req.RequestID = fmt.Sprintf("REQ-%d", time.Now().UnixNano()%1000000)
	}
	if req.WorkloadType == "" {
		return nil, fmt.Errorf("workloadType is required")
	}

	// 2. Complexity & Priority resolution (Configuration-based defaults if missing)
	defaults, hasDefaults := e.cfg.WorkloadDefaultsMap[req.WorkloadType]
	if req.Complexity == "" {
		if hasDefaults {
			req.Complexity = defaults.Complexity
		} else {
			req.Complexity = config.ComplexityMedium
		}
	}
	if req.Priority == "" {
		if hasDefaults {
			req.Priority = defaults.Priority
		} else {
			req.Priority = config.PriorityMedium
		}
	}

	// 3. Resource Monitor: Sample live runtime resource state
	resState := e.resMonitor.GetCurrentState()

	// 4. Feasibility Filter: Prune invalid paths (enforcing privacy policy before scoring)
	eval := e.feasFilter.Evaluate(req.WorkloadType, req.Complexity, req.Priority, req.Payload, resState)

	// Guard: If all paths infeasible, force OFFLINE_FALLBACK to prevent system halt
	if len(eval.FeasiblePaths) == 0 {
		fallbackProfile, _ := e.registry.GetPath(config.PathOfflineFallback)
		eval.FeasiblePaths[config.PathOfflineFallback] = fallbackProfile
		slog.Warn("All standard paths infeasible, activated emergency OFFLINE_FALLBACK",
			"requestId", req.RequestID, "workload", req.WorkloadType)
	}

	// 5. Multi-Objective Scoring
	scores := e.scorer.ScorePaths(req.WorkloadType, req.Complexity, req.Priority, eval.FeasiblePaths, resState)

	// 6. Route Selector: Pick path with highest total score (deterministic tie-break)
	selectedPath := e.selectWinningPath(eval, scores)

	var baseLatencyMs float64
	var estCost float64
	if prof, ok := e.registry.GetPath(selectedPath); ok {
		baseLatencyMs = prof.BaseLatencyMs
		estCost = prof.EstimatedCost
	}

	selectedBreakdown := scores[selectedPath]
	predictedLatencyMs := baseLatencyMs
	if selectedBreakdown.PredictedLatencyMs > 0 {
		predictedLatencyMs = selectedBreakdown.PredictedLatencyMs
	}
	predictedMemoryMb := adaptive.DefaultMemoryEstimatesMb[req.WorkloadType]
	if predictedMemoryMb <= 0 {
		predictedMemoryMb = 512
	}
	if e.profiler != nil {
		if estMem, ok := e.profiler.EstimateMemoryMb(req.WorkloadType, selectedPath); ok {
			predictedMemoryMb = estMem
		} else if estMem > 0 {
			predictedMemoryMb = estMem
		}
		if selectedBreakdown.AdaptiveInfluenced {
			e.profiler.MarkInfluenced(req.WorkloadType, selectedPath, "")
		}
	}

	// 7. Reasoning Generator & Audit Metadata
	reasoning := GenerateReasoning(
		selectedPath,
		req.WorkloadType,
		req.Complexity,
		req.Priority,
		resState,
		baseLatencyMs,
		scores,
		eval.InfeasiblePaths,
		eval.CacheHit,
		eval.PrivacyRestricted,
	)
	reasonCode := ResolveReasonCode(selectedPath, req.WorkloadType, eval.PrivacyRestricted, eval.InfeasiblePaths, eval.CacheHit)
	providerOrModel := ResolveProviderOrModel(selectedPath, req.WorkloadType)
	routingLatencyMs := math.Round((float64(time.Since(routeStart).Microseconds())/1000.0)*1000) / 1000
	fallbackUsed := selectedPath == config.PathOfflineFallback ||
		(req.WorkloadType == config.WorkloadQuestionGeneration && selectedPath == config.PathLocalModel && eval.InfeasiblePaths[config.PathCloudAPI] != "")

	// 8. Execution Adapter: Coordinate actual execution when requested
	var execResult *paths.ExecutionResult
	var measuredLatency float64

	if req.Execute || eval.CacheHit {
		execReq := &paths.RouteExecutionRequest{
			RequestID:    req.RequestID,
			WorkloadType: req.WorkloadType,
			Complexity:   req.Complexity,
			Priority:     req.Priority,
			Payload:      req.Payload,
		}
		var err error
		execResult, err = e.coordinator.Execute(ctx, execReq, selectedPath)
		if err != nil {
			slog.Error("Execution failed on selected path", "path", selectedPath, "error", err)
			e.tracker.RecordFailure()
			return nil, fmt.Errorf("execution on %s failed: %w", selectedPath, err)
		}
		measuredLatency = execResult.ExecutionMs
	} else {
		if selectedPath == config.PathCloudAPI {
			e.quotaMgr.ConsumeQuota()
		}
		measuredLatency = math.Round((predictedLatencyMs+routingLatencyMs)*10) / 10
	}

	// Determine if this was an adaptation event (e.g. high pressure forced a shift away from higher capability)
	isAdaptation := false
	if _, heavyEliminated := eval.InfeasiblePaths[config.PathHigherCapabilityLocal]; heavyEliminated &&
		(selectedPath == config.PathLightweightLocal || selectedPath == config.PathOfflineFallback) {
		isAdaptation = true
	}

	// 9. Telemetry & Metrics recording
	timestamp := time.Now().UTC().Format(time.RFC3339)
	record := metrics.RoutingDecisionRecord{
		RequestID:         req.RequestID,
		WorkloadType:      req.WorkloadType,
		Complexity:        req.Complexity,
		Priority:          req.Priority,
		ResourceState:     resState,
		FeasiblePaths:     metrics.FeasibleKeys(eval.FeasiblePaths),
		InfeasiblePaths:   eval.InfeasiblePaths,
		Scores:            scores,
		SelectedPath:      selectedPath,
		Reasoning:         reasoning,
		ReasonCode:        reasonCode,
		PrivacyRestricted: eval.PrivacyRestricted,
		FallbackUsed:      fallbackUsed,
		ProviderOrModel:   providerOrModel,
		RoutingLatencyMs:   routingLatencyMs,
		LatencyMs:          measuredLatency,
		PredictedLatencyMs: math.Round(predictedLatencyMs*100) / 100,
		AdaptiveInfluenced: selectedBreakdown.AdaptiveInfluenced,
		EstimatedCost:      estCost,
		CacheHit:          eval.CacheHit || selectedPath == config.PathCache,
		IsAdaptation:      isAdaptation,
		Timestamp:         timestamp,
	}
	e.tracker.RecordDecision(record)

	// Structured Logging (excluding sensitive media payloads)
	slog.Info("Routing decision completed",
		"requestId", req.RequestID,
		"workload", req.WorkloadType,
		"selectedPath", selectedPath,
		"reasonCode", reasonCode,
		"privacyRestricted", eval.PrivacyRestricted,
		"routingLatencyMs", routingLatencyMs,
		"ramUsagePct", resState.RAMUsage,
		"cpuUsagePct", resState.CPUUsage,
		"cacheHit", eval.CacheHit,
	)

	return &RouteResponse{
		RequestID:           req.RequestID,
		SelectedPath:        selectedPath,
		Reasoning:           reasoning,
		ReasonCode:          reasonCode,
		PrivacyRestricted:   eval.PrivacyRestricted,
		FallbackUsed:        fallbackUsed,
		ProviderOrModel:     providerOrModel,
		RoutingLatencyMs:    routingLatencyMs,
		LatencyMs:           measuredLatency,
		PredictedLatencyMs:  math.Round(predictedLatencyMs*100) / 100,
		PredictedMemoryMb:   math.Round(predictedMemoryMb*100) / 100,
		AdaptiveInfluenced:  selectedBreakdown.AdaptiveInfluenced,
		AdaptiveMaturity:    selectedBreakdown.AdaptiveMaturity,
		AdaptiveSampleCount: selectedBreakdown.AdaptiveSampleCount,
		StrictOfflineMode:   e.cfg.StrictOfflineMode,
		EstimatedCost:       estCost,
		ResourceState:       resState,
		Scores:              metrics.ScoreMap(scores),
		ScoreDetails:        scores,
		FeasiblePaths:       metrics.FeasibleKeys(eval.FeasiblePaths),
		InfeasiblePaths:     eval.InfeasiblePaths,
		CacheHit:            eval.CacheHit || selectedPath == config.PathCache,
		ExecutionResult:     execResult,
		Timestamp:           timestamp,
	}, nil
}

func (e *Engine) selectWinningPath(
	eval *feasibility.EvaluationResult,
	scores map[config.ExecutionPathType]scoring.ScoreBreakdown,
) config.ExecutionPathType {
	// If cache hit, CACHE always takes precedence
	if eval.CacheHit {
		return config.PathCache
	}

	order := []config.ExecutionPathType{
		config.PathCloudAPI,
		config.PathHigherCapabilityLocal,
		config.PathLocalModel,
		config.PathLightweightLocal,
		config.PathSimulatedCloud,
		config.PathOfflineFallback,
	}

	var bestPath config.ExecutionPathType
	highestScore := -1.0

	for _, path := range order {
		breakdown, exists := scores[path]
		if !exists {
			continue
		}
		if breakdown.TotalScore > highestScore {
			highestScore = breakdown.TotalScore
			bestPath = path
		}
	}

	if bestPath == "" {
		return config.PathLightweightLocal
	}

	return bestPath
}

// GetTracker returns metrics tracker
func (e *Engine) GetTracker() *metrics.Tracker {
	return e.tracker
}

// GetResourceMonitor returns resource monitor
func (e *Engine) GetResourceMonitor() *resources.ResourceMonitor {
	return e.resMonitor
}

// GetNetworkManager returns network manager
func (e *Engine) GetNetworkManager() *network.NetworkManager {
	return e.networkMgr
}

// GetQuotaManager returns quota manager
func (e *Engine) GetQuotaManager() *quota.QuotaManager {
	return e.quotaMgr
}

// GetCache returns LRU cache
func (e *Engine) GetCache() *cache.LRUCache {
	return e.cache
}

// GetRegistry returns path registry
func (e *Engine) GetRegistry() *paths.Registry {
	return e.registry
}

// CompareWithBaseline benchmarks dynamic AI-ROUTE against FIXED_EXECUTION baseline under current conditions
func (e *Engine) CompareWithBaseline(ctx context.Context, req *RouteRequest, fixedPath config.ExecutionPathType) (*BaselineComparisonResult, error) {
	if fixedPath == "" {
		fixedPath = e.cfg.DefaultBaselinePath
	}

	// 1. Run Dynamic AI-ROUTE
	aiResp, err := e.Route(ctx, req)
	if err != nil {
		return nil, fmt.Errorf("AI-Route failed: %w", err)
	}

	// 2. Evaluate Baseline Fixed Execution Path under the same conditions
	resState := e.resMonitor.GetCurrentState()
	eval := e.feasFilter.Evaluate(req.WorkloadType, req.Complexity, req.Priority, req.Payload, resState)

	baselineSuccess := true
	baselineFailureReason := ""
	baselineLatency := 0.0
	baselineCost := 0.0

	if prof, ok := e.registry.GetPath(fixedPath); ok {
		baselineCost = prof.EstimatedCost
		baselineLatency = prof.BaseLatencyMs
	}

	// Check if fixed path is infeasible
	if reason, eliminated := eval.InfeasiblePaths[fixedPath]; eliminated {
		baselineSuccess = false
		baselineFailureReason = reason
		// Under baseline failure, system experiences timeout, OOM crash, or forced fallback
		baselineLatency = 5000.0 // Simulated timeout penalty
	}

	latencyDelta := math.Round((baselineLatency-aiResp.LatencyMs)*10) / 10
	costDelta := math.Round((baselineCost-aiResp.EstimatedCost)*1000) / 1000
	adaptation := aiResp.SelectedPath != fixedPath

	var analysis string
	if !baselineSuccess {
		analysis = fmt.Sprintf("Baseline fixed strategy FAILED (%s). AI-ROUTE dynamically avoided failure by adapting to %s.",
			baselineFailureReason, aiResp.SelectedPath)
	} else if aiResp.CacheHit {
		analysis = fmt.Sprintf("AI-ROUTE achieved near-zero latency (%.1fms vs %.1fms) through deterministic caching.",
			aiResp.LatencyMs, baselineLatency)
	} else if adaptation {
		analysis = fmt.Sprintf("AI-ROUTE adapted route to %s, optimizing for current resource envelope (RAM: %.1f%%, CPU: %.1f%%).",
			aiResp.SelectedPath, resState.RAMUsage, resState.CPUUsage)
	} else {
		analysis = "Both AI-ROUTE and Baseline selected the same optimal path under healthy resource conditions."
	}

	return &BaselineComparisonResult{
		WorkloadType:          req.WorkloadType,
		Complexity:            req.Complexity,
		Priority:              req.Priority,
		SimulatedCondition:    fmt.Sprintf("RAM: %.1f%%, CPU: %.1f%%, Net: %s", resState.RAMUsage, resState.CPUUsage, resState.NetworkStatus),
		AIRouteSelectedPath:   aiResp.SelectedPath,
		AIRouteLatencyMs:      aiResp.LatencyMs,
		AIRouteCost:           aiResp.EstimatedCost,
		AIRouteSuccess:        true,
		AIRouteReasoning:      aiResp.Reasoning,
		BaselineFixedPath:     fixedPath,
		BaselineLatencyMs:     baselineLatency,
		BaselineCost:          baselineCost,
		BaselineSuccess:       baselineSuccess,
		BaselineFailureReason: baselineFailureReason,
		LatencyDeltaMs:        latencyDelta,
		CostDelta:             costDelta,
		AdaptationObserved:    adaptation,
		Analysis:              analysis,
	}, nil
}
