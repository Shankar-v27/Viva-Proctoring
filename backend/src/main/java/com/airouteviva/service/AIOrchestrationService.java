package com.airouteviva.service;

import com.airouteviva.adapter.ExecutionDispatcher;
import com.airouteviva.client.GoRouterClient;
import com.airouteviva.client.dto.GoResourceState;
import com.airouteviva.client.dto.GoRouteRequest;
import com.airouteviva.client.dto.GoRouteResponse;
import com.airouteviva.dto.response.AIOrchestrationResult;
import com.airouteviva.entity.AIRequest;
import com.airouteviva.entity.ResourceSnapshot;
import com.airouteviva.entity.RoutingDecision;
import com.airouteviva.entity.enums.AIRequestStatus;
import com.airouteviva.entity.enums.Complexity;
import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.Priority;
import com.airouteviva.entity.enums.WorkloadType;
import com.airouteviva.repository.AIRequestRepository;
import com.airouteviva.repository.ResourceSnapshotRepository;
import com.airouteviva.repository.RoutingDecisionRepository;
import com.airouteviva.websocket.VivaEventPublisher;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
public class AIOrchestrationService {

    private static final Logger log = LoggerFactory.getLogger(AIOrchestrationService.class);

    private static final Set<WorkloadType> CACHEABLE_WORKLOADS = EnumSet.of(
            WorkloadType.ANSWER_EVALUATION,
            WorkloadType.COMMUNICATION_ANALYSIS,
            WorkloadType.FOLLOW_UP_GENERATION,
            WorkloadType.QUESTION_GENERATION,
            WorkloadType.SPEECH_TO_TEXT
    );

    private final GoRouterClient goRouterClient;
    private final ExecutionDispatcher executionDispatcher;
    private final AIRequestRepository aiRequestRepository;
    private final RoutingDecisionRepository routingDecisionRepository;
    private final ResourceSnapshotRepository resourceSnapshotRepository;
    private final VivaEventPublisher eventPublisher;
    private final ObjectMapper objectMapper;

    public AIOrchestrationService(
            GoRouterClient goRouterClient,
            ExecutionDispatcher executionDispatcher,
            AIRequestRepository aiRequestRepository,
            RoutingDecisionRepository routingDecisionRepository,
            ResourceSnapshotRepository resourceSnapshotRepository,
            VivaEventPublisher eventPublisher,
            ObjectMapper objectMapper
    ) {
        this.goRouterClient = goRouterClient;
        this.executionDispatcher = executionDispatcher;
        this.aiRequestRepository = aiRequestRepository;
        this.routingDecisionRepository = routingDecisionRepository;
        this.resourceSnapshotRepository = resourceSnapshotRepository;
        this.eventPublisher = eventPublisher;
        this.objectMapper = objectMapper;
    }

    /**
     * Coordinates the complete AI request lifecycle:
     * Spring Boot (creation) -> Go Router (decision) -> Persistence -> Adapter (execution) -> WebSocket
     */
    public AIOrchestrationResult orchestrateAIRequest(
            String sessionId,
            WorkloadType workloadType,
            Complexity complexity,
            Priority priority,
            Object payload
    ) {
        String requestId = "REQ-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        log.info("Starting AI request orchestration: reqId={}, session={}, workload={}", requestId, sessionId, workloadType);

        // 1. Create and persist AIRequest
        AIRequest aiRequest = new AIRequest(
                requestId,
                sessionId,
                workloadType,
                complexity != null ? complexity : Complexity.MEDIUM,
                priority != null ? priority : Priority.MEDIUM
        );
        aiRequest = aiRequestRepository.save(aiRequest);
        eventPublisher.publishAIRequestCreated(sessionId, requestId, aiRequest);

        // 2. Query authoritative Go Router (Spring Boot executes via ExecutionDispatcher, so Go does not cache mock stubs)
        GoRouteRequest goReq = new GoRouteRequest(
                requestId,
                workloadType.name(),
                complexity != null ? complexity.name() : null,
                priority != null ? priority.name() : null,
                payload,
                false
        );

        GoRouteResponse goResp;
        double routingLatencyMs;
        long routeStartNs = System.nanoTime();
        try {
            updateStatus(aiRequest, AIRequestStatus.ROUTING);
            goResp = goRouterClient.routeRequest(goReq);
            routingLatencyMs = Math.round(((System.nanoTime() - routeStartNs) / 1_000_000.0) * 100.0) / 100.0;
        } catch (Exception ex) {
            log.error("Routing failed for requestId={}: {}", requestId, ex.getMessage());
            updateStatus(aiRequest, AIRequestStatus.FAILED);
            throw ex;
        }

        // 3. Enforce hard privacy policy + persist Go Routing Decision & Resource Snapshot
        ExecutionPath selectedPath = parseExecutionPath(goResp.getSelectedPath());
        if (workloadType != WorkloadType.QUESTION_GENERATION
                && (selectedPath == ExecutionPath.CLOUD_API || selectedPath == ExecutionPath.SIMULATED_CLOUD)) {
            updateStatus(aiRequest, AIRequestStatus.FAILED);
            throw new AccessDeniedException(
                    "Hard privacy policy violation: external cloud execution prohibited for " + workloadType
            );
        }

        RoutingDecision routingDecision = new RoutingDecision(
                requestId,
                selectedPath,
                goResp.getReasoning() != null ? goResp.getReasoning() : "Routed via Go Router",
                goResp.getLatencyMs() != null ? goResp.getLatencyMs() : routingLatencyMs,
                goResp.getEstimatedCost() != null ? goResp.getEstimatedCost() : 0.0,
                goResp.getCacheHit(),
                Instant.now()
        );
        routingDecision.setReasonCode(goResp.getReasonCode());
        routingDecision.setPrivacyRestricted(Boolean.TRUE.equals(goResp.getPrivacyRestricted())
                || workloadType != WorkloadType.QUESTION_GENERATION);
        routingDecision.setFallbackUsed(Boolean.TRUE.equals(goResp.getFallbackUsed())
                || selectedPath == ExecutionPath.OFFLINE_FALLBACK);
        routingDecision.setProviderOrModel(goResp.getProviderOrModel());
        routingDecision.setRoutingLatencyMs(goResp.getRoutingLatencyMs() != null ? goResp.getRoutingLatencyMs() : routingLatencyMs);
        if (goResp.getInfeasiblePaths() != null && !goResp.getInfeasiblePaths().isEmpty()) {
            try {
                String json = objectMapper.writeValueAsString(goResp.getInfeasiblePaths());
                routingDecision.setRejectedAlternativesJson(json.length() <= 4096 ? json : json.substring(0, 4096));
            } catch (Exception ignored) {
                // ignore serialization failure on audit detail
            }
        }
        routingDecisionRepository.save(routingDecision);

        ResourceSnapshot resourceSnapshot = null;
        if (goResp.getResourceState() != null) {
            GoResourceState rs = goResp.getResourceState();
            resourceSnapshot = new ResourceSnapshot(
                    requestId,
                    rs.getCpuUsage() != null ? rs.getCpuUsage() : 0.0,
                    rs.getRamUsage() != null ? rs.getRamUsage() : 0.0,
                    rs.getRamAvailableMb() != null ? rs.getRamAvailableMb() : 0L,
                    rs.getGpuAvailable() != null ? rs.getGpuAvailable() : false,
                    rs.getGpuUsage(),
                    rs.getNetworkStatus() != null ? rs.getNetworkStatus() : "GOOD",
                    rs.getLatencyMs() != null ? rs.getLatencyMs() : 0.0,
                    rs.getBandwidthKbps() != null ? rs.getBandwidthKbps() / 1000.0 : 50.0,
                    Instant.now()
            );
            resourceSnapshotRepository.save(resourceSnapshot);
            eventPublisher.publishResourceUpdate(sessionId, resourceSnapshot);
        }

        // 4. Broadcast routing events
        eventPublisher.publishRoutingDecision(sessionId, requestId, routingDecision);
        if (Boolean.TRUE.equals(goResp.getCacheHit())) {
            eventPublisher.publishCacheHit(sessionId, requestId);
        }
        if (selectedPath == ExecutionPath.OFFLINE_FALLBACK) {
            eventPublisher.publishFallbackActivated(sessionId, requestId, goResp.getReasoning());
        }

        // Enforce strict requested path when caller explicitly demanded CLOUD_API (allow CACHE hit from an earlier CLOUD_API run)
        if (payload instanceof Map<?, ?> reqMap && "CLOUD_API".equals(reqMap.get("strictRequestedPath"))) {
            if (selectedPath != ExecutionPath.CLOUD_API && selectedPath != ExecutionPath.CACHE) {
                String cloudReason = goResp.getInfeasiblePaths() != null
                        ? goResp.getInfeasiblePaths().getOrDefault("CLOUD_API", goResp.getReasoning())
                        : goResp.getReasoning();
                updateStatus(aiRequest, AIRequestStatus.FAILED);
                throw new org.springframework.web.server.ResponseStatusException(
                        org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,
                        "CLOUD_API unavailable: " + cloudReason
                );
            }
        }

        // 5. Execute through adapter selected by Go (measure AI inference latency separately)
        updateStatus(aiRequest, AIRequestStatus.EXECUTING);
        eventPublisher.publishAIRequestStarted(sessionId, requestId, selectedPath);

        Object dispatchPayload = payload;
        if (selectedPath == ExecutionPath.CACHE
                && goResp.getExecutionResult() != null
                && goResp.getExecutionResult().getOutput() != null) {
            dispatchPayload = Map.of("cachedOutput", goResp.getExecutionResult().getOutput());
        }

        Object executionOutput;
        double aiInferenceLatencyMs;
        long inferStartNs = System.nanoTime();
        try {
            executionOutput = executionDispatcher.dispatch(selectedPath, workloadType, dispatchPayload);
            aiInferenceLatencyMs = Math.round(((System.nanoTime() - inferStartNs) / 1_000_000.0) * 100.0) / 100.0;
            if (selectedPath != ExecutionPath.CACHE
                    && selectedPath != ExecutionPath.OFFLINE_FALLBACK
                    && CACHEABLE_WORKLOADS.contains(workloadType)
                    && executionOutput != null) {
                goRouterClient.storeCache(
                        workloadType.name(),
                        complexity != null ? complexity.name() : null,
                        priority != null ? priority.name() : null,
                        payload,
                        executionOutput,
                        aiInferenceLatencyMs
                );
            }
            updateStatus(aiRequest, AIRequestStatus.COMPLETED);
            eventPublisher.publishAIRequestCompleted(sessionId, requestId, executionOutput);
        } catch (Exception ex) {
            log.error("Execution adapter failed for requestId={}, path={}: {}", requestId, selectedPath, ex.getMessage());
            updateStatus(aiRequest, AIRequestStatus.FAILED);
            throw ex;
        }

        return new AIOrchestrationResult(
                aiRequest,
                routingDecision,
                resourceSnapshot,
                executionOutput,
                goResp,
                routingLatencyMs,
                aiInferenceLatencyMs
        );
    }

    @Transactional
    protected void updateStatus(AIRequest aiRequest, AIRequestStatus status) {
        aiRequest.setStatus(status);
        if (status == AIRequestStatus.COMPLETED || status == AIRequestStatus.FAILED) {
            aiRequest.setCompletedAt(Instant.now());
        }
        aiRequestRepository.save(aiRequest);
    }

    private ExecutionPath parseExecutionPath(String pathStr) {
        if (pathStr == null) return ExecutionPath.LIGHTWEIGHT_LOCAL;
        try {
            return ExecutionPath.valueOf(pathStr);
        } catch (IllegalArgumentException ex) {
            log.warn("Unknown execution path string '{}', defaulting to LIGHTWEIGHT_LOCAL", pathStr);
            return ExecutionPath.LIGHTWEIGHT_LOCAL;
        }
    }
}
