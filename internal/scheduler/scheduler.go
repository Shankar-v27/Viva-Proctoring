package scheduler

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/adaptive"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/resources"
)

// PriorityTier defines server-controlled workload priority levels (higher rank = higher priority).
type PriorityTier string

const (
	TierCritical   PriorityTier = "CRITICAL"
	TierHigh       PriorityTier = "HIGH"
	TierNormal     PriorityTier = "NORMAL"
	TierLow        PriorityTier = "LOW"
	TierBackground PriorityTier = "BACKGROUND"
)

// AdmissionDecision classifies scheduler admission outcomes.
type AdmissionDecision string

const (
	DecisionAdmitNow AdmissionDecision = "ADMIT_NOW"
	DecisionQueue    AdmissionDecision = "QUEUE"
	DecisionDefer    AdmissionDecision = "DEFER"
	DecisionReject   AdmissionDecision = "REJECT"
)

var tierOrder = []PriorityTier{TierCritical, TierHigh, TierNormal, TierLow, TierBackground}

var tierWeights = map[PriorityTier]int{
	TierCritical:   5,
	TierHigh:       4,
	TierNormal:     3,
	TierLow:        2,
	TierBackground: 1,
}

// WorkloadPriorityMap derives server-controlled priorities solely from verified workload types.
// Client-provided priority hints are never trusted for scheduling admission.
var WorkloadPriorityMap = map[config.WorkloadType]PriorityTier{
	config.WorkloadIdentityVerification:    TierCritical,
	config.WorkloadFaceDetection:           TierCritical,
	config.WorkloadMultipleFaceDetection:   TierCritical,
	config.WorkloadStudentAbsenceDetection: TierCritical,
	config.WorkloadSpeechToText:            TierHigh,
	config.WorkloadObjectDetection:         TierHigh,
	config.WorkloadAnswerEvaluation:        TierNormal,
	config.WorkloadCommunicationAnalysis:   TierNormal,
	config.WorkloadFollowUpGeneration:      TierLow,
	config.WorkloadQuestionGeneration:      TierLow,
	config.WorkloadPDFExtraction:           TierBackground,
}

// ClassifyPriority derives the authoritative PriorityTier for a workload.
func ClassifyPriority(w config.WorkloadType) PriorityTier {
	if tier, ok := WorkloadPriorityMap[w]; ok {
		return tier
	}
	return TierNormal
}

// AcquireRequest is the payload for POST /admission/acquire.
type AcquireRequest struct {
	RequestID         string                   `json:"request_id"`
	SessionReference  string                   `json:"session_reference"`
	WorkloadType      config.WorkloadType      `json:"workload_type"`
	SelectedPath      config.ExecutionPathType `json:"selected_path,omitempty"`
	EstimatedMemoryMb float64                  `json:"estimated_memory_mb,omitempty"`
	DeadlineMs        int64                    `json:"deadline_ms,omitempty"`
}

// AcquireResponse is returned from POST /admission/acquire.
type AcquireResponse struct {
	Status            string            `json:"status"` // ADMITTED, DEFERRED, REJECTED, EXPIRED
	Decision          AdmissionDecision `json:"decision"`
	LeaseID           string            `json:"lease_id,omitempty"`
	RequestID         string            `json:"request_id"`
	SessionReference  string            `json:"session_reference"`
	AssignedPriority  PriorityTier      `json:"assigned_priority"`
	EffectivePriority PriorityTier      `json:"effective_priority"`
	QueueWaitMs       float64           `json:"queue_wait_ms"`
	ReservedMemoryMb  uint64            `json:"reserved_memory_mb"`
	UsedLearnedMemory bool              `json:"used_learned_memory"`
	Reason            string            `json:"reason"`
}

// ReleaseRequest is the payload for POST /admission/release.
type ReleaseRequest struct {
	LeaseID          string `json:"lease_id"`
	RequestID        string `json:"request_id"`
	ExecutionSuccess bool   `json:"execution_success"`
}

// ReleaseResponse is returned from POST /admission/release.
type ReleaseResponse struct {
	Status          string `json:"status"` // RELEASED, ALREADY_RELEASED, NOT_FOUND
	LeaseID         string `json:"lease_id"`
	ActiveCount     int    `json:"active_count"`
	ReservedRAMMb   uint64 `json:"reserved_ram_mb"`
	AlreadyReleased bool   `json:"already_released"`
}

// SessionMetrics summarizes per-session fairness statistics.
type SessionMetrics struct {
	SessionReference string `json:"session_reference"`
	Active           int    `json:"active"`
	Queued           int    `json:"queued"`
	Admitted         uint64 `json:"admitted"`
	Completed        uint64 `json:"completed"`
	Rejected         uint64 `json:"rejected"`
	Deferred         uint64 `json:"deferred"`
}

// StatusSnapshot is returned by GET /admission/status.
type StatusSnapshot struct {
	Enabled                bool                   `json:"enabled"`
	ActiveExecutions       int                    `json:"active_executions"`
	MaxGlobalConcurrency   int                    `json:"max_global_concurrency"`
	MaxPerSession          int                    `json:"max_per_session"`
	QueueDepth             int                    `json:"queue_depth"`
	MaxQueueDepth          int                    `json:"max_queue_depth"`
	ManagedRAMBudgetMb     uint64                 `json:"managed_ram_budget_mb"`
	SafetyReserveRAMMb     uint64                 `json:"safety_reserve_ram_mb"`
	UsableManagedRAMMb     uint64                 `json:"usable_managed_ram_mb"`
	RealAvailableRAMMb     uint64                 `json:"real_available_ram_mb"`
	ReservedRAMMb          uint64                 `json:"reserved_ram_mb"`
	RemainingAllocatableMb uint64                 `json:"remaining_allocatable_mb"`
	CPUUsagePct            float64                `json:"cpu_usage_pct"`
	GPUAvailable           bool                   `json:"gpu_available"`
	IsSimulatedHardware    bool                   `json:"is_simulated_hardware"`
	QueuedByPriority       map[PriorityTier]int   `json:"queued_by_priority"`
	ActiveByPriority       map[PriorityTier]int   `json:"active_by_priority"`
	Sessions               []SessionMetrics       `json:"sessions"`
	TotalAdmitted          uint64                 `json:"total_admitted"`
	TotalImmediateAdmits   uint64                 `json:"total_immediate_admits"`
	TotalQueuedAdmits      uint64                 `json:"total_queued_admits"`
	TotalDeferred          uint64                 `json:"total_deferred"`
	TotalRejected          uint64                 `json:"total_rejected"`
	TotalExpired           uint64                 `json:"total_expired"`
	TotalReleased          uint64                 `json:"total_released"`
	TotalReapedLeases      uint64                 `json:"total_reaped_leases"`
	AvgQueueWaitMs         float64                `json:"avg_queue_wait_ms"`
	P50QueueWaitMs         float64                `json:"p50_queue_wait_ms"`
	P95QueueWaitMs         float64                `json:"p95_queue_wait_ms"`
	FairnessRatio          float64                `json:"fairness_ratio"` // Jain's fairness index across active sessions
	PriorityAgingEvents    uint64                 `json:"priority_aging_events"`
	Timestamp              string                 `json:"timestamp"`
}

type activeLease struct {
	LeaseID          string
	RequestID        string
	SessionRef       string
	WorkloadType     config.WorkloadType
	AssignedPriority PriorityTier
	MemoryMb         uint64
	AcquiredAt       time.Time
	ExpiresAt        time.Time
}

type queuedItem struct {
	req              AcquireRequest
	sessionRef       string
	assignedPriority PriorityTier
	effectiveTier    PriorityTier
	memoryMb         uint64
	usedLearnedMem   bool
	enqueuedAt       time.Time
	deadline         time.Time
	decisionCh       chan AcquireResponse
	cancelled        bool
}

type sessionQueue struct {
	items []*queuedItem
}

type priorityBucket struct {
	sessions     map[string]*sessionQueue
	sessionOrder []string
	rrCursor     int
}

func newPriorityBucket() *priorityBucket {
	return &priorityBucket{
		sessions:     make(map[string]*sessionQueue),
		sessionOrder: make([]string, 0),
	}
}

func (b *priorityBucket) totalLen() int {
	n := 0
	for _, sq := range b.sessions {
		n += len(sq.items)
	}
	return n
}

func (b *priorityBucket) enqueue(it *queuedItem) {
	sq, ok := b.sessions[it.sessionRef]
	if !ok {
		sq = &sessionQueue{items: make([]*queuedItem, 0, 4)}
		b.sessions[it.sessionRef] = sq
		b.sessionOrder = append(b.sessionOrder, it.sessionRef)
	}
	sq.items = append(sq.items, it)
}

func (b *priorityBucket) removeItem(target *queuedItem) bool {
	sq, ok := b.sessions[target.sessionRef]
	if !ok {
		return false
	}
	for i, it := range sq.items {
		if it == target {
			sq.items = append(sq.items[:i], sq.items[i+1:]...)
			if len(sq.items) == 0 {
				b.deleteSessionLocked(target.sessionRef)
			}
			return true
		}
	}
	return false
}

func (b *priorityBucket) deleteSessionLocked(sessionRef string) {
	delete(b.sessions, sessionRef)
	for i, s := range b.sessionOrder {
		if s == sessionRef {
			b.sessionOrder = append(b.sessionOrder[:i], b.sessionOrder[i+1:]...)
			if b.rrCursor >= len(b.sessionOrder) {
				b.rrCursor = 0
			}
			break
		}
	}
}

// Scheduler enforces multi-session fairness, weighted priority queues, aging, and strict 8 GB RAM reservations.
type Scheduler struct {
	mu               sync.Mutex
	cfg              config.SchedulerConfig
	resMonitor       *resources.ResourceMonitor
	profiler         *adaptive.Profiler
	activeLeases     map[string]*activeLease
	releasedLeaseIDs map[string]struct{}
	releasedOrder    []string
	reservedRAMMb    uint64
	activePerSession map[string]int
	queuedPerSession map[string]int
	sessionStats     map[string]*SessionMetrics
	buckets          map[PriorityTier]*priorityBucket
	wrrIndex         int
	wrrSchedule      []PriorityTier

	totalAdmitted        uint64
	totalImmediateAdmits uint64
	totalQueuedAdmits    uint64
	totalDeferred        uint64
	totalRejected        uint64
	totalExpired         uint64
	totalReleased        uint64
	totalReapedLeases    uint64
	priorityAgingEvents  uint64
	queueWaitWindow      []float64
	totalQueueWaitSum    float64
	totalQueueWaitCount  uint64

	stopCh   chan struct{}
	stopOnce sync.Once
	reaperOn bool
}

// NewScheduler constructs a fair scheduler with predictive admission control.
func NewScheduler(cfg config.SchedulerConfig, resMonitor *resources.ResourceMonitor, profiler *adaptive.Profiler) *Scheduler {
	if cfg.ManagedRAMBudgetMb == 0 || cfg.ManagedRAMBudgetMb > 8192 {
		cfg.ManagedRAMBudgetMb = 8192
	}
	if cfg.SafetyReserveRAMMb >= cfg.ManagedRAMBudgetMb {
		cfg.SafetyReserveRAMMb = cfg.ManagedRAMBudgetMb / 4
	}
	if cfg.MaxGlobalConcurrency <= 0 {
		cfg.MaxGlobalConcurrency = 4
	}
	if cfg.MaxPerSession <= 0 {
		cfg.MaxPerSession = 2
	}
	if cfg.MaxQueueDepth <= 0 {
		cfg.MaxQueueDepth = 64
	}
	if cfg.MaxQueuePerSession <= 0 {
		cfg.MaxQueuePerSession = 8
	}
	if cfg.DefaultDeadlineMs <= 0 {
		cfg.DefaultDeadlineMs = 15000
	}
	if cfg.LeaseTTLSeconds <= 0 {
		cfg.LeaseTTLSeconds = 90
	}
	if cfg.AgingIntervalMs <= 0 {
		cfg.AgingIntervalMs = 3000
	}
	if cfg.DeferCPUThresholdPct <= 0 {
		cfg.DeferCPUThresholdPct = 88.0
	}

	// Build weighted round-robin cycle across priority tiers
	schedule := make([]PriorityTier, 0, 15)
	for _, tier := range tierOrder {
		for i := 0; i < tierWeights[tier]; i++ {
			schedule = append(schedule, tier)
		}
	}

	buckets := make(map[PriorityTier]*priorityBucket, len(tierOrder))
	for _, tier := range tierOrder {
		buckets[tier] = newPriorityBucket()
	}

	return &Scheduler{
		cfg:              cfg,
		resMonitor:       resMonitor,
		profiler:         profiler,
		activeLeases:     make(map[string]*activeLease),
		releasedLeaseIDs: make(map[string]struct{}),
		releasedOrder:    make([]string, 0, 2048),
		activePerSession: make(map[string]int),
		queuedPerSession: make(map[string]int),
		sessionStats:     make(map[string]*SessionMetrics),
		buckets:          buckets,
		wrrSchedule:      schedule,
		queueWaitWindow:  make([]float64, 0, 256),
		stopCh:           make(chan struct{}),
	}
}

// Start launches the periodic lease-expiry reaper and aging pump.
func (s *Scheduler) Start() {
	s.mu.Lock()
	if s.reaperOn {
		s.mu.Unlock()
		return
	}
	s.reaperOn = true
	s.mu.Unlock()

	go func() {
		ticker := time.NewTicker(500 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ticker.C:
				s.reapAndDispatch()
			case <-s.stopCh:
				return
			}
		}
	}()
}

// Stop halts background scheduler maintenance safely (idempotent).
func (s *Scheduler) Stop() {
	s.stopOnce.Do(func() {
		close(s.stopCh)
	})
}

// Acquire requests an atomic execution lease; queues fairly if capacity is temporarily saturated.
func (s *Scheduler) Acquire(ctx context.Context, req AcquireRequest) AcquireResponse {
	if strings.TrimSpace(req.RequestID) == "" {
		req.RequestID = "REQ-" + shortID()
	}
	if req.WorkloadType == "" {
		return AcquireResponse{
			Status:    "REJECTED",
			Decision:  DecisionReject,
			RequestID: req.RequestID,
			Reason:    "workload_type is required",
		}
	}

	sessionRef := sanitizeSessionRef(req.SessionReference)
	req.SessionReference = sessionRef
	assigned := ClassifyPriority(req.WorkloadType)
	memMb, usedLearned := s.resolveMemoryRequirement(req.WorkloadType, req.SelectedPath, req.EstimatedMemoryMb)

	deadlineMs := req.DeadlineMs
	if deadlineMs <= 0 {
		deadlineMs = s.cfg.DefaultDeadlineMs
	}
	now := time.Now()
	deadline := now.Add(time.Duration(deadlineMs) * time.Millisecond)

	resState := s.currentResourceState()
	usablePool := s.cfg.ManagedRAMBudgetMb - s.cfg.SafetyReserveRAMMb

	// Check impossible memory request against the entire usable managed budget
	if memMb > usablePool {
		s.mu.Lock()
		s.totalRejected++
		s.getSessionStatsLocked(sessionRef).Rejected++
		s.mu.Unlock()
		return AcquireResponse{
			Status:            "REJECTED",
			Decision:          DecisionReject,
			RequestID:         req.RequestID,
			SessionReference:  sessionRef,
			AssignedPriority:  assigned,
			EffectivePriority: assigned,
			UsedLearnedMemory: usedLearned,
			Reason:            fmt.Sprintf("Estimated memory (%d MB) exceeds usable managed RAM budget (%d MB)", memMb, usablePool),
		}
	}

	s.mu.Lock()
	if !s.cfg.Enabled {
		lease := s.grantLeaseLocked(req, sessionRef, assigned, memMb, now)
		s.totalImmediateAdmits++
		s.mu.Unlock()
		return AcquireResponse{
			Status:            "ADMITTED",
			Decision:          DecisionAdmitNow,
			LeaseID:           lease.LeaseID,
			RequestID:         req.RequestID,
			SessionReference:  sessionRef,
			AssignedPriority:  assigned,
			EffectivePriority: assigned,
			ReservedMemoryMb:  memMb,
			UsedLearnedMemory: usedLearned,
			Reason:            "Scheduler disabled; admitted immediately",
		}
	}

	// Fast path: admit immediately if no higher work queued and all limits + RAM allow
	if s.canAdmitNowLocked(sessionRef, memMb, resState) && !s.hasHigherOrEqualQueuedLocked(assigned) {
		lease := s.grantLeaseLocked(req, sessionRef, assigned, memMb, now)
		s.totalImmediateAdmits++
		s.recordQueueWaitLocked(0)
		s.mu.Unlock()
		return AcquireResponse{
			Status:            "ADMITTED",
			Decision:          DecisionAdmitNow,
			LeaseID:           lease.LeaseID,
			RequestID:         req.RequestID,
			SessionReference:  sessionRef,
			AssignedPriority:  assigned,
			EffectivePriority: assigned,
			QueueWaitMs:       0,
			ReservedMemoryMb:  memMb,
			UsedLearnedMemory: usedLearned,
			Reason: fmt.Sprintf("Capacity available (reserved %d/%d MB, active %d/%d)",
				s.reservedRAMMb, usablePool, len(s.activeLeases), s.cfg.MaxGlobalConcurrency),
		}
	}

	// Defer BACKGROUND / LOW workloads during active high-priority CPU saturation
	if (assigned == TierBackground || assigned == TierLow) &&
		resState.CPUUsage >= s.cfg.DeferCPUThresholdPct &&
		s.hasHighPriorityActiveLocked() {
		s.totalDeferred++
		s.getSessionStatsLocked(sessionRef).Deferred++
		s.mu.Unlock()
		return AcquireResponse{
			Status:            "DEFERRED",
			Decision:          DecisionDefer,
			RequestID:         req.RequestID,
			SessionReference:  sessionRef,
			AssignedPriority:  assigned,
			EffectivePriority: assigned,
			UsedLearnedMemory: usedLearned,
			Reason: fmt.Sprintf("Deferred %s workload (%s) during high CPU load (%.1f%%) with active high-priority examination tasks",
				assigned, req.WorkloadType, resState.CPUUsage),
		}
	}

	// Reject immediately if real host free RAM cannot even hold this request alone
	if resState.RAMAvailableMb < memMb && len(s.activeLeases) == 0 {
		s.totalRejected++
		s.getSessionStatsLocked(sessionRef).Rejected++
		s.mu.Unlock()
		return AcquireResponse{
			Status:            "REJECTED",
			Decision:          DecisionReject,
			RequestID:         req.RequestID,
			SessionReference:  sessionRef,
			AssignedPriority:  assigned,
			EffectivePriority: assigned,
			UsedLearnedMemory: usedLearned,
			Reason: fmt.Sprintf("Insufficient host RAM (%d MB free < %d MB required)",
				resState.RAMAvailableMb, memMb),
		}
	}

	// Queue depth bounds check
	totalQueued := s.totalQueueDepthLocked()
	if totalQueued >= s.cfg.MaxQueueDepth {
		s.totalRejected++
		s.getSessionStatsLocked(sessionRef).Rejected++
		s.mu.Unlock()
		return AcquireResponse{
			Status:            "REJECTED",
			Decision:          DecisionReject,
			RequestID:         req.RequestID,
			SessionReference:  sessionRef,
			AssignedPriority:  assigned,
			EffectivePriority: assigned,
			UsedLearnedMemory: usedLearned,
			Reason:            fmt.Sprintf("Global scheduler queue full (%d/%d)", totalQueued, s.cfg.MaxQueueDepth),
		}
	}
	if s.queuedPerSession[sessionRef] >= s.cfg.MaxQueuePerSession {
		s.totalRejected++
		s.getSessionStatsLocked(sessionRef).Rejected++
		s.mu.Unlock()
		return AcquireResponse{
			Status:            "REJECTED",
			Decision:          DecisionReject,
			RequestID:         req.RequestID,
			SessionReference:  sessionRef,
			AssignedPriority:  assigned,
			EffectivePriority: assigned,
			UsedLearnedMemory: usedLearned,
			Reason:            fmt.Sprintf("Per-session queue limit reached (%d/%d) to preserve lab fairness", s.queuedPerSession[sessionRef], s.cfg.MaxQueuePerSession),
		}
	}

	item := &queuedItem{
		req:              req,
		sessionRef:       sessionRef,
		assignedPriority: assigned,
		effectiveTier:    assigned,
		memoryMb:         memMb,
		usedLearnedMem:   usedLearned,
		enqueuedAt:       now,
		deadline:         deadline,
		decisionCh:       make(chan AcquireResponse, 1),
	}
	s.buckets[assigned].enqueue(item)
	s.queuedPerSession[sessionRef]++
	s.getSessionStatsLocked(sessionRef).Queued = s.queuedPerSession[sessionRef]
	s.mu.Unlock()

	timer := time.NewTimer(time.Until(deadline))
	defer timer.Stop()

	select {
	case resp := <-item.decisionCh:
		return resp
	case <-timer.C:
		s.cancelQueuedItem(item)
		return AcquireResponse{
			Status:            "EXPIRED",
			Decision:          DecisionReject,
			RequestID:         req.RequestID,
			SessionReference:  sessionRef,
			AssignedPriority:  assigned,
			EffectivePriority: item.effectiveTier,
			QueueWaitMs:       round2(float64(time.Since(now).Microseconds()) / 1000.0),
			UsedLearnedMemory: usedLearned,
			Reason:            fmt.Sprintf("Queue deadline expired after %d ms", deadlineMs),
		}
	case <-ctx.Done():
		s.cancelQueuedItem(item)
		return AcquireResponse{
			Status:            "EXPIRED",
			Decision:          DecisionReject,
			RequestID:         req.RequestID,
			SessionReference:  sessionRef,
			AssignedPriority:  assigned,
			EffectivePriority: item.effectiveTier,
			QueueWaitMs:       round2(float64(time.Since(now).Microseconds()) / 1000.0),
			UsedLearnedMemory: usedLearned,
			Reason:            "Request cancelled while waiting in scheduler queue",
		}
	}
}

// Release releases an active execution lease idempotently and wakes eligible queued requests.
func (s *Scheduler) Release(req ReleaseRequest) (ReleaseResponse, error) {
	leaseID := strings.TrimSpace(req.LeaseID)
	if leaseID == "" {
		return ReleaseResponse{Status: "NOT_FOUND"}, errors.New("lease_id is required")
	}

	s.mu.Lock()
	lease, active := s.activeLeases[leaseID]
	if !active {
		_, already := s.releasedLeaseIDs[leaseID]
		activeCount := len(s.activeLeases)
		reserved := s.reservedRAMMb
		s.mu.Unlock()
		if already {
			return ReleaseResponse{
				Status:          "ALREADY_RELEASED",
				LeaseID:         leaseID,
				ActiveCount:     activeCount,
				ReservedRAMMb:   reserved,
				AlreadyReleased: true,
			}, nil
		}
		return ReleaseResponse{
			Status:        "NOT_FOUND",
			LeaseID:       leaseID,
			ActiveCount:   activeCount,
			ReservedRAMMb: reserved,
		}, nil
	}

	s.releaseLeaseLocked(lease)
	s.totalReleased++
	s.dispatchLocked()

	resp := ReleaseResponse{
		Status:        "RELEASED",
		LeaseID:       leaseID,
		ActiveCount:   len(s.activeLeases),
		ReservedRAMMb: s.reservedRAMMb,
	}
	s.mu.Unlock()
	return resp, nil
}

// Status returns a snapshot of concurrency, queue, RAM reservation, and fairness metrics.
func (s *Scheduler) Status() StatusSnapshot {
	resState := s.currentResourceState()
	usablePool := s.cfg.ManagedRAMBudgetMb - s.cfg.SafetyReserveRAMMb

	s.mu.Lock()
	defer s.mu.Unlock()

	queuedByPrio := make(map[PriorityTier]int, len(tierOrder))
	for _, t := range tierOrder {
		queuedByPrio[t] = s.buckets[t].totalLen()
	}
	activeByPrio := make(map[PriorityTier]int, len(tierOrder))
	for _, l := range s.activeLeases {
		activeByPrio[l.AssignedPriority]++
	}

	allocatableCap := usablePool
	if resState.RAMAvailableMb < allocatableCap {
		allocatableCap = resState.RAMAvailableMb
	}
	var remaining uint64
	if allocatableCap > s.reservedRAMMb {
		remaining = allocatableCap - s.reservedRAMMb
	}

	sessions := make([]SessionMetrics, 0, len(s.sessionStats))
	admittedCounts := make([]float64, 0, len(s.sessionStats))
	for _, sm := range s.sessionStats {
		cp := *sm
		cp.Active = s.activePerSession[sm.SessionReference]
		cp.Queued = s.queuedPerSession[sm.SessionReference]
		sessions = append(sessions, cp)
		if cp.Admitted > 0 {
			admittedCounts = append(admittedCounts, float64(cp.Admitted))
		}
	}
	sort.Slice(sessions, func(i, j int) bool {
		if sessions[i].Active != sessions[j].Active {
			return sessions[i].Active > sessions[j].Active
		}
		if sessions[i].Queued != sessions[j].Queued {
			return sessions[i].Queued > sessions[j].Queued
		}
		return sessions[i].SessionReference < sessions[j].SessionReference
	})
	if len(sessions) > 64 {
		sessions = sessions[:64]
	}

	avgWait := 0.0
	if s.totalQueueWaitCount > 0 {
		avgWait = round2(s.totalQueueWaitSum / float64(s.totalQueueWaitCount))
	}

	return StatusSnapshot{
		Enabled:                s.cfg.Enabled,
		ActiveExecutions:       len(s.activeLeases),
		MaxGlobalConcurrency:   s.cfg.MaxGlobalConcurrency,
		MaxPerSession:          s.cfg.MaxPerSession,
		QueueDepth:             s.totalQueueDepthLocked(),
		MaxQueueDepth:          s.cfg.MaxQueueDepth,
		ManagedRAMBudgetMb:     s.cfg.ManagedRAMBudgetMb,
		SafetyReserveRAMMb:     s.cfg.SafetyReserveRAMMb,
		UsableManagedRAMMb:     usablePool,
		RealAvailableRAMMb:     resState.RAMAvailableMb,
		ReservedRAMMb:          s.reservedRAMMb,
		RemainingAllocatableMb: remaining,
		CPUUsagePct:            round2(resState.CPUUsage),
		GPUAvailable:           resState.GPUAvailable,
		IsSimulatedHardware:    resState.IsSimulated,
		QueuedByPriority:       queuedByPrio,
		ActiveByPriority:       activeByPrio,
		Sessions:               sessions,
		TotalAdmitted:          s.totalAdmitted,
		TotalImmediateAdmits:   s.totalImmediateAdmits,
		TotalQueuedAdmits:      s.totalQueuedAdmits,
		TotalDeferred:          s.totalDeferred,
		TotalRejected:          s.totalRejected,
		TotalExpired:           s.totalExpired,
		TotalReleased:          s.totalReleased,
		TotalReapedLeases:      s.totalReapedLeases,
		AvgQueueWaitMs:         avgWait,
		P50QueueWaitMs:         percentile(s.queueWaitWindow, 0.50),
		P95QueueWaitMs:         percentile(s.queueWaitWindow, 0.95),
		FairnessRatio:          jainsFairnessIndex(admittedCounts),
		PriorityAgingEvents:    s.priorityAgingEvents,
		Timestamp:              time.Now().UTC().Format(time.RFC3339),
	}
}

func (s *Scheduler) reapAndDispatch() {
	now := time.Now()
	s.mu.Lock()
	defer s.mu.Unlock()

	// 1. Reap abandoned active leases past TTL
	for id, lease := range s.activeLeases {
		if now.After(lease.ExpiresAt) {
			delete(s.activeLeases, id)
			if s.reservedRAMMb >= lease.MemoryMb {
				s.reservedRAMMb -= lease.MemoryMb
			} else {
				s.reservedRAMMb = 0
			}
			if s.activePerSession[lease.SessionRef] > 0 {
				s.activePerSession[lease.SessionRef]--
			}
			s.trackReleasedLocked(id)
			s.totalReapedLeases++
		}
	}

	// 2. Apply priority aging & drop expired queued items
	s.ageAndPruneLocked(now)

	// 3. Dispatch eligible queued items fairly
	s.dispatchLocked()
}

func tierIndexOf(tier PriorityTier) int {
	for i, t := range tierOrder {
		if t == tier {
			return i
		}
	}
	return 2 // NORMAL
}

func (s *Scheduler) ageAndPruneLocked(now time.Time) {
	agingDur := time.Duration(s.cfg.AgingIntervalMs) * time.Millisecond
	if agingDur <= 0 {
		return
	}

	for tierIdx := len(tierOrder) - 1; tierIdx >= 0; tierIdx-- {
		tier := tierOrder[tierIdx]
		bucket := s.buckets[tier]
		var toPromote []*queuedItem
		var toExpire []*queuedItem

		for _, sq := range bucket.sessions {
			for _, it := range sq.items {
				if it.cancelled {
					continue
				}
				if now.After(it.deadline) {
					toExpire = append(toExpire, it)
					continue
				}
				if tierIdx > 0 {
					waited := now.Sub(it.enqueuedAt)
					promotions := int(waited / agingDur)
					baseIdx := tierIndexOf(it.assignedPriority)
					targetIdx := baseIdx - promotions
					if targetIdx < 0 {
						targetIdx = 0
					}
					if targetIdx < tierIdx && tierOrder[targetIdx] != it.effectiveTier {
						// Move item up to aged bucket based on original assigned priority
						it.effectiveTier = tierOrder[targetIdx]
						toPromote = append(toPromote, it)
					}
				}
			}
		}

		for _, it := range toExpire {
			if bucket.removeItem(it) {
				s.decrementQueuedSessionLocked(it.sessionRef)
				s.totalExpired++
				it.cancelled = true
				select {
				case it.decisionCh <- AcquireResponse{
					Status:            "EXPIRED",
					Decision:          DecisionReject,
					RequestID:         it.req.RequestID,
					SessionReference:  it.sessionRef,
					AssignedPriority:  it.assignedPriority,
					EffectivePriority: it.effectiveTier,
					QueueWaitMs:       round2(float64(now.Sub(it.enqueuedAt).Microseconds()) / 1000.0),
					UsedLearnedMemory: it.usedLearnedMem,
					Reason:            "Deadline expired in scheduler queue",
				}:
				default:
				}
			}
		}

		for _, it := range toPromote {
			if bucket.removeItem(it) {
				s.buckets[it.effectiveTier].enqueue(it)
				s.priorityAgingEvents++
			}
		}
	}
}

func (s *Scheduler) dispatchLocked() {
	resState := s.currentResourceState()
	now := time.Now()
	s.ageAndPruneLocked(now)

	// Guard loop prevents spinning when remaining items are blocked by per-session or RAM caps
	maxAttempts := s.totalQueueDepthLocked() + len(s.wrrSchedule)
	for attempts := 0; attempts < maxAttempts; attempts++ {
		if len(s.activeLeases) >= s.cfg.MaxGlobalConcurrency {
			return
		}
		if s.totalQueueDepthLocked() == 0 {
			return
		}

		// Weighted fair scheduling across priority tiers
		dispatched := false
		for step := 0; step < len(s.wrrSchedule); step++ {
			tier := s.wrrSchedule[s.wrrIndex]
			s.wrrIndex = (s.wrrIndex + 1) % len(s.wrrSchedule)

			bucket := s.buckets[tier]
			if bucket.totalLen() == 0 {
				continue
			}

			if it, ok := s.popNextEligibleLocked(bucket, resState); ok {
				s.decrementQueuedSessionLocked(it.sessionRef)
				lease := s.grantLeaseLocked(it.req, it.sessionRef, it.assignedPriority, it.memoryMb, now)
				waitMs := round2(float64(now.Sub(it.enqueuedAt).Microseconds()) / 1000.0)
				s.totalQueuedAdmits++
				s.recordQueueWaitLocked(waitMs)
				select {
				case it.decisionCh <- AcquireResponse{
					Status:            "ADMITTED",
					Decision:          DecisionQueue,
					LeaseID:           lease.LeaseID,
					RequestID:         it.req.RequestID,
					SessionReference:  it.sessionRef,
					AssignedPriority:  it.assignedPriority,
					EffectivePriority: it.effectiveTier,
					QueueWaitMs:       waitMs,
					ReservedMemoryMb:  it.memoryMb,
					UsedLearnedMemory: it.usedLearnedMem,
					Reason: fmt.Sprintf("Admitted from %s queue via fair round-robin after %.1f ms",
						it.effectiveTier, waitMs),
				}:
				default:
					// Caller disappeared; reclaim immediately
					s.releaseLeaseLocked(lease)
				}
				dispatched = true
				break
			}
		}

		if !dispatched {
			return
		}
	}
}

// popNextEligibleLocked performs round-robin selection across sessions inside a priority bucket.
func (s *Scheduler) popNextEligibleLocked(bucket *priorityBucket, resState resources.ResourceState) (*queuedItem, bool) {
	n := len(bucket.sessionOrder)
	if n == 0 {
		return nil, false
	}

	for checked := 0; checked < n; checked++ {
		idx := (bucket.rrCursor + checked) % n
		sessRef := bucket.sessionOrder[idx]
		sq := bucket.sessions[sessRef]
		if sq == nil || len(sq.items) == 0 {
			continue
		}
		head := sq.items[0]
		if head.cancelled {
			sq.items = sq.items[1:]
			if len(sq.items) == 0 {
				bucket.deleteSessionLocked(sessRef)
				n = len(bucket.sessionOrder)
				if n == 0 {
					return nil, false
				}
				checked--
			}
			continue
		}
		if s.canAdmitNowLocked(head.sessionRef, head.memoryMb, resState) {
			sq.items = sq.items[1:]
			if len(sq.items) == 0 {
				bucket.deleteSessionLocked(sessRef)
				if len(bucket.sessionOrder) > 0 {
					bucket.rrCursor = idx % len(bucket.sessionOrder)
				}
			} else {
				bucket.rrCursor = (idx + 1) % len(bucket.sessionOrder)
			}
			return head, true
		}
	}
	return nil, false
}

func (s *Scheduler) canAdmitNowLocked(sessionRef string, memMb uint64, resState resources.ResourceState) bool {
	if len(s.activeLeases) >= s.cfg.MaxGlobalConcurrency {
		return false
	}
	if s.activePerSession[sessionRef] >= s.cfg.MaxPerSession {
		return false
	}
	usablePool := s.cfg.ManagedRAMBudgetMb - s.cfg.SafetyReserveRAMMb
	allocatable := usablePool
	if resState.RAMAvailableMb < allocatable {
		allocatable = resState.RAMAvailableMb
	}
	if s.reservedRAMMb+memMb > allocatable {
		return false
	}
	return true
}

func (s *Scheduler) grantLeaseLocked(req AcquireRequest, sessionRef string, assigned PriorityTier, memMb uint64, now time.Time) *activeLease {
	lease := &activeLease{
		LeaseID:          "LEASE-" + shortID(),
		RequestID:        req.RequestID,
		SessionRef:       sessionRef,
		WorkloadType:     req.WorkloadType,
		AssignedPriority: assigned,
		MemoryMb:         memMb,
		AcquiredAt:       now,
		ExpiresAt:        now.Add(time.Duration(s.cfg.LeaseTTLSeconds) * time.Second),
	}
	s.activeLeases[lease.LeaseID] = lease
	s.reservedRAMMb += memMb
	s.activePerSession[sessionRef]++
	s.totalAdmitted++
	sm := s.getSessionStatsLocked(sessionRef)
	sm.Admitted++
	sm.Active = s.activePerSession[sessionRef]
	return lease
}

func (s *Scheduler) releaseLeaseLocked(lease *activeLease) {
	delete(s.activeLeases, lease.LeaseID)
	if s.reservedRAMMb >= lease.MemoryMb {
		s.reservedRAMMb -= lease.MemoryMb
	} else {
		s.reservedRAMMb = 0
	}
	if s.activePerSession[lease.SessionRef] > 0 {
		s.activePerSession[lease.SessionRef]--
	}
	sm := s.getSessionStatsLocked(lease.SessionRef)
	sm.Completed++
	sm.Active = s.activePerSession[lease.SessionRef]
	s.trackReleasedLocked(lease.LeaseID)
}

func (s *Scheduler) cancelQueuedItem(target *queuedItem) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if target.cancelled {
		return
	}
	target.cancelled = true
	if bucket, ok := s.buckets[target.effectiveTier]; ok && bucket.removeItem(target) {
		s.decrementQueuedSessionLocked(target.sessionRef)
		s.totalExpired++
		return
	}
	// Fallback search if item aged concurrently
	for _, b := range s.buckets {
		if b.removeItem(target) {
			s.decrementQueuedSessionLocked(target.sessionRef)
			s.totalExpired++
			return
		}
	}
}

func (s *Scheduler) decrementQueuedSessionLocked(sessionRef string) {
	if s.queuedPerSession[sessionRef] > 0 {
		s.queuedPerSession[sessionRef]--
	}
	s.getSessionStatsLocked(sessionRef).Queued = s.queuedPerSession[sessionRef]
}

func (s *Scheduler) hasHigherOrEqualQueuedLocked(tier PriorityTier) bool {
	for _, t := range tierOrder {
		if s.buckets[t].totalLen() > 0 {
			return true
		}
		if t == tier {
			return false
		}
	}
	return false
}

func (s *Scheduler) hasHighPriorityActiveLocked() bool {
	for _, l := range s.activeLeases {
		if l.AssignedPriority == TierCritical || l.AssignedPriority == TierHigh {
			return true
		}
	}
	return s.buckets[TierCritical].totalLen() > 0 || s.buckets[TierHigh].totalLen() > 0
}

func (s *Scheduler) totalQueueDepthLocked() int {
	total := 0
	for _, b := range s.buckets {
		total += b.totalLen()
	}
	return total
}

func (s *Scheduler) getSessionStatsLocked(sessionRef string) *SessionMetrics {
	sm, ok := s.sessionStats[sessionRef]
	if !ok {
		sm = &SessionMetrics{SessionReference: sessionRef}
		s.sessionStats[sessionRef] = sm
	}
	return sm
}

func (s *Scheduler) trackReleasedLocked(id string) {
	if len(s.releasedOrder) >= 2048 {
		old := s.releasedOrder[0]
		s.releasedOrder = s.releasedOrder[1:]
		delete(s.releasedLeaseIDs, old)
	}
	s.releasedLeaseIDs[id] = struct{}{}
	s.releasedOrder = append(s.releasedOrder, id)
}

func (s *Scheduler) recordQueueWaitLocked(waitMs float64) {
	s.totalQueueWaitCount++
	s.totalQueueWaitSum += waitMs
	if len(s.queueWaitWindow) >= 256 {
		s.queueWaitWindow = s.queueWaitWindow[1:]
	}
	s.queueWaitWindow = append(s.queueWaitWindow, waitMs)
}

func (s *Scheduler) resolveMemoryRequirement(workload config.WorkloadType, path config.ExecutionPathType, callerEstimate float64) (uint64, bool) {
	base := adaptive.DefaultMemoryEstimatesMb[workload]
	if base <= 0 {
		base = 512
	}
	usedLearned := false
	resolved := base

	if s.profiler != nil {
		if learned, ok := s.profiler.EstimateMemoryMb(workload, path); ok && learned > 0 {
			resolved = learned
			usedLearned = true
		}
	}
	if callerEstimate > resolved && callerEstimate <= 8192 {
		resolved = callerEstimate
	}
	if resolved < 64 {
		resolved = 64
	}
	return uint64(math.Ceil(resolved)), usedLearned
}

func (s *Scheduler) currentResourceState() resources.ResourceState {
	if s.resMonitor == nil {
		return resources.ResourceState{
			RAMTotalMb:     8192,
			RAMAvailableMb: 4096,
			CPUUsage:       25.0,
		}
	}
	return s.resMonitor.GetCurrentState()
}

func sanitizeSessionRef(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return "global-default"
	}
	if len(s) > 64 {
		s = s[:64]
	}
	return s
}

func shortID() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return strings.ToUpper(hex.EncodeToString(b))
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

func jainsFairnessIndex(counts []float64) float64 {
	if len(counts) == 0 {
		return 1.0
	}
	var sum, sumSq float64
	for _, x := range counts {
		sum += x
		sumSq += x * x
	}
	if sumSq == 0 {
		return 1.0
	}
	return math.Round(((sum*sum)/(float64(len(counts))*sumSq))*10000) / 10000
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
