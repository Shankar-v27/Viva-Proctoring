package config

import (
	"encoding/json"
	"os"
	"strconv"
	"strings"
)

// WorkloadType defines supported AI tasks in Viva Proctoring
type WorkloadType string

const (
	WorkloadIdentityVerification    WorkloadType = "IDENTITY_VERIFICATION"
	WorkloadFaceDetection           WorkloadType = "FACE_DETECTION"
	WorkloadMultipleFaceDetection   WorkloadType = "MULTIPLE_FACE_DETECTION"
	WorkloadStudentAbsenceDetection WorkloadType = "STUDENT_ABSENCE_DETECTION"
	WorkloadObjectDetection         WorkloadType = "OBJECT_DETECTION"
	WorkloadSpeechToText            WorkloadType = "SPEECH_TO_TEXT"
	WorkloadAnswerEvaluation        WorkloadType = "ANSWER_EVALUATION"
	WorkloadCommunicationAnalysis   WorkloadType = "COMMUNICATION_ANALYSIS"
	WorkloadFollowUpGeneration      WorkloadType = "FOLLOW_UP_GENERATION"
	WorkloadQuestionGeneration      WorkloadType = "QUESTION_GENERATION"
	WorkloadPDFExtraction           WorkloadType = "PDF_EXTRACTION"
)

// ComplexityLevel defines workload complexity
type ComplexityLevel string

const (
	ComplexityLow    ComplexityLevel = "LOW"
	ComplexityMedium ComplexityLevel = "MEDIUM"
	ComplexityHigh   ComplexityLevel = "HIGH"
)

// PriorityLevel defines proctoring task priority
type PriorityLevel string

const (
	PriorityLow    PriorityLevel = "LOW"
	PriorityMedium PriorityLevel = "MEDIUM"
	PriorityHigh   PriorityLevel = "HIGH"
)

// ExecutionPathType defines the route destination
type ExecutionPathType string

const (
	PathLightweightLocal      ExecutionPathType = "LIGHTWEIGHT_LOCAL"
	PathHigherCapabilityLocal ExecutionPathType = "HIGHER_CAPABILITY_LOCAL"
	PathLocalModel            ExecutionPathType = "LOCAL_MODEL"
	PathCloudAPI              ExecutionPathType = "CLOUD_API"
	PathCache                 ExecutionPathType = "CACHE"
	PathSimulatedCloud        ExecutionPathType = "SIMULATED_CLOUD"
	PathOfflineFallback       ExecutionPathType = "OFFLINE_FALLBACK"
)

// NetworkStatus defines network state
type NetworkStatus string

const (
	NetworkGood     NetworkStatus = "GOOD"
	NetworkDegraded NetworkStatus = "DEGRADED"
	NetworkPoor     NetworkStatus = "POOR"
	NetworkOffline  NetworkStatus = "OFFLINE"
)

// ResourceThresholds configures pressure levels
type ResourceThresholds struct {
	CPULowThreshold     float64 `json:"cpuLowThreshold"`     // default 60%
	CPUMediumThreshold  float64 `json:"cpuMediumThreshold"`  // default 80%
	RAMLowThreshold     float64 `json:"ramLowThreshold"`     // default 65%
	RAMMediumThreshold  float64 `json:"ramMediumThreshold"`  // default 80%
	HigherCapMinRAMMb   uint64  `json:"higherCapMinRAMMb"`   // minimum free MB for higher capability (default 2048 MB)
	LightweightMinRAMMb uint64  `json:"lightweightMinRAMMb"` // minimum free MB for lightweight (default 512 MB)
}

// ScoringWeights configures multi-objective scoring formula
type ScoringWeights struct {
	WeightResource   float64 `json:"weightResource"`   // 0.25
	WeightLatency    float64 `json:"weightLatency"`    // 0.30
	WeightCost       float64 `json:"weightCost"`       // 0.15
	WeightCapability float64 `json:"weightCapability"` // 0.20
	WeightPriority   float64 `json:"weightPriority"`   // 0.10
}

// WorkloadDefaults defines fallback complexity & priority
type WorkloadDefaults struct {
	Complexity ComplexityLevel `json:"complexity"`
	Priority   PriorityLevel   `json:"priority"`
}

// AdaptiveConfig controls the closed-loop self-calibrating router profiler
type AdaptiveConfig struct {
	Enabled             bool    `json:"enabled"`
	ProfilePath         string  `json:"profilePath"`
	EWMAAlpha           float64 `json:"ewmaAlpha"`
	MinSamplesForBlend  int     `json:"minSamplesForBlend"`
	MatureSampleCount   int     `json:"matureSampleCount"`
	RollingWindowSize   int     `json:"rollingWindowSize"`
	MaxProfiles         int     `json:"maxProfiles"`
	DedupeWindowSize    int     `json:"dedupeWindowSize"`
	MaxBlendWeight      float64 `json:"maxBlendWeight"`
	PersistIntervalSecs int     `json:"persistIntervalSecs"`
}

// SchedulerConfig controls the multi-session fair AI scheduler and admission controller
type SchedulerConfig struct {
	Enabled              bool   `json:"enabled"`
	ManagedRAMBudgetMb   uint64 `json:"managedRamBudgetMb"`   // Hard ceiling <= 8192 MB
	SafetyReserveRAMMb   uint64 `json:"safetyReserveRamMb"`   // OS + Spring/Postgres/UI reserve
	MaxGlobalConcurrency int    `json:"maxGlobalConcurrency"` // Max concurrent AI inferences
	MaxPerSession        int    `json:"maxPerSession"`        // Max concurrent per session
	MaxQueueDepth        int    `json:"maxQueueDepth"`        // Max queued requests globally
	MaxQueuePerSession   int    `json:"maxQueuePerSession"`   // Max queued requests per session
	DefaultDeadlineMs    int64  `json:"defaultDeadlineMs"`    // Default admission wait deadline
	LeaseTTLSeconds      int    `json:"leaseTtlSeconds"`      // Auto-reap abandoned leases
	AgingIntervalMs      int64  `json:"agingIntervalMs"`      // Boost priority after waiting
	DeferCPUThresholdPct float64 `json:"deferCpuThresholdPct"` // Defer BACKGROUND/LOW under high CPU
}

// Config holds all router runtime configuration
type Config struct {
	ServerPort              int                               `json:"serverPort"`
	SpringBootURL           string                            `json:"springBootUrl"`
	PythonLightweightURL    string                            `json:"pythonLightweightUrl"`
	PythonHigherCapURL      string                            `json:"pythonHigherCapUrl"`
	PythonOfflineURL        string                            `json:"pythonOfflineUrl"`
	CacheMaxEntries         int                               `json:"cacheMaxEntries"`
	CacheTTLSeconds         int                               `json:"cacheTtlSeconds"`
	SimulatedQuotaLimit     int                               `json:"simulatedQuotaLimit"`
	SimulatedCostPerRequest float64                           `json:"simulatedCostPerRequest"`
	Thresholds              ResourceThresholds                `json:"thresholds"`
	Weights                 ScoringWeights                    `json:"weights"`
	WorkloadDefaultsMap     map[WorkloadType]WorkloadDefaults `json:"workloadDefaults"`
	DefaultBaselinePath     ExecutionPathType                 `json:"defaultBaselinePath"`
	MockExecution           bool                              `json:"mockExecution"` // true allows standalone testing without Python services
	ConfigVersion           string                            `json:"configVersion"`
	CloudConfigured         bool                              `json:"cloudConfigured"`
	StrictOfflineMode       bool                              `json:"strictOfflineMode"` // true unconditionally blocks external cloud execution
	InternalServiceToken    string                            `json:"-"`                 // optional shared token for internal mutation endpoints
	PythonAIServiceURL      string                            `json:"pythonAiServiceUrl"`
	Adaptive                AdaptiveConfig                    `json:"adaptive"`
	Scheduler               SchedulerConfig                   `json:"scheduler"`
}

// DefaultConfig provides sensible defaults optimized for 8GB RAM college lab environments
func DefaultConfig() *Config {
	strictOffline := parseBoolEnv("STRICT_OFFLINE_MODE", true)
	cloudConfigured := !strictOffline && (os.Getenv("GEMINI_API_KEY") != "" ||
		os.Getenv("GROQ_API_KEY") != "" ||
		os.Getenv("CLOUD_LLM_CONFIGURED") == "true")

	return &Config{
		ServerPort:              8082,
		SpringBootURL:           getEnv("SPRING_BOOT_URL", "http://localhost:8080"),
		PythonLightweightURL:    getEnv("PYTHON_LIGHTWEIGHT_URL", "http://localhost:8001"),
		PythonHigherCapURL:      getEnv("PYTHON_HIGHER_CAP_URL", "http://localhost:8001"),
		PythonOfflineURL:        getEnv("PYTHON_OFFLINE_URL", "http://localhost:8001"),
		PythonAIServiceURL:      getEnv("PYTHON_AI_URL", "http://localhost:8001"),
		CacheMaxEntries:         1000,
		CacheTTLSeconds:         3600,
		SimulatedQuotaLimit:     50,
		SimulatedCostPerRequest: 0.05,
		MockExecution:           true,
		ConfigVersion:           "3.0-aifec-offline",
		CloudConfigured:         cloudConfigured,
		StrictOfflineMode:       strictOffline,
		InternalServiceToken:    os.Getenv("INTERNAL_SERVICE_TOKEN"),
		DefaultBaselinePath:     PathHigherCapabilityLocal,
		Thresholds: ResourceThresholds{
			CPULowThreshold:     60.0,
			CPUMediumThreshold:  80.0,
			RAMLowThreshold:     65.0,
			RAMMediumThreshold:  80.0,
			HigherCapMinRAMMb:   2048,
			LightweightMinRAMMb: 512,
		},
		Weights: ScoringWeights{
			WeightResource:   0.25,
			WeightLatency:    0.30,
			WeightCost:       0.15,
			WeightCapability: 0.20,
			WeightPriority:   0.10,
		},
		Adaptive: AdaptiveConfig{
			Enabled:             true,
			ProfilePath:         getEnv("ADAPTIVE_PROFILE_PATH", "./data/adaptive_profiles.json"),
			EWMAAlpha:           0.30,
			MinSamplesForBlend:  5,
			MatureSampleCount:   20,
			RollingWindowSize:   64,
			MaxProfiles:         128,
			DedupeWindowSize:    2048,
			MaxBlendWeight:      0.80,
			PersistIntervalSecs: 10,
		},
		Scheduler: SchedulerConfig{
			Enabled:              true,
			ManagedRAMBudgetMb:   8192,
			SafetyReserveRAMMb:   1536,
			MaxGlobalConcurrency: 4,
			MaxPerSession:        2,
			MaxQueueDepth:        64,
			MaxQueuePerSession:   8,
			DefaultDeadlineMs:    15000,
			LeaseTTLSeconds:      90,
			AgingIntervalMs:      3000,
			DeferCPUThresholdPct: 88.0,
		},
		WorkloadDefaultsMap: map[WorkloadType]WorkloadDefaults{
			WorkloadIdentityVerification:    {Complexity: ComplexityLow, Priority: PriorityHigh},
			WorkloadFaceDetection:           {Complexity: ComplexityLow, Priority: PriorityHigh},
			WorkloadMultipleFaceDetection:   {Complexity: ComplexityLow, Priority: PriorityHigh},
			WorkloadStudentAbsenceDetection: {Complexity: ComplexityLow, Priority: PriorityHigh},
			WorkloadObjectDetection:         {Complexity: ComplexityMedium, Priority: PriorityMedium},
			WorkloadSpeechToText:            {Complexity: ComplexityMedium, Priority: PriorityHigh},
			WorkloadAnswerEvaluation:        {Complexity: ComplexityHigh, Priority: PriorityHigh},
			WorkloadCommunicationAnalysis:   {Complexity: ComplexityMedium, Priority: PriorityMedium},
			WorkloadFollowUpGeneration:      {Complexity: ComplexityHigh, Priority: PriorityMedium},
			WorkloadQuestionGeneration:      {Complexity: ComplexityHigh, Priority: PriorityMedium},
			WorkloadPDFExtraction:           {Complexity: ComplexityMedium, Priority: PriorityLow},
		},
	}
}

// LoadConfig loads configuration from optional file or environment
func LoadConfig(filePath string) *Config {
	cfg := DefaultConfig()

	if filePath != "" {
		if data, err := os.ReadFile(filePath); err == nil {
			_ = json.Unmarshal(data, cfg)
		}
	}

	if portStr := firstNonEmptyEnv("PORT", "SERVER_PORT"); portStr != "" {
		if p, err := strconv.Atoi(portStr); err == nil && p > 0 {
			cfg.ServerPort = p
		}
	}
	if mockStr := os.Getenv("MOCK_EXECUTION"); mockStr != "" {
		cfg.MockExecution = parseBoolStr(mockStr, cfg.MockExecution)
	}
	if quotaStr := firstNonEmptyEnv("SIMULATED_QUOTA_LIMIT", "QUOTA_LIMIT"); quotaStr != "" {
		if q, err := strconv.Atoi(quotaStr); err == nil && q >= 0 {
			cfg.SimulatedQuotaLimit = q
		}
	}
	if strictStr := os.Getenv("STRICT_OFFLINE_MODE"); strictStr != "" {
		cfg.StrictOfflineMode = parseBoolStr(strictStr, true)
	}
	if cfg.StrictOfflineMode {
		cfg.CloudConfigured = false
	}
	if token := os.Getenv("INTERNAL_SERVICE_TOKEN"); token != "" {
		cfg.InternalServiceToken = token
	}
	if p := os.Getenv("ADAPTIVE_PROFILE_PATH"); p != "" {
		cfg.Adaptive.ProfilePath = p
	}
	if v := os.Getenv("MANAGED_RAM_BUDGET_MB"); v != "" {
		if mb, err := strconv.ParseUint(v, 10, 64); err == nil && mb > 0 {
			if mb > 8192 {
				mb = 8192 // Hard ceiling for 8 GB educational lab target
			}
			cfg.Scheduler.ManagedRAMBudgetMb = mb
		}
	}
	if cfg.Scheduler.ManagedRAMBudgetMb == 0 || cfg.Scheduler.ManagedRAMBudgetMb > 8192 {
		cfg.Scheduler.ManagedRAMBudgetMb = 8192
	}
	if v := os.Getenv("SAFETY_RESERVE_RAM_MB"); v != "" {
		if mb, err := strconv.ParseUint(v, 10, 64); err == nil && mb < cfg.Scheduler.ManagedRAMBudgetMb {
			cfg.Scheduler.SafetyReserveRAMMb = mb
		}
	}
	if v := os.Getenv("SCHEDULER_MAX_CONCURRENCY"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.Scheduler.MaxGlobalConcurrency = n
		}
	}
	if v := os.Getenv("SCHEDULER_MAX_PER_SESSION"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.Scheduler.MaxPerSession = n
		}
	}
	if v := os.Getenv("SCHEDULER_MAX_QUEUE_DEPTH"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.Scheduler.MaxQueueDepth = n
		}
	}

	return cfg
}

func getEnv(key, defaultVal string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return defaultVal
}

func firstNonEmptyEnv(keys ...string) string {
	for _, k := range keys {
		if val := os.Getenv(k); val != "" {
			return val
		}
	}
	return ""
}

func parseBoolEnv(key string, defaultVal bool) bool {
	val := os.Getenv(key)
	if val == "" {
		return defaultVal
	}
	return parseBoolStr(val, defaultVal)
}

func parseBoolStr(val string, defaultVal bool) bool {
	switch strings.ToLower(strings.TrimSpace(val)) {
	case "true", "1", "yes", "on":
		return true
	case "false", "0", "no", "off":
		return false
	default:
		return defaultVal
	}
}
