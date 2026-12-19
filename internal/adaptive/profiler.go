package adaptive

import (
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
)

// MaturityState distinguishes cold-start, insufficient, warm, and mature profiles.
type MaturityState string

const (
	MaturityColdStart    MaturityState = "COLD_START"
	MaturityInsufficient MaturityState = "INSUFFICIENT_SAMPLES"
	MaturityWarm         MaturityState = "WARM"
	MaturityMature       MaturityState = "MATURE"
)

// ExecutionFeedback represents actual execution outcome reported by the dispatcher.
// No PII, raw answers, prompts, audio, video, or images are accepted or stored.
type ExecutionFeedback struct {
	RequestID          string                   `json:"request_id"`
	WorkloadType       config.WorkloadType      `json:"workload_type"`
	SelectedPath       config.ExecutionPathType `json:"selected_path"`
	ModelIdentifier    string                   `json:"model_identifier,omitempty"`
	ExecutionLatencyMs float64                  `json:"execution_latency_ms"`
	PredictedLatencyMs float64                  `json:"predicted_latency_ms,omitempty"`
	QueueWaitMs        float64                  `json:"queue_wait_ms,omitempty"`
	ExecutionSuccess   bool                     `json:"execution_success"`
	FailureCategory    string                   `json:"failure_category,omitempty"`
	MemoryBeforeMb     uint64                   `json:"memory_before_mb,omitempty"`
	MemoryAfterMb      uint64                   `json:"memory_after_mb,omitempty"`
	MemoryDeltaMb      *float64                 `json:"memory_delta_mb,omitempty"`
	Timestamp          string                   `json:"timestamp,omitempty"`
	SessionReference   string                   `json:"session_reference,omitempty"`
	IsSimulated        bool                     `json:"is_simulated,omitempty"`
}

// FeedbackResponse is returned from POST /execution-feedback.
type FeedbackResponse struct {
	Status         string        `json:"status"`
	ProfileUpdated bool          `json:"profile_updated"`
	ProfileKey     string        `json:"profile_key"`
	SampleCount    int           `json:"sample_count"`
	Maturity       MaturityState `json:"maturity"`
	EWMALatencyMs  float64       `json:"ewma_latency_ms"`
	SuccessRate    float64       `json:"success_rate"`
	Message        string        `json:"message,omitempty"`
}

// PerformanceProfile stores learned bounded telemetry for a (workload, path, model) tuple.
type PerformanceProfile struct {
	Key                  string                   `json:"key"`
	WorkloadType         config.WorkloadType      `json:"workload_type"`
	SelectedPath         config.ExecutionPathType `json:"selected_path"`
	ModelIdentifier      string                   `json:"model_identifier"`
	SampleCount          int                      `json:"sample_count"`
	SuccessCount         int                      `json:"success_count"`
	FailureCount         int                      `json:"failure_count"`
	RecentFailureCount   int                      `json:"recent_failure_count"`
	BaseLatencyMs        float64                  `json:"base_latency_ms"`
	EWMALatencyMs        float64                  `json:"ewma_latency_ms"`
	BlendedLatencyMs     float64                  `json:"blended_latency_ms"`
	P50LatencyMs         float64                  `json:"p50_latency_ms"`
	P95LatencyMs         float64                  `json:"p95_latency_ms"`
	LastPredictedLatMs   float64                  `json:"last_predicted_latency_ms"`
	ObservedSuccessRate  float64                  `json:"observed_success_rate"`
	BaseMemoryMb         float64                  `json:"base_memory_mb"`
	EWMAMemoryDeltaMb    float64                  `json:"ewma_memory_delta_mb"`
	EstimatedMemoryMb    float64                  `json:"estimated_memory_mb"`
	MemorySampleCount    int                      `json:"memory_sample_count"`
	BlendWeight          float64                  `json:"blend_weight"`
	Maturity             MaturityState            `json:"maturity"`
	InfluencedDecisions  uint64                   `json:"influenced_decisions"`
	SimulatedSampleCount int                      `json:"simulated_sample_count"`
	LastFailureCategory  string                   `json:"last_failure_category,omitempty"`
	LastUpdated          string                   `json:"last_updated"`

	// Bounded rolling windows (never unbounded growth)
	LatencyWindow []float64 `json:"latency_window,omitempty"`
	OutcomeWindow []bool    `json:"outcome_window,omitempty"`
}

// BlendedEstimate summarizes how learned history blends with static baseline estimates.
type BlendedEstimate struct {
	Influenced         bool          `json:"influenced"`
	Maturity           MaturityState `json:"maturity"`
	SampleCount        int           `json:"sample_count"`
	BlendWeight        float64       `json:"blend_weight"`
	BaseLatencyMs      float64       `json:"base_latency_ms"`
	EWMALatencyMs      float64       `json:"ewma_latency_ms"`
	EstimatedLatencyMs float64       `json:"estimated_latency_ms"`
	SuccessRate        float64       `json:"success_rate"`
	EstimatedMemoryMb  float64       `json:"estimated_memory_mb"`
	MemorySamples      int           `json:"memory_samples"`
}

// ProfilesSnapshot is the read-only payload returned by GET /adaptive/profiles.
type ProfilesSnapshot struct {
	Enabled             bool                 `json:"enabled"`
	TotalFeedbackEvents uint64               `json:"total_feedback_events"`
	DuplicateEvents     uint64               `json:"duplicate_events"`
	RejectedEvents      uint64               `json:"rejected_events"`
	ProfileCount        int                  `json:"profile_count"`
	EWMAAlpha           float64              `json:"ewma_alpha"`
	MinSamplesForBlend  int                  `json:"min_samples_for_blend"`
	MatureSampleCount   int                  `json:"mature_sample_count"`
	PersistencePath     string               `json:"persistence_path"`
	LastPersistedAt     string               `json:"last_persisted_at,omitempty"`
	Profiles            []PerformanceProfile `json:"profiles"`
}

type persistedState struct {
	Version             int                            `json:"version"`
	SavedAt             string                         `json:"saved_at"`
	TotalFeedbackEvents uint64                         `json:"total_feedback_events"`
	DuplicateEvents     uint64                         `json:"duplicate_events"`
	RejectedEvents      uint64                         `json:"rejected_events"`
	Profiles            map[string]*PerformanceProfile `json:"profiles"`
}

// DefaultMemoryEstimatesMb provides conservative cold-start memory footprints per workload.
var DefaultMemoryEstimatesMb = map[config.WorkloadType]float64{
	config.WorkloadIdentityVerification:    384,
	config.WorkloadFaceDetection:           256,
	config.WorkloadMultipleFaceDetection:   256,
	config.WorkloadStudentAbsenceDetection: 256,
	config.WorkloadObjectDetection:         512,
	config.WorkloadSpeechToText:            768,
	config.WorkloadAnswerEvaluation:        640,
	config.WorkloadCommunicationAnalysis:   192,
	config.WorkloadFollowUpGeneration:      512,
	config.WorkloadQuestionGeneration:      640,
	config.WorkloadPDFExtraction:           384,
}

// DefaultPathLatencyEstimatesMs provides cold-start baseline latency estimates when caller doesn't pass one.
var DefaultPathLatencyEstimatesMs = map[config.ExecutionPathType]float64{
	config.PathCache:                 2,
	config.PathLightweightLocal:      85,
	config.PathHigherCapabilityLocal: 320,
	config.PathLocalModel:            280,
	config.PathOfflineFallback:       15,
	config.PathCloudAPI:              180,
	config.PathSimulatedCloud:        180,
}

// Profiler maintains EWMA-calibrated performance profiles with atomic local JSON persistence.
type Profiler struct {
	mu                  sync.RWMutex
	cfg                 config.AdaptiveConfig
	profiles            map[string]*PerformanceProfile
	seenReqIDs          map[string]struct{}
	seenOrder           []string
	totalFeedbackEvents uint64
	duplicateEvents     uint64
	rejectedEvents      uint64
	lastPersistedAt     string
	dirty               bool
	lastSaveTime        time.Time
}

// NewProfiler initializes a Profiler and loads any existing local JSON profile snapshot.
func NewProfiler(cfg config.AdaptiveConfig) *Profiler {
	if cfg.EWMAAlpha <= 0 || cfg.EWMAAlpha > 1 {
		cfg.EWMAAlpha = 0.30
	}
	if cfg.MinSamplesForBlend <= 0 {
		cfg.MinSamplesForBlend = 5
	}
	if cfg.MatureSampleCount < cfg.MinSamplesForBlend {
		cfg.MatureSampleCount = 20
	}
	if cfg.RollingWindowSize <= 0 {
		cfg.RollingWindowSize = 64
	}
	if cfg.MaxProfiles <= 0 {
		cfg.MaxProfiles = 128
	}
	if cfg.DedupeWindowSize <= 0 {
		cfg.DedupeWindowSize = 2048
	}
	if cfg.MaxBlendWeight <= 0 || cfg.MaxBlendWeight > 1 {
		cfg.MaxBlendWeight = 0.80
	}

	p := &Profiler{
		cfg:        cfg,
		profiles:   make(map[string]*PerformanceProfile),
		seenReqIDs: make(map[string]struct{}),
		seenOrder:  make([]string, 0, cfg.DedupeWindowSize),
	}

	if cfg.ProfilePath != "" {
		p.loadFromDisk()
	}
	return p
}

// BuildProfileKey returns a deterministic, PII-free key for (workload, path, model).
func BuildProfileKey(workload config.WorkloadType, path config.ExecutionPathType, modelID string) string {
	m := strings.TrimSpace(modelID)
	if m == "" {
		m = "default"
	}
	return fmt.Sprintf("%s|%s|%s", strings.ToUpper(strings.TrimSpace(string(workload))), strings.ToUpper(strings.TrimSpace(string(path))), m)
}

// ValidateFeedback validates required fields and rejects malformed/non-finite measurements.
func ValidateFeedback(fb *ExecutionFeedback) error {
	if fb == nil {
		return errors.New("feedback payload is required")
	}
	if strings.TrimSpace(fb.RequestID) == "" {
		return errors.New("request_id is required")
	}
	if len(fb.RequestID) > 128 {
		return errors.New("request_id exceeds 128 characters")
	}
	if fb.WorkloadType == "" {
		return errors.New("workload_type is required")
	}
	if fb.SelectedPath == "" {
		return errors.New("selected_path is required")
	}
	if math.IsNaN(fb.ExecutionLatencyMs) || math.IsInf(fb.ExecutionLatencyMs, 0) || fb.ExecutionLatencyMs < 0 {
		return errors.New("execution_latency_ms must be a finite non-negative number")
	}
	if fb.ExecutionLatencyMs > 600_000 { // > 10 min is invalid outlier
		return errors.New("execution_latency_ms exceeds maximum valid bound (600000 ms)")
	}
	if math.IsNaN(fb.PredictedLatencyMs) || math.IsInf(fb.PredictedLatencyMs, 0) || fb.PredictedLatencyMs < 0 {
		return errors.New("predicted_latency_ms must be a finite non-negative number")
	}
	if math.IsNaN(fb.QueueWaitMs) || math.IsInf(fb.QueueWaitMs, 0) || fb.QueueWaitMs < 0 {
		return errors.New("queue_wait_ms must be a finite non-negative number")
	}
	if fb.MemoryDeltaMb != nil {
		d := *fb.MemoryDeltaMb
		if math.IsNaN(d) || math.IsInf(d, 0) || d < -8192 || d > 8192 {
			return errors.New("memory_delta_mb must be a finite value within [-8192, 8192]")
		}
	}
	return nil
}

// RecordFeedback updates the appropriate performance profile idempotently.
func (p *Profiler) RecordFeedback(fb ExecutionFeedback) (FeedbackResponse, error) {
	if err := ValidateFeedback(&fb); err != nil {
		p.mu.Lock()
		p.rejectedEvents++
		p.mu.Unlock()
		return FeedbackResponse{Status: "REJECTED", ProfileUpdated: false, Message: err.Error()}, err
	}

	reqID := strings.TrimSpace(fb.RequestID)
	modelID := sanitizeModelID(fb.ModelIdentifier)
	key := BuildProfileKey(fb.WorkloadType, fb.SelectedPath, modelID)

	p.mu.Lock()
	// Idempotency guard against duplicate deliveries
	if _, dup := p.seenReqIDs[reqID]; dup {
		p.duplicateEvents++
		prof := p.profiles[key]
		resp := FeedbackResponse{
			Status:         "DUPLICATE_IGNORED",
			ProfileUpdated: false,
			ProfileKey:     key,
			Message:        "Duplicate request_id ignored idempotently",
		}
		if prof != nil {
			resp.SampleCount = prof.SampleCount
			resp.Maturity = prof.Maturity
			resp.EWMALatencyMs = prof.EWMALatencyMs
			resp.SuccessRate = prof.ObservedSuccessRate
		}
		p.mu.Unlock()
		return resp, nil
	}
	p.trackSeenIDLocked(reqID)

	prof, exists := p.profiles[key]
	if !exists {
		if len(p.profiles) >= p.cfg.MaxProfiles {
			p.evictOldestProfileLocked()
		}
		baseLat := DefaultPathLatencyEstimatesMs[fb.SelectedPath]
		if baseLat <= 0 {
			baseLat = 150
		}
		if fb.PredictedLatencyMs > 0 {
			baseLat = fb.PredictedLatencyMs
		}
		baseMem := DefaultMemoryEstimatesMb[fb.WorkloadType]
		if baseMem <= 0 {
			baseMem = 512
		}
		prof = &PerformanceProfile{
			Key:               key,
			WorkloadType:      fb.WorkloadType,
			SelectedPath:      fb.SelectedPath,
			ModelIdentifier:   modelID,
			BaseLatencyMs:     round2(baseLat),
			EWMALatencyMs:     round2(baseLat),
			BlendedLatencyMs:  round2(baseLat),
			BaseMemoryMb:      round2(baseMem),
			EstimatedMemoryMb: round2(baseMem),
			ObservedSuccessRate: 1.0,
			Maturity:          MaturityColdStart,
			LatencyWindow:     make([]float64, 0, p.cfg.RollingWindowSize),
			OutcomeWindow:     make([]bool, 0, p.cfg.RollingWindowSize),
		}
		p.profiles[key] = prof
	}

	prof.SampleCount++
	if fb.IsSimulated {
		prof.SimulatedSampleCount++
	}
	if fb.PredictedLatencyMs > 0 {
		prof.LastPredictedLatMs = round2(fb.PredictedLatencyMs)
	}

	// Update EWMA latency (only include successful or valid positive execution timings)
	if prof.SampleCount == 1 {
		prof.EWMALatencyMs = round2(fb.ExecutionLatencyMs)
	} else {
		alpha := p.cfg.EWMAAlpha
		if fb.ExecutionSuccess {
			prof.EWMALatencyMs = round2(alpha*fb.ExecutionLatencyMs + (1.0-alpha)*prof.EWMALatencyMs)
		} else if fb.ExecutionLatencyMs > 0 {
			// Failed runs contribute smaller weight so timeouts don't permanently distort latency alone
			failAlpha := alpha * 0.5
			prof.EWMALatencyMs = round2(failAlpha*fb.ExecutionLatencyMs + (1.0-failAlpha)*prof.EWMALatencyMs)
		}
	}

	// Maintain bounded latency rolling window for P50 / P95
	if len(prof.LatencyWindow) >= p.cfg.RollingWindowSize {
		prof.LatencyWindow = prof.LatencyWindow[1:]
	}
	prof.LatencyWindow = append(prof.LatencyWindow, round2(fb.ExecutionLatencyMs))
	prof.P50LatencyMs = percentile(prof.LatencyWindow, 0.50)
	prof.P95LatencyMs = percentile(prof.LatencyWindow, 0.95)

	// Maintain bounded outcome window for success rate & recent failures
	if fb.ExecutionSuccess {
		prof.SuccessCount++
	} else {
		prof.FailureCount++
		if fb.FailureCategory != "" {
			prof.LastFailureCategory = truncate(fb.FailureCategory, 64)
		} else {
			prof.LastFailureCategory = "EXECUTION_ERROR"
		}
	}
	if len(prof.OutcomeWindow) >= p.cfg.RollingWindowSize {
		prof.OutcomeWindow = prof.OutcomeWindow[1:]
	}
	prof.OutcomeWindow = append(prof.OutcomeWindow, fb.ExecutionSuccess)
	prof.ObservedSuccessRate = round4(computeSuccessRate(prof.OutcomeWindow))
	prof.RecentFailureCount = countRecentFailures(prof.OutcomeWindow, 10)

	// Update observed memory delta (prefer explicit positive delta, else derive from before/after)
	var memSample float64
	hasMemSample := false
	if fb.MemoryDeltaMb != nil {
		if *fb.MemoryDeltaMb > 0 {
			memSample = *fb.MemoryDeltaMb
			hasMemSample = true
		}
	} else if fb.MemoryBeforeMb > 0 && fb.MemoryAfterMb > 0 {
		// Available RAM drops when inference allocates memory (before > after)
		if fb.MemoryBeforeMb > fb.MemoryAfterMb {
			diff := float64(fb.MemoryBeforeMb - fb.MemoryAfterMb)
			if diff <= 4096 {
				memSample = diff
				hasMemSample = true
			}
		}
	}
	if hasMemSample {
		prof.MemorySampleCount++
		if prof.MemorySampleCount == 1 {
			prof.EWMAMemoryDeltaMb = round2(memSample)
		} else {
			prof.EWMAMemoryDeltaMb = round2(p.cfg.EWMAAlpha*memSample + (1.0-p.cfg.EWMAAlpha)*prof.EWMAMemoryDeltaMb)
		}
	}

	// Update maturity and conservative blending weight
	prof.Maturity = p.classifyMaturity(prof.SampleCount)
	prof.BlendWeight = round4(p.computeBlendWeight(prof.SampleCount))
	prof.BlendedLatencyMs = round2((1.0-prof.BlendWeight)*prof.BaseLatencyMs + prof.BlendWeight*prof.EWMALatencyMs)

	// Blend memory estimate conservatively (never below 50% of base default to avoid under-reservation)
	if prof.MemorySampleCount >= p.cfg.MinSamplesForBlend && prof.EWMAMemoryDeltaMb > 0 {
		rawMem := (1.0-prof.BlendWeight)*prof.BaseMemoryMb + prof.BlendWeight*prof.EWMAMemoryDeltaMb
		floor := prof.BaseMemoryMb * 0.50
		if rawMem < floor {
			rawMem = floor
		}
		if rawMem > 4096 {
			rawMem = 4096
		}
		prof.EstimatedMemoryMb = round2(rawMem)
	} else {
		prof.EstimatedMemoryMb = prof.BaseMemoryMb
	}

	nowStr := time.Now().UTC().Format(time.RFC3339)
	prof.LastUpdated = nowStr
	p.totalFeedbackEvents++
	p.dirty = true

	shouldSave := p.cfg.ProfilePath != "" &&
		(p.lastSaveTime.IsZero() || time.Since(p.lastSaveTime) >= time.Duration(p.cfg.PersistIntervalSecs)*time.Second || prof.SampleCount == p.cfg.MinSamplesForBlend || prof.SampleCount == p.cfg.MatureSampleCount)
	resp := FeedbackResponse{
		Status:         "RECORDED",
		ProfileUpdated: true,
		ProfileKey:     key,
		SampleCount:    prof.SampleCount,
		Maturity:       prof.Maturity,
		EWMALatencyMs:  prof.EWMALatencyMs,
		SuccessRate:    prof.ObservedSuccessRate,
	}
	p.mu.Unlock()

	if shouldSave {
		_ = p.SaveToDisk()
	}

	return resp, nil
}

// LookupEstimate returns the conservative blended estimate for a (workload, path, model) tuple.
// If no specific model profile exists, it aggregates matching (workload, path) profiles.
func (p *Profiler) LookupEstimate(workload config.WorkloadType, path config.ExecutionPathType, modelID string, baseLatencyMs float64) BlendedEstimate {
	baseMem := DefaultMemoryEstimatesMb[workload]
	if baseMem <= 0 {
		baseMem = 512
	}
	est := BlendedEstimate{
		Influenced:         false,
		Maturity:           MaturityColdStart,
		BaseLatencyMs:      round2(baseLatencyMs),
		EWMALatencyMs:      round2(baseLatencyMs),
		EstimatedLatencyMs: round2(baseLatencyMs),
		SuccessRate:        1.0,
		EstimatedMemoryMb:  baseMem,
	}
	if p == nil || !p.cfg.Enabled {
		return est
	}

	p.mu.RLock()
	defer p.mu.RUnlock()

	var match *PerformanceProfile
	if modelID != "" {
		if prof, ok := p.profiles[BuildProfileKey(workload, path, modelID)]; ok {
			match = prof
		}
	}
	if match == nil {
		// Pick the matching (workload, path) profile with highest sample count
		for _, prof := range p.profiles {
			if prof.WorkloadType == workload && prof.SelectedPath == path {
				if match == nil || prof.SampleCount > match.SampleCount {
					match = prof
				}
			}
		}
	}
	if match == nil {
		return est
	}

	est.SampleCount = match.SampleCount
	est.Maturity = match.Maturity
	est.EWMALatencyMs = match.EWMALatencyMs
	est.SuccessRate = match.ObservedSuccessRate
	est.BlendWeight = match.BlendWeight
	est.EstimatedMemoryMb = match.EstimatedMemoryMb
	est.MemorySamples = match.MemorySampleCount

	if match.SampleCount >= p.cfg.MinSamplesForBlend {
		est.Influenced = true
		est.EstimatedLatencyMs = round2((1.0-match.BlendWeight)*baseLatencyMs + match.BlendWeight*match.EWMALatencyMs)
	}
	return est
}

// MarkInfluenced increments decision counter when a learned profile actively influenced routing.
func (p *Profiler) MarkInfluenced(workload config.WorkloadType, path config.ExecutionPathType, modelID string) {
	if p == nil || !p.cfg.Enabled {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if modelID != "" {
		if prof, ok := p.profiles[BuildProfileKey(workload, path, modelID)]; ok {
			prof.InfluencedDecisions++
			p.dirty = true
			return
		}
	}
	var best *PerformanceProfile
	for _, prof := range p.profiles {
		if prof.WorkloadType == workload && prof.SelectedPath == path {
			if best == nil || prof.SampleCount > best.SampleCount {
				best = prof
			}
		}
	}
	if best != nil {
		best.InfluencedDecisions++
		p.dirty = true
	}
}

// EstimateMemoryMb returns the learned conservative RAM estimate (in MB) for scheduler admission control.
func (p *Profiler) EstimateMemoryMb(workload config.WorkloadType, path config.ExecutionPathType) (float64, bool) {
	baseMem := DefaultMemoryEstimatesMb[workload]
	if baseMem <= 0 {
		baseMem = 512
	}
	if p == nil || !p.cfg.Enabled {
		return baseMem, false
	}

	p.mu.RLock()
	defer p.mu.RUnlock()

	var best *PerformanceProfile
	for _, prof := range p.profiles {
		if prof.WorkloadType == workload && (path == "" || prof.SelectedPath == path) {
			if best == nil || prof.SampleCount > best.SampleCount {
				best = prof
			}
		}
	}
	if best != nil && best.MemorySampleCount >= p.cfg.MinSamplesForBlend {
		return best.EstimatedMemoryMb, true
	}
	return baseMem, false
}

// Snapshot returns all performance profiles and metadata for monitoring dashboards.
func (p *Profiler) Snapshot() ProfilesSnapshot {
	p.mu.RLock()
	defer p.mu.RUnlock()

	list := make([]PerformanceProfile, 0, len(p.profiles))
	for _, prof := range p.profiles {
		cp := *prof
		if prof.LatencyWindow != nil {
			cp.LatencyWindow = append([]float64(nil), prof.LatencyWindow...)
		}
		if prof.OutcomeWindow != nil {
			cp.OutcomeWindow = append([]bool(nil), prof.OutcomeWindow...)
		}
		list = append(list, cp)
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].SampleCount != list[j].SampleCount {
			return list[i].SampleCount > list[j].SampleCount
		}
		return list[i].Key < list[j].Key
	})

	return ProfilesSnapshot{
		Enabled:             p.cfg.Enabled,
		TotalFeedbackEvents: p.totalFeedbackEvents,
		DuplicateEvents:     p.duplicateEvents,
		RejectedEvents:      p.rejectedEvents,
		ProfileCount:        len(list),
		EWMAAlpha:           p.cfg.EWMAAlpha,
		MinSamplesForBlend:  p.cfg.MinSamplesForBlend,
		MatureSampleCount:   p.cfg.MatureSampleCount,
		PersistencePath:     p.cfg.ProfilePath,
		LastPersistedAt:     p.lastPersistedAt,
		Profiles:            list,
	}
}

// Reset clears learned profiles and dedupe state (used in tests/benchmarks).
func (p *Profiler) Reset() {
	p.mu.Lock()
	p.profiles = make(map[string]*PerformanceProfile)
	p.seenReqIDs = make(map[string]struct{})
	p.seenOrder = p.seenOrder[:0]
	p.totalFeedbackEvents = 0
	p.duplicateEvents = 0
	p.rejectedEvents = 0
	p.dirty = true
	p.mu.Unlock()
	if p.cfg.ProfilePath != "" {
		_ = p.SaveToDisk()
	}
}

// SaveToDisk writes profiles atomically via temporary file + rename.
func (p *Profiler) SaveToDisk() error {
	if p.cfg.ProfilePath == "" {
		return nil
	}

	p.mu.RLock()
	savedAt := time.Now().UTC().Format(time.RFC3339)
	payload := persistedState{
		Version:             1,
		SavedAt:             savedAt,
		TotalFeedbackEvents: p.totalFeedbackEvents,
		DuplicateEvents:     p.duplicateEvents,
		RejectedEvents:      p.rejectedEvents,
		Profiles:            make(map[string]*PerformanceProfile, len(p.profiles)),
	}
	for k, v := range p.profiles {
		cp := *v
		cp.LatencyWindow = append([]float64(nil), v.LatencyWindow...)
		cp.OutcomeWindow = append([]bool(nil), v.OutcomeWindow...)
		payload.Profiles[k] = &cp
	}
	p.mu.RUnlock()

	data, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return err
	}

	dir := filepath.Dir(p.cfg.ProfilePath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}

	tmpPath := p.cfg.ProfilePath + ".tmp"
	if err := os.WriteFile(tmpPath, data, 0o600); err != nil {
		return err
	}
	// On Windows os.Rename fails if target exists in some cases; remove old or rename cleanly.
	if err := os.Rename(tmpPath, p.cfg.ProfilePath); err != nil {
		_ = os.Remove(p.cfg.ProfilePath)
		if err2 := os.Rename(tmpPath, p.cfg.ProfilePath); err2 != nil {
			_ = os.Remove(tmpPath)
			return err2
		}
	}

	p.mu.Lock()
	p.lastPersistedAt = savedAt
	p.lastSaveTime = time.Now()
	p.dirty = false
	p.mu.Unlock()
	return nil
}

func (p *Profiler) loadFromDisk() {
	data, err := os.ReadFile(p.cfg.ProfilePath)
	if err != nil {
		return // missing file is normal cold-start
	}
	var state persistedState
	if err := json.Unmarshal(data, &state); err != nil {
		slog.Warn("Adaptive profile store corrupted; starting fresh cold-start state",
			"path", p.cfg.ProfilePath, "error", err)
		return
	}
	if state.Profiles == nil {
		return
	}

	p.mu.Lock()
	defer p.mu.Unlock()
	for k, prof := range state.Profiles {
		if prof == nil || prof.WorkloadType == "" || prof.SelectedPath == "" {
			continue
		}
		if len(prof.LatencyWindow) > p.cfg.RollingWindowSize {
			prof.LatencyWindow = prof.LatencyWindow[len(prof.LatencyWindow)-p.cfg.RollingWindowSize:]
		}
		if len(prof.OutcomeWindow) > p.cfg.RollingWindowSize {
			prof.OutcomeWindow = prof.OutcomeWindow[len(prof.OutcomeWindow)-p.cfg.RollingWindowSize:]
		}
		prof.Maturity = p.classifyMaturity(prof.SampleCount)
		prof.BlendWeight = round4(p.computeBlendWeight(prof.SampleCount))
		p.profiles[k] = prof
	}
	p.totalFeedbackEvents = state.TotalFeedbackEvents
	p.duplicateEvents = state.DuplicateEvents
	p.rejectedEvents = state.RejectedEvents
	p.lastPersistedAt = state.SavedAt
	slog.Info("Loaded adaptive routing profiles from disk",
		"path", p.cfg.ProfilePath, "profiles", len(p.profiles))
}

func (p *Profiler) classifyMaturity(sampleCount int) MaturityState {
	switch {
	case sampleCount <= 0:
		return MaturityColdStart
	case sampleCount < p.cfg.MinSamplesForBlend:
		return MaturityInsufficient
	case sampleCount < p.cfg.MatureSampleCount:
		return MaturityWarm
	default:
		return MaturityMature
	}
}

func (p *Profiler) computeBlendWeight(sampleCount int) float64 {
	if sampleCount < p.cfg.MinSamplesForBlend {
		return 0.0
	}
	if sampleCount >= p.cfg.MatureSampleCount {
		return p.cfg.MaxBlendWeight
	}
	span := float64(p.cfg.MatureSampleCount - p.cfg.MinSamplesForBlend)
	if span <= 0 {
		return p.cfg.MaxBlendWeight
	}
	progress := float64(sampleCount-p.cfg.MinSamplesForBlend) / span
	return progress * p.cfg.MaxBlendWeight
}

func (p *Profiler) trackSeenIDLocked(reqID string) {
	if len(p.seenOrder) >= p.cfg.DedupeWindowSize {
		evict := p.seenOrder[0]
		p.seenOrder = p.seenOrder[1:]
		delete(p.seenReqIDs, evict)
	}
	p.seenReqIDs[reqID] = struct{}{}
	p.seenOrder = append(p.seenOrder, reqID)
}

func (p *Profiler) evictOldestProfileLocked() {
	var oldestKey string
	var oldestTime string
	for k, v := range p.profiles {
		if oldestKey == "" || v.LastUpdated < oldestTime {
			oldestKey = k
			oldestTime = v.LastUpdated
		}
	}
	if oldestKey != "" {
		delete(p.profiles, oldestKey)
	}
}

func computeSuccessRate(outcomes []bool) float64 {
	if len(outcomes) == 0 {
		return 1.0
	}
	ok := 0
	for _, b := range outcomes {
		if b {
			ok++
		}
	}
	return float64(ok) / float64(len(outcomes))
}

func countRecentFailures(outcomes []bool, window int) int {
	start := len(outcomes) - window
	if start < 0 {
		start = 0
	}
	fails := 0
	for i := start; i < len(outcomes); i++ {
		if !outcomes[i] {
			fails++
		}
	}
	return fails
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
		return round2(cp[lo])
	}
	frac := pos - float64(lo)
	return round2(cp[lo]*(1.0-frac) + cp[hi]*frac)
}

func sanitizeModelID(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return "default"
	}
	// Restrict to safe identifier chars; never persist prompt/payload fragments
	if len(s) > 64 {
		s = s[:64]
	}
	return s
}

func truncate(s string, maxLen int) string {
	if len(s) <= maxLen {
		return s
	}
	return s[:maxLen]
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func round4(v float64) float64 {
	return math.Round(v*10000) / 10000
}
