package com.airouteviva.dto.response;

import com.airouteviva.client.dto.GoRouteResponse;
import com.airouteviva.entity.AIRequest;
import com.airouteviva.entity.ResourceSnapshot;
import com.airouteviva.entity.RoutingDecision;
import com.fasterxml.jackson.annotation.JsonProperty;

public class AIOrchestrationResult {
    private AIRequest aiRequest;
    private RoutingDecision routingDecision;
    private ResourceSnapshot resourceSnapshot;
    private Object executionOutput;
    private GoRouteResponse rawGoResponse;
    private Double routingLatencyMs;
    private Double queueWaitMs;
    private Double aiInferenceLatencyMs;
    private Double totalLatencyMs;
    private Double predictedLatencyMs;
    private Boolean adaptiveInfluenced;
    private String admissionStatus;

    public AIOrchestrationResult() {
    }

    public AIOrchestrationResult(AIRequest aiRequest, RoutingDecision routingDecision, ResourceSnapshot resourceSnapshot, Object executionOutput, GoRouteResponse rawGoResponse) {
        this.aiRequest = aiRequest;
        this.routingDecision = routingDecision;
        this.resourceSnapshot = resourceSnapshot;
        this.executionOutput = executionOutput;
        this.rawGoResponse = rawGoResponse;
    }

    public AIOrchestrationResult(
            AIRequest aiRequest,
            RoutingDecision routingDecision,
            ResourceSnapshot resourceSnapshot,
            Object executionOutput,
            GoRouteResponse rawGoResponse,
            Double routingLatencyMs,
            Double aiInferenceLatencyMs
    ) {
        this(aiRequest, routingDecision, resourceSnapshot, executionOutput, rawGoResponse);
        this.routingLatencyMs = routingLatencyMs;
        this.aiInferenceLatencyMs = aiInferenceLatencyMs;
    }

    public AIRequest getAiRequest() {
        return aiRequest;
    }

    public RoutingDecision getRoutingDecision() {
        return routingDecision;
    }

    public ResourceSnapshot getResourceSnapshot() {
        return resourceSnapshot;
    }

    public Object getExecutionOutput() {
        return executionOutput;
    }

    public GoRouteResponse getRawGoResponse() {
        return rawGoResponse;
    }

    @JsonProperty("goRouteResponse")
    public GoRouteResponse getGoRouteResponse() {
        return rawGoResponse;
    }

    public Double getRoutingLatencyMs() {
        return routingLatencyMs;
    }

    public void setRoutingLatencyMs(Double routingLatencyMs) {
        this.routingLatencyMs = routingLatencyMs;
    }

    public Double getAiInferenceLatencyMs() {
        return aiInferenceLatencyMs;
    }

    public void setAiInferenceLatencyMs(Double aiInferenceLatencyMs) {
        this.aiInferenceLatencyMs = aiInferenceLatencyMs;
    }

    public Double getQueueWaitMs() { return queueWaitMs; }
    public void setQueueWaitMs(Double queueWaitMs) { this.queueWaitMs = queueWaitMs; }
    public Double getTotalLatencyMs() { return totalLatencyMs; }
    public void setTotalLatencyMs(Double totalLatencyMs) { this.totalLatencyMs = totalLatencyMs; }
    public Double getPredictedLatencyMs() { return predictedLatencyMs; }
    public void setPredictedLatencyMs(Double predictedLatencyMs) { this.predictedLatencyMs = predictedLatencyMs; }
    public Boolean getAdaptiveInfluenced() { return adaptiveInfluenced; }
    public void setAdaptiveInfluenced(Boolean adaptiveInfluenced) { this.adaptiveInfluenced = adaptiveInfluenced; }
    public String getAdmissionStatus() { return admissionStatus; }
    public void setAdmissionStatus(String admissionStatus) { this.admissionStatus = admissionStatus; }
}
