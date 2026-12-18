package paths

import (
	"sync"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
)

// ExecutionPathProfile details the operational and hardware envelope of an execution path
type ExecutionPathProfile struct {
	Name               config.ExecutionPathType `json:"name"`
	DisplayName        string                   `json:"displayName"`
	Description        string                   `json:"description"`
	Available          bool                     `json:"available"`
	MinRAMMb           uint64                   `json:"minRAMMb"`
	MaxCPUAllowedPct   float64                  `json:"maxCPUAllowedPct"`
	RequiresGPU        bool                     `json:"requiresGPU"`
	RequiresNetwork    bool                     `json:"requiresNetwork"`
	RequiresQuota      bool                     `json:"requiresQuota"`
	BaseLatencyMs      float64                  `json:"baseLatencyMs"`
	EstimatedCost      float64                  `json:"estimatedCost"`
	CapabilityScore    float64                  `json:"capabilityScore"` // 0 to 100
	SupportedWorkloads []config.WorkloadType    `json:"supportedWorkloads"`
}

// Registry maintains all registered execution paths
type Registry struct {
	mu    sync.RWMutex
	paths map[config.ExecutionPathType]ExecutionPathProfile
}

// NewPathRegistry creates and seeds the path registry with privacy-preserving workload support
func NewPathRegistry(cfg *config.Config) *Registry {
	localWorkloads := []config.WorkloadType{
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

	allCacheableWorkloads := append([]config.WorkloadType{}, localWorkloads...)
	allCacheableWorkloads = append(allCacheableWorkloads, config.WorkloadQuestionGeneration)

	localLlmWorkloads := []config.WorkloadType{
		config.WorkloadQuestionGeneration,
		config.WorkloadFollowUpGeneration,
		config.WorkloadAnswerEvaluation,
	}

	cloudAllowedWorkloads := []config.WorkloadType{
		config.WorkloadQuestionGeneration,
	}

	profiles := map[config.ExecutionPathType]ExecutionPathProfile{
		config.PathCache: {
			Name:               config.PathCache,
			DisplayName:        "In-Process Deterministic LRU Cache",
			Description:        "Immediate response from memory for identical non-sensitive requests",
			Available:          true,
			MinRAMMb:           0,
			MaxCPUAllowedPct:   100.0,
			RequiresGPU:        false,
			RequiresNetwork:    false,
			RequiresQuota:      false,
			BaseLatencyMs:      2.0,
			EstimatedCost:      0.0,
			CapabilityScore:    100.0,
			SupportedWorkloads: allCacheableWorkloads,
		},
		config.PathLightweightLocal: {
			Name:               config.PathLightweightLocal,
			DisplayName:        "Lightweight Local Inference (Dedicated CV / Whisper / MiniLM)",
			Description:        "Low-footprint local models suitable for constrained 8GB college lab PCs",
			Available:          true,
			MinRAMMb:           cfg.Thresholds.LightweightMinRAMMb, // 512MB
			MaxCPUAllowedPct:   90.0,
			RequiresGPU:        false,
			RequiresNetwork:    false,
			RequiresQuota:      false,
			BaseLatencyMs:      85.0,
			EstimatedCost:      0.0,
			CapabilityScore:    75.0,
			SupportedWorkloads: localWorkloads,
		},
		config.PathHigherCapabilityLocal: {
			Name:               config.PathHigherCapabilityLocal,
			DisplayName:        "Higher-Capability Local Inference (Full Local CV / Speech / Ollama)",
			Description:        "Higher-fidelity local inference requiring sufficient free RAM/CPU",
			Available:          true,
			MinRAMMb:           cfg.Thresholds.HigherCapMinRAMMb, // 2048MB
			MaxCPUAllowedPct:   80.0,
			RequiresGPU:        false,
			RequiresNetwork:    false,
			RequiresQuota:      false,
			BaseLatencyMs:      320.0,
			EstimatedCost:      0.0,
			CapabilityScore:    95.0,
			SupportedWorkloads: localWorkloads,
		},
		config.PathLocalModel: {
			Name:               config.PathLocalModel,
			DisplayName:        "Local Ollama LLM (Offline Question & Follow-up Inference)",
			Description:        "Dedicated local quantized Ollama LLM inference without external data transmission",
			Available:          true,
			MinRAMMb:           cfg.Thresholds.LightweightMinRAMMb,
			MaxCPUAllowedPct:   92.0,
			RequiresGPU:        false,
			RequiresNetwork:    false,
			RequiresQuota:      false,
			BaseLatencyMs:      280.0,
			EstimatedCost:      0.0,
			CapabilityScore:    92.0,
			SupportedWorkloads: localLlmWorkloads,
		},
		config.PathCloudAPI: {
			Name:               config.PathCloudAPI,
			DisplayName:        "Approved Free-Tier Cloud LLM (Management Question Generation Only)",
			Description:        "Permitted exclusively for management QUESTION_GENERATION when configured, online, and within quota",
			Available:          true,
			MinRAMMb:           64,
			MaxCPUAllowedPct:   95.0,
			RequiresGPU:        false,
			RequiresNetwork:    true,
			RequiresQuota:      true,
			BaseLatencyMs:      180.0,
			EstimatedCost:      0.0,
			CapabilityScore:    98.0,
			SupportedWorkloads: cloudAllowedWorkloads,
		},
		config.PathSimulatedCloud: {
			Name:               config.PathSimulatedCloud,
			DisplayName:        "Cloud Benchmark Path (Restricted to Question Generation)",
			Description:        "External cloud benchmark path blocked by privacy policy for all student/proctoring workloads",
			Available:          true,
			MinRAMMb:           64,
			MaxCPUAllowedPct:   95.0,
			RequiresGPU:        false,
			RequiresNetwork:    true,
			RequiresQuota:      true,
			BaseLatencyMs:      180.0,
			EstimatedCost:      cfg.SimulatedCostPerRequest,
			CapabilityScore:    98.0,
			SupportedWorkloads: cloudAllowedWorkloads,
		},
		config.PathOfflineFallback: {
			Name:               config.PathOfflineFallback,
			DisplayName:        "Offline Fallback Heuristic Engine",
			Description:        "Emergency local rule-based fallback when local compute resources are critically constrained",
			Available:          true,
			MinRAMMb:           32,
			MaxCPUAllowedPct:   100.0,
			RequiresGPU:        false,
			RequiresNetwork:    false,
			RequiresQuota:      false,
			BaseLatencyMs:      15.0,
			EstimatedCost:      0.0,
			CapabilityScore:    50.0,
			SupportedWorkloads: allCacheableWorkloads,
		},
	}

	return &Registry{
		paths: profiles,
	}
}

// GetPath returns the profile for a given path
func (r *Registry) GetPath(name config.ExecutionPathType) (ExecutionPathProfile, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	p, exists := r.paths[name]
	return p, exists
}

// GetAllPaths returns all registered paths
func (r *Registry) GetAllPaths() map[config.ExecutionPathType]ExecutionPathProfile {
	r.mu.RLock()
	defer r.mu.RUnlock()
	res := make(map[config.ExecutionPathType]ExecutionPathProfile, len(r.paths))
	for k, v := range r.paths {
		res[k] = v
	}
	return res
}

// SetAvailability toggles whether a path is marked online/offline
func (r *Registry) SetAvailability(name config.ExecutionPathType, available bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if p, exists := r.paths[name]; exists {
		p.Available = available
		r.paths[name] = p
	}
}
