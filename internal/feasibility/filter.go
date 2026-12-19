package feasibility

import (
	"fmt"
	"strings"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/cache"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/network"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/paths"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/quota"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/resources"
)

// EvaluationResult captures the outcome of feasibility filtering
type EvaluationResult struct {
	FeasiblePaths     map[config.ExecutionPathType]paths.ExecutionPathProfile `json:"feasiblePaths"`
	InfeasiblePaths   map[config.ExecutionPathType]string                    `json:"infeasiblePaths"`
	PrivacyRestricted bool                                                   `json:"privacyRestricted"`
	CacheHit          bool                                                   `json:"cacheHit"`
	CachedResult      interface{}                                            `json:"cachedResult,omitempty"`
}

// Filter evaluates privacy policy, hardware, and operational constraints before scoring
type Filter struct {
	cfg        *config.Config
	registry   *paths.Registry
	cache      *cache.LRUCache
	networkMgr *network.NetworkManager
	quotaMgr   *quota.QuotaManager
}

// NewFilter constructs the feasibility filter
func NewFilter(
	cfg *config.Config,
	registry *paths.Registry,
	cache *cache.LRUCache,
	networkMgr *network.NetworkManager,
	quotaMgr *quota.QuotaManager,
) *Filter {
	return &Filter{
		cfg:        cfg,
		registry:   registry,
		cache:      cache,
		networkMgr: networkMgr,
		quotaMgr:   quotaMgr,
	}
}

// Evaluate applies hard privacy rules and hardware constraints against all candidate execution paths
func (f *Filter) Evaluate(
	workloadType config.WorkloadType,
	complexity config.ComplexityLevel,
	priority config.PriorityLevel,
	payload interface{},
	resState resources.ResourceState,
) *EvaluationResult {
	feasible := make(map[config.ExecutionPathType]paths.ExecutionPathProfile)
	infeasible := make(map[config.ExecutionPathType]string)

	allPaths := f.registry.GetAllPaths()
	privacyRestricted := workloadType != config.WorkloadQuestionGeneration

	requestedPath, cloudConfigured := extractQuestionGenHints(payload, f.cfg.CloudConfigured)

	// 1. Check deterministic cache first (versioned key)
	cacheKey := cache.GenerateKeyWithContext(f.cfg.ConfigVersion, string(workloadType), string(complexity), string(priority), payload)
	cachedEntry, cacheHit := f.cache.Get(cacheKey)

	for pathType, profile := range allPaths {
		// Strict Offline Mode Guard: unconditionally disable external cloud paths in hackathon/offline execution
		if f.cfg.StrictOfflineMode && (pathType == config.PathCloudAPI || pathType == config.PathSimulatedCloud) {
			infeasible[pathType] = "Strict offline mode: external cloud execution is disabled"
			continue
		}

		// Hard Privacy Policy: External cloud paths are strictly prohibited for ALL non-QUESTION_GENERATION workloads
		if (pathType == config.PathCloudAPI || pathType == config.PathSimulatedCloud) && privacyRestricted {
			infeasible[pathType] = fmt.Sprintf(
				"Privacy policy: external cloud execution prohibited for %s (student/proctoring workload must execute locally)",
				workloadType,
			)
			continue
		}

		// Is path administratively available?
		if !profile.Available {
			infeasible[pathType] = "Path administratively marked disabled"
			continue
		}

		// Check workload support
		if !supportsWorkload(profile.SupportedWorkloads, workloadType) {
			infeasible[pathType] = fmt.Sprintf("Workload %s not supported by %s", workloadType, pathType)
			continue
		}

		// CACHE check
		if pathType == config.PathCache {
			if cacheHit {
				feasible[pathType] = profile
			} else {
				infeasible[pathType] = "Cache miss (no previous evaluation for this request payload)"
			}
			continue
		}

		// CLOUD_API / SIMULATED_CLOUD checks (only reachable for QUESTION_GENERATION)
		if pathType == config.PathCloudAPI || pathType == config.PathSimulatedCloud {
			if requestedPath == "LOCAL_MODEL" {
				infeasible[pathType] = "Teacher requested LOCAL_MODEL execution"
				continue
			}
			if pathType == config.PathCloudAPI && !cloudConfigured {
				infeasible[pathType] = "No approved free-tier cloud API key configured"
				continue
			}
			if pathType == config.PathSimulatedCloud && requestedPath == "CLOUD_API" {
				infeasible[pathType] = "Use CLOUD_API adapter for management question generation"
				continue
			}
			if !f.networkMgr.IsAvailable() || resState.NetworkStatus == config.NetworkOffline {
				infeasible[pathType] = "Network connectivity is offline"
				continue
			}
			if !f.quotaMgr.HasQuota() {
				infeasible[pathType] = "Cloud API request quota exhausted"
				continue
			}
			feasible[pathType] = profile
			continue
		}

		// LOCAL_MODEL checks (dedicated local AI library path)
		if pathType == config.PathLocalModel {
			// For non-question-gen workloads, prefer dedicated CV/Speech/HigherCap adapters unless QUESTION_GENERATION
			if workloadType != config.WorkloadQuestionGeneration && workloadType != config.WorkloadFollowUpGeneration {
				infeasible[pathType] = fmt.Sprintf("Dedicated local execution adapters handle %s", workloadType)
				continue
			}
			if resState.RAMAvailableMb < profile.MinRAMMb {
				infeasible[pathType] = fmt.Sprintf("Available RAM (%d MB) is below minimum for local AI execution (%d MB)",
					resState.RAMAvailableMb, profile.MinRAMMb)
				continue
			}
			if resState.CPUUsage > profile.MaxCPUAllowedPct {
				infeasible[pathType] = fmt.Sprintf("Host CPU usage (%.1f%%) exceeds threshold (%.1f%%)",
					resState.CPUUsage, profile.MaxCPUAllowedPct)
				continue
			}
			feasible[pathType] = profile
			continue
		}

		// HIGHER_CAPABILITY_LOCAL checks
		if pathType == config.PathHigherCapabilityLocal {
			if resState.RAMPressure == resources.PressureHigh {
				infeasible[pathType] = fmt.Sprintf("Host RAM pressure is HIGH (%.1f%% used, %d MB free < %d MB required)",
					resState.RAMUsage, resState.RAMAvailableMb, profile.MinRAMMb)
				continue
			}
			if resState.RAMAvailableMb < profile.MinRAMMb {
				infeasible[pathType] = fmt.Sprintf("Available RAM (%d MB) is below threshold for higher-capability model (%d MB required)",
					resState.RAMAvailableMb, profile.MinRAMMb)
				continue
			}
			if resState.CPUUsage > profile.MaxCPUAllowedPct || resState.CPUPressure == resources.PressureHigh {
				infeasible[pathType] = fmt.Sprintf("Host CPU utilization is saturated (%.1f%% > %.1f%% allowed)",
					resState.CPUUsage, profile.MaxCPUAllowedPct)
				continue
			}
			if profile.RequiresGPU && !resState.GPUAvailable {
				infeasible[pathType] = "GPU acceleration required but not present"
				continue
			}
			feasible[pathType] = profile
			continue
		}

		// LIGHTWEIGHT_LOCAL checks
		if pathType == config.PathLightweightLocal {
			if resState.RAMAvailableMb < profile.MinRAMMb {
				infeasible[pathType] = fmt.Sprintf("Available RAM (%d MB) is below minimum requirement (%d MB)",
					resState.RAMAvailableMb, profile.MinRAMMb)
				continue
			}
			if resState.CPUUsage > profile.MaxCPUAllowedPct {
				infeasible[pathType] = fmt.Sprintf("CPU usage (%.1f%%) exceeds maximum operational limit for lightweight inference",
					resState.CPUUsage)
				continue
			}
			feasible[pathType] = profile
			continue
		}

		// OFFLINE_FALLBACK
		if pathType == config.PathOfflineFallback {
			if resState.RAMAvailableMb < profile.MinRAMMb {
				infeasible[pathType] = "Host is completely out of memory"
				continue
			}
			feasible[pathType] = profile
			continue
		}

		feasible[pathType] = profile
	}

	var cachedResult interface{}
	if cacheHit && cachedEntry != nil {
		cachedResult = cachedEntry.Result
	}

	return &EvaluationResult{
		FeasiblePaths:     feasible,
		InfeasiblePaths:   infeasible,
		PrivacyRestricted: privacyRestricted,
		CacheHit:          cacheHit,
		CachedResult:      cachedResult,
	}
}

func extractQuestionGenHints(payload interface{}, defaultCloudConfigured bool) (string, bool) {
	requestedPath := ""
	cloudConfigured := defaultCloudConfigured
	if m, ok := payload.(map[string]interface{}); ok {
		if rp, exists := m["requestedPath"]; exists && rp != nil {
			requestedPath = strings.ToUpper(strings.TrimSpace(fmt.Sprintf("%v", rp)))
		}
		if cc, exists := m["cloudConfigured"]; exists {
			if b, isBool := cc.(bool); isBool {
				cloudConfigured = b
			}
		}
	}
	return requestedPath, cloudConfigured
}

func supportsWorkload(list []config.WorkloadType, target config.WorkloadType) bool {
	for _, w := range list {
		if w == target {
			return true
		}
	}
	return false
}
