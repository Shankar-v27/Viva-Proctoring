package router

import (
	"fmt"
	"sort"
	"strings"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/resources"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/scoring"
)

// ResolveReasonCode produces a machine-readable audit code for a routing decision
func ResolveReasonCode(
	selectedPath config.ExecutionPathType,
	workloadType config.WorkloadType,
	privacyRestricted bool,
	infeasiblePaths map[config.ExecutionPathType]string,
	cacheHit bool,
) string {
	if selectedPath == config.PathCache || cacheHit {
		return "CACHE_HIT"
	}
	if selectedPath == config.PathCloudAPI {
		return "CLOUD_ALLOWED_QGEN"
	}
	if selectedPath == config.PathOfflineFallback {
		return "OFFLINE_FALLBACK_ACTIVE"
	}
	if workloadType == config.WorkloadQuestionGeneration && selectedPath == config.PathLocalModel {
		if reason, blocked := infeasiblePaths[config.PathCloudAPI]; blocked {
			low := strings.ToLower(reason)
			switch {
			case strings.Contains(low, "strict offline"):
				return "STRICT_OFFLINE_LOCAL_ONLY"
			case strings.Contains(low, "quota"):
				return "CLOUD_QUOTA_EXHAUSTED"
			case strings.Contains(low, "offline"):
				return "NETWORK_OFFLINE"
			case strings.Contains(low, "configured"):
				return "CLOUD_UNCONFIGURED"
			case strings.Contains(low, "requested local_model"):
				return "LOCAL_MODEL_REQUESTED"
			}
		}
		return "LOCAL_MODEL_SELECTED"
	}
	if _, heavyRejected := infeasiblePaths[config.PathHigherCapabilityLocal]; heavyRejected &&
		selectedPath == config.PathLightweightLocal {
		return "RESOURCE_PRESSURE_ADAPTATION"
	}
	if privacyRestricted {
		return "PRIVACY_POLICY_LOCAL_ONLY"
	}
	return "LOCAL_OPTIMAL_SCORE"
}

// ResolveProviderOrModel returns the expected local or cloud runtime label for a workload/path pair
func ResolveProviderOrModel(selectedPath config.ExecutionPathType, workloadType config.WorkloadType) string {
	if selectedPath == config.PathCache {
		return "in-memory-lru-cache"
	}
	if selectedPath == config.PathCloudAPI {
		return "approved-free-tier-cloud-llm"
	}
	if selectedPath == config.PathOfflineFallback {
		return "deterministic-local-fallback"
	}
	switch workloadType {
	case config.WorkloadFaceDetection, config.WorkloadMultipleFaceDetection, config.WorkloadStudentAbsenceDetection:
		return "opencv-yunet"
	case config.WorkloadIdentityVerification:
		return "opencv-sface"
	case config.WorkloadObjectDetection:
		return "yolox-nano-onnx"
	case config.WorkloadSpeechToText:
		return "faster-whisper"
	case config.WorkloadCommunicationAnalysis:
		return "lexical-fluency-metrics-v1"
	case config.WorkloadQuestionGeneration, config.WorkloadFollowUpGeneration:
		return "local-ai-libraries"
	case config.WorkloadAnswerEvaluation:
		return "sentence-transformers-all-minilm"
	default:
		return "local-python-ai"
	}
}

// GenerateReasoning produces human-readable, auditable explanation for a routing decision
func GenerateReasoning(
	selectedPath config.ExecutionPathType,
	workloadType config.WorkloadType,
	complexity config.ComplexityLevel,
	priority config.PriorityLevel,
	resState resources.ResourceState,
	baseLatencyMs float64,
	scores map[config.ExecutionPathType]scoring.ScoreBreakdown,
	infeasiblePaths map[config.ExecutionPathType]string,
	cacheHit bool,
	privacyRestricted bool,
) string {
	if selectedPath == config.PathCache || cacheHit {
		return fmt.Sprintf(
			"Selected CACHE because an identical evaluation for workload %s is cached in memory, eliminating redundant compute.",
			workloadType,
		)
	}

	var parts []string

	switch selectedPath {
	case config.PathCloudAPI:
		parts = append(parts, fmt.Sprintf(
			"Selected CLOUD_API because %s is an eligible management-side question-generation request, cloud provider is configured, network is %s, and free-tier quota is available",
			workloadType, resState.NetworkStatus,
		))

	case config.PathLocalModel:
		if reason, rejected := infeasiblePaths[config.PathCloudAPI]; rejected {
			parts = append(parts, fmt.Sprintf(
				"Selected LOCAL_MODEL (Local AI Libraries) because %s (RAM: %.1f%% used, %d MB free)",
				reason, resState.RAMUsage, resState.RAMAvailableMb,
			))
		} else {
			parts = append(parts, fmt.Sprintf(
				"Selected LOCAL_MODEL (Local AI Libraries) for %s workload under local privacy policy (CPU: %.1f%%, RAM free: %d MB)",
				workloadType, resState.CPUUsage, resState.RAMAvailableMb,
			))
		}

	case config.PathHigherCapabilityLocal:
		parts = append(parts, fmt.Sprintf(
			"Selected HIGHER_CAPABILITY_LOCAL because %s must execute locally and host resources are healthy (RAM: %.1f%% used, %d MB free; CPU: %.1f%%)",
			workloadType, resState.RAMUsage, resState.RAMAvailableMb, resState.CPUUsage,
		))

	case config.PathLightweightLocal:
		if reason, eliminated := infeasiblePaths[config.PathHigherCapabilityLocal]; eliminated {
			parts = append(parts, fmt.Sprintf(
				"Selected LIGHTWEIGHT_LOCAL because HIGHER_CAPABILITY_LOCAL was disqualified (%s) and %s requires local execution (%d MB free)",
				reason, workloadType, resState.RAMAvailableMb,
			))
		} else {
			parts = append(parts, fmt.Sprintf(
				"Selected LIGHTWEIGHT_LOCAL (%.1fms base) for local %s execution under current load (CPU: %.1f%%, RAM: %.1f%%)",
				baseLatencyMs, workloadType, resState.CPUUsage, resState.RAMUsage,
			))
		}

	case config.PathSimulatedCloud:
		parts = append(parts, fmt.Sprintf(
			"Selected SIMULATED_CLOUD for eligible %s request (network: %s, latency: %.1fms)",
			workloadType, resState.NetworkStatus, resState.LatencyMs,
		))

	case config.PathOfflineFallback:
		parts = append(parts,
			"Selected OFFLINE_FALLBACK because primary local execution paths are constrained; maintaining local continuity without external cloud usage",
		)

	default:
		parts = append(parts, fmt.Sprintf("Selected %s (score: %.1f)", selectedPath, scores[selectedPath].TotalScore))
	}

	if privacyRestricted {
		parts = append(parts, "External cloud execution is strictly prohibited by privacy policy for student/proctoring workloads")
	}

	if bd, ok := scores[selectedPath]; ok && bd.AdaptiveInfluenced {
		parts = append(parts, fmt.Sprintf(
			"Adaptive profile (%s, n=%d) influenced scoring: predicted latency %.1fms (baseline %.1fms, reliability %.1f%%)",
			bd.AdaptiveMaturity, bd.AdaptiveSampleCount, bd.PredictedLatencyMs, baseLatencyMs, bd.ReliabilityFactor*100.0,
		))
	}

	keys := make([]string, 0, len(infeasiblePaths))
	for k := range infeasiblePaths {
		keys = append(keys, string(k))
	}
	sort.Strings(keys)

	var eliminatedNotices []string
	for _, k := range keys {
		p := config.ExecutionPathType(k)
		if p != selectedPath {
			eliminatedNotices = append(eliminatedNotices, fmt.Sprintf("%s rejected: %s", k, infeasiblePaths[p]))
		}
	}

	if len(eliminatedNotices) > 0 {
		parts = append(parts, fmt.Sprintf("[%s]", strings.Join(eliminatedNotices, "; ")))
	}

	return strings.Join(parts, ". ")
}
