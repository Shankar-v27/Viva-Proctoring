package test

import (
	"context"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/adaptive"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/resources"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/scheduler"
)

func setupTestScheduler(maxConc, maxPerSession, maxQueue int, availRAMMb uint64, cpuPct float64) (*scheduler.Scheduler, *resources.ResourceMonitor, *adaptive.Profiler) {
	cfg := config.DefaultConfig()
	resMon := resources.NewResourceMonitor(cfg)
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       cpuPct,
		RAMUsage:       float64(8192-availRAMMb) / 8192.0 * 100.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: availRAMMb,
	})
	profCfg := cfg.Adaptive
	profCfg.ProfilePath = ""
	profCfg.MinSamplesForBlend = 5
	profiler := adaptive.NewProfiler(profCfg)

	sCfg := config.SchedulerConfig{
		Enabled:              true,
		ManagedRAMBudgetMb:   8192,
		SafetyReserveRAMMb:   1536, // usable pool = 6656 MB
		MaxGlobalConcurrency: maxConc,
		MaxPerSession:        maxPerSession,
		MaxQueueDepth:        maxQueue,
		MaxQueuePerSession:   16,
		DefaultDeadlineMs:    5000,
		LeaseTTLSeconds:      5,
		AgingIntervalMs:      120,
		DeferCPUThresholdPct: 88.0,
	}
	sched := scheduler.NewScheduler(sCfg, resMon, profiler)
	return sched, resMon, profiler
}

func TestScheduler_ImmediateAdmissionAndIdempotentRelease(t *testing.T) {
	sched, _, _ := setupTestScheduler(2, 2, 16, 4096, 20)
	defer sched.Stop()

	resp := sched.Acquire(context.Background(), scheduler.AcquireRequest{
		RequestID:        "S-1",
		SessionReference: "sess-a",
		WorkloadType:     config.WorkloadFaceDetection,
	})
	if resp.Status != "ADMITTED" || resp.Decision != scheduler.DecisionAdmitNow || resp.LeaseID == "" {
		t.Fatalf("Expected immediate ADMIT_NOW, got %+v", resp)
	}
	if resp.AssignedPriority != scheduler.TierCritical {
		t.Errorf("Expected server-derived CRITICAL priority, got %s", resp.AssignedPriority)
	}

	rel1, err := sched.Release(scheduler.ReleaseRequest{LeaseID: resp.LeaseID, RequestID: "S-1", ExecutionSuccess: true})
	if err != nil || rel1.Status != "RELEASED" || rel1.ActiveCount != 0 || rel1.ReservedRAMMb != 0 {
		t.Fatalf("Expected clean RELEASED, got %+v (err=%v)", rel1, err)
	}
	rel2, err := sched.Release(scheduler.ReleaseRequest{LeaseID: resp.LeaseID, RequestID: "S-1", ExecutionSuccess: true})
	if err != nil || rel2.Status != "ALREADY_RELEASED" || !rel2.AlreadyReleased {
		t.Fatalf("Expected idempotent ALREADY_RELEASED, got %+v (err=%v)", rel2, err)
	}
}

func TestScheduler_MaxConcurrencyAndNoMemoryOvercommit(t *testing.T) {
	// Usable RAM pool is min(2048 real free, 6656 budget) = 2048 MB.
	// SPEECH_TO_TEXT default = 768 MB, so max 2 can run concurrently (1536 MB <= 2048 MB; 3rd = 2304 MB > 2048 MB).
	sched, _, _ := setupTestScheduler(10, 10, 32, 2048, 25)
	sched.Start()
	defer sched.Stop()

	var peakActive int32
	var currentActive int32
	var wg sync.WaitGroup

	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			resp := sched.Acquire(context.Background(), scheduler.AcquireRequest{
				RequestID:        fmt.Sprintf("MEM-%d", idx),
				SessionReference: fmt.Sprintf("sess-%d", idx),
				WorkloadType:     config.WorkloadSpeechToText,
				DeadlineMs:       5000,
			})
			if resp.Status != "ADMITTED" {
				t.Errorf("Req %d unexpected status %s (%s)", idx, resp.Status, resp.Reason)
				return
			}
			cur := atomic.AddInt32(&currentActive, 1)
			for {
				prev := atomic.LoadInt32(&peakActive)
				if cur <= prev || atomic.CompareAndSwapInt32(&peakActive, prev, cur) {
					break
				}
			}
			time.Sleep(40 * time.Millisecond)
			atomic.AddInt32(&currentActive, -1)
			_, _ = sched.Release(scheduler.ReleaseRequest{LeaseID: resp.LeaseID, ExecutionSuccess: true})
		}(i)
	}
	wg.Wait()

	if peakActive > 2 {
		t.Fatalf("Memory overcommit detected: peakActive=%d exceeded safe limit of 2 (1536/2048 MB)", peakActive)
	}
	st := sched.Status()
	if st.ActiveExecutions != 0 || st.ReservedRAMMb != 0 {
		t.Fatalf("Lease leak detected: active=%d, reserved=%d", st.ActiveExecutions, st.ReservedRAMMb)
	}
}

func TestScheduler_FairnessAcrossMultipleSessions(t *testing.T) {
	sched, _, _ := setupTestScheduler(1, 1, 32, 4096, 20)
	sched.Start()
	defer sched.Stop()

	// Hold the single slot while enqueueing 3 from sess-heavy and 1 each from sess-b, sess-c
	holder := sched.Acquire(context.Background(), scheduler.AcquireRequest{
		RequestID:        "HOLD-1",
		SessionReference: "sess-holder",
		WorkloadType:     config.WorkloadAnswerEvaluation,
	})

	orderCh := make(chan string, 10)
	var wg sync.WaitGroup
	enqueue := func(reqID, sess string) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r := sched.Acquire(context.Background(), scheduler.AcquireRequest{
				RequestID:        reqID,
				SessionReference: sess,
				WorkloadType:     config.WorkloadAnswerEvaluation,
				DeadlineMs:       5000,
			})
			if r.Status == "ADMITTED" {
				orderCh <- sess
				time.Sleep(15 * time.Millisecond)
				_, _ = sched.Release(scheduler.ReleaseRequest{LeaseID: r.LeaseID, ExecutionSuccess: true})
			}
		}()
	}

	enqueue("H-1", "sess-heavy")
	time.Sleep(10 * time.Millisecond)
	enqueue("H-2", "sess-heavy")
	enqueue("H-3", "sess-heavy")
	enqueue("B-1", "sess-b")
	enqueue("C-1", "sess-c")
	time.Sleep(30 * time.Millisecond)

	_, _ = sched.Release(scheduler.ReleaseRequest{LeaseID: holder.LeaseID, ExecutionSuccess: true})
	wg.Wait()
	close(orderCh)

	var seq []string
	for s := range orderCh {
		seq = append(seq, s)
	}
	if len(seq) != 5 {
		t.Fatalf("Expected all 5 queued requests admitted, got %d (%v)", len(seq), seq)
	}
	// Because of round-robin across sessions, sess-heavy must NOT take the first 3 consecutive slots
	if seq[0] == "sess-heavy" && seq[1] == "sess-heavy" && seq[2] == "sess-heavy" {
		t.Fatalf("Unfair scheduling: sess-heavy monopolized first 3 slots: %v", seq)
	}
}

func TestScheduler_DeferBackgroundUnderHighCPUAndDeadlineExpiration(t *testing.T) {
	sched, _, _ := setupTestScheduler(1, 1, 16, 4096, 93.0)
	sched.Start()
	defer sched.Stop()

	// Occupy slot with CRITICAL task
	crit := sched.Acquire(context.Background(), scheduler.AcquireRequest{
		RequestID:        "CRIT-1",
		SessionReference: "sess-crit",
		WorkloadType:     config.WorkloadIdentityVerification,
	})
	if crit.Status != "ADMITTED" {
		t.Fatalf("Expected CRITICAL admitted, got %+v", crit)
	}

	// BACKGROUND PDF_EXTRACTION under 93% CPU while CRITICAL active -> DEFERRED
	bg := sched.Acquire(context.Background(), scheduler.AcquireRequest{
		RequestID:        "BG-1",
		SessionReference: "mgmt",
		WorkloadType:     config.WorkloadPDFExtraction,
	})
	if bg.Status != "DEFERRED" || bg.Decision != scheduler.DecisionDefer {
		t.Fatalf("Expected BACKGROUND deferred under high CPU, got %+v", bg)
	}

	// Short deadline expires cleanly
	exp := sched.Acquire(context.Background(), scheduler.AcquireRequest{
		RequestID:        "EXP-1",
		SessionReference: "sess-exp",
		WorkloadType:     config.WorkloadSpeechToText,
		DeadlineMs:       80,
	})
	if exp.Status != "EXPIRED" {
		t.Fatalf("Expected EXPIRED after short deadline, got %+v", exp)
	}

	// Context cancellation drops queued item cleanly
	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		time.Sleep(50 * time.Millisecond)
		cancel()
	}()
	cancelled := sched.Acquire(ctx, scheduler.AcquireRequest{
		RequestID:        "CANCEL-1",
		SessionReference: "sess-cancel",
		WorkloadType:     config.WorkloadSpeechToText,
		DeadlineMs:       5000,
	})
	if cancelled.Status != "EXPIRED" {
		t.Fatalf("Expected EXPIRED on context cancellation, got %+v", cancelled)
	}

	_, _ = sched.Release(scheduler.ReleaseRequest{LeaseID: crit.LeaseID, ExecutionSuccess: true})
}

func TestScheduler_UsesLearnedMemoryProfileFromAdaptiveProfiler(t *testing.T) {
	sched, _, profiler := setupTestScheduler(4, 4, 16, 4096, 20)
	defer sched.Stop()

	// Feed 10 feedback events showing SPEECH_TO_TEXT uses ~1400 MB
	for i := 1; i <= 10; i++ {
		delta := 1400.0
		_, err := profiler.RecordFeedback(adaptive.ExecutionFeedback{
			RequestID:          fmt.Sprintf("LMEM-%d", i),
			WorkloadType:       config.WorkloadSpeechToText,
			SelectedPath:       config.PathLightweightLocal,
			ModelIdentifier:    "whisper-base",
			ExecutionLatencyMs: 300,
			ExecutionSuccess:   true,
			MemoryDeltaMb:      &delta,
		})
		if err != nil {
			t.Fatalf("RecordFeedback failed: %v", err)
		}
	}

	resp := sched.Acquire(context.Background(), scheduler.AcquireRequest{
		RequestID:        "LEARNED-1",
		SessionReference: "sess-mem",
		WorkloadType:     config.WorkloadSpeechToText,
		SelectedPath:     config.PathLightweightLocal,
	})
	defer sched.Release(scheduler.ReleaseRequest{LeaseID: resp.LeaseID, ExecutionSuccess: true})

	if !resp.UsedLearnedMemory {
		t.Fatalf("Expected scheduler to use learned memory profile from adaptive profiler, got %+v", resp)
	}
	if resp.ReservedMemoryMb <= 768 {
		t.Errorf("Expected reserved memory > default 768 MB after observing 1400 MB samples, got %d MB", resp.ReservedMemoryMb)
	}
}

func TestScheduler_PriorityAgingAndLeaseExpiryReaper(t *testing.T) {
	cfg := config.DefaultConfig()
	resMon := resources.NewResourceMonitor(cfg)
	resMon.SetSimulationOverride(&resources.ResourceState{
		CPUUsage:       20,
		RAMUsage:       40,
		RAMTotalMb:     8192,
		RAMAvailableMb: 4900,
	})
	sCfg := config.SchedulerConfig{
		Enabled:              true,
		ManagedRAMBudgetMb:   8192,
		SafetyReserveRAMMb:   1536,
		MaxGlobalConcurrency: 1,
		MaxPerSession:        1,
		MaxQueueDepth:        16,
		MaxQueuePerSession:   8,
		DefaultDeadlineMs:    5000,
		LeaseTTLSeconds:      1, // short TTL to verify reaping
		AgingIntervalMs:      80,
		DeferCPUThresholdPct: 95.0,
	}
	sched := scheduler.NewScheduler(sCfg, resMon, nil)
	sched.Start()
	defer sched.Stop()

	// 1. Acquire a lease and deliberately abandon it -> reaper reclaims within ~2s
	abandoned := sched.Acquire(context.Background(), scheduler.AcquireRequest{
		RequestID:        "ABANDON-1",
		SessionReference: "sess-abandon",
		WorkloadType:     config.WorkloadAnswerEvaluation,
	})
	if abandoned.Status != "ADMITTED" {
		t.Fatalf("Expected ADMITTED, got %+v", abandoned)
	}

	// Enqueue LOW priority item while abandoned lease holds slot -> should age up and eventually get admitted after reap
	lowDone := make(chan scheduler.AcquireResponse, 1)
	go func() {
		lowDone <- sched.Acquire(context.Background(), scheduler.AcquireRequest{
			RequestID:        "LOW-AGE-1",
			SessionReference: "sess-low",
			WorkloadType:     config.WorkloadQuestionGeneration,
			DeadlineMs:       4500,
		})
	}()

	select {
	case resp := <-lowDone:
		if resp.Status != "ADMITTED" {
			t.Fatalf("Expected aged LOW request to be admitted after abandoned lease reaped, got %+v", resp)
		}
		_, _ = sched.Release(scheduler.ReleaseRequest{LeaseID: resp.LeaseID, ExecutionSuccess: true})
	case <-time.After(4 * time.Second):
		t.Fatalf("Timed out waiting for lease reap + aged dispatch")
	}

	st := sched.Status()
	if st.TotalReapedLeases < 1 {
		t.Errorf("Expected TotalReapedLeases >= 1, got %d", st.TotalReapedLeases)
	}
	if st.PriorityAgingEvents < 1 {
		t.Errorf("Expected PriorityAgingEvents >= 1, got %d", st.PriorityAgingEvents)
	}
	if st.ActiveExecutions != 0 || st.ReservedRAMMb != 0 {
		t.Errorf("Expected clean active=0, reserved=0, got active=%d reserved=%d", st.ActiveExecutions, st.ReservedRAMMb)
	}
}

func TestScheduler_QueueFullRejects(t *testing.T) {
	sched, _, _ := setupTestScheduler(1, 1, 1, 4096, 20)
	sched.Start()
	defer sched.Stop()

	hold := sched.Acquire(context.Background(), scheduler.AcquireRequest{
		RequestID:        "QFULL-HOLD",
		SessionReference: "sess-1",
		WorkloadType:     config.WorkloadAnswerEvaluation,
	})
	defer sched.Release(scheduler.ReleaseRequest{LeaseID: hold.LeaseID, ExecutionSuccess: true})

	// Occupy the single queue slot
	go func() {
		r := sched.Acquire(context.Background(), scheduler.AcquireRequest{
			RequestID:        "QFULL-1",
			SessionReference: "sess-2",
			WorkloadType:     config.WorkloadAnswerEvaluation,
			DeadlineMs:       500,
		})
		if r.LeaseID != "" {
			_, _ = sched.Release(scheduler.ReleaseRequest{LeaseID: r.LeaseID, ExecutionSuccess: true})
		}
	}()
	time.Sleep(40 * time.Millisecond)

	rejected := sched.Acquire(context.Background(), scheduler.AcquireRequest{
		RequestID:        "QFULL-2",
		SessionReference: "sess-3",
		WorkloadType:     config.WorkloadAnswerEvaluation,
		DeadlineMs:       500,
	})
	if rejected.Status != "REJECTED" || rejected.Decision != scheduler.DecisionReject {
		t.Fatalf("Expected REJECT when queue full, got %+v", rejected)
	}
}
