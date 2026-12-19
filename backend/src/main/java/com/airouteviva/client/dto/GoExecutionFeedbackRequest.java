package com.airouteviva.client.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonInclude(JsonInclude.Include.NON_NULL)
public class GoExecutionFeedbackRequest {
    @JsonProperty("request_id")
    private String requestId;
    @JsonProperty("workload_type")
    private String workloadType;
    @JsonProperty("selected_path")
    private String selectedPath;
    @JsonProperty("model_identifier")
    private String modelIdentifier;
    @JsonProperty("execution_latency_ms")
    private double executionLatencyMs;
    @JsonProperty("predicted_latency_ms")
    private double predictedLatencyMs;
    @JsonProperty("queue_wait_ms")
    private double queueWaitMs;
    @JsonProperty("execution_success")
    private boolean executionSuccess;
    @JsonProperty("failure_category")
    private String failureCategory;
    @JsonProperty("memory_before_mb")
    private Long memoryBeforeMb;
    @JsonProperty("memory_after_mb")
    private Long memoryAfterMb;
    @JsonProperty("memory_delta_mb")
    private Double memoryDeltaMb;
    @JsonProperty("session_reference")
    private String sessionReference;
    @JsonProperty("is_simulated")
    private Boolean isSimulated;

    public String getRequestId() { return requestId; }
    public void setRequestId(String requestId) { this.requestId = requestId; }
    public String getWorkloadType() { return workloadType; }
    public void setWorkloadType(String workloadType) { this.workloadType = workloadType; }
    public String getSelectedPath() { return selectedPath; }
    public void setSelectedPath(String selectedPath) { this.selectedPath = selectedPath; }
    public String getModelIdentifier() { return modelIdentifier; }
    public void setModelIdentifier(String modelIdentifier) { this.modelIdentifier = modelIdentifier; }
    public double getExecutionLatencyMs() { return executionLatencyMs; }
    public void setExecutionLatencyMs(double executionLatencyMs) { this.executionLatencyMs = executionLatencyMs; }
    public double getPredictedLatencyMs() { return predictedLatencyMs; }
    public void setPredictedLatencyMs(double predictedLatencyMs) { this.predictedLatencyMs = predictedLatencyMs; }
    public double getQueueWaitMs() { return queueWaitMs; }
    public void setQueueWaitMs(double queueWaitMs) { this.queueWaitMs = queueWaitMs; }
    public boolean isExecutionSuccess() { return executionSuccess; }
    public void setExecutionSuccess(boolean executionSuccess) { this.executionSuccess = executionSuccess; }
    public String getFailureCategory() { return failureCategory; }
    public void setFailureCategory(String failureCategory) { this.failureCategory = failureCategory; }
    public Long getMemoryBeforeMb() { return memoryBeforeMb; }
    public void setMemoryBeforeMb(Long memoryBeforeMb) { this.memoryBeforeMb = memoryBeforeMb; }
    public Long getMemoryAfterMb() { return memoryAfterMb; }
    public void setMemoryAfterMb(Long memoryAfterMb) { this.memoryAfterMb = memoryAfterMb; }
    public Double getMemoryDeltaMb() { return memoryDeltaMb; }
    public void setMemoryDeltaMb(Double memoryDeltaMb) { this.memoryDeltaMb = memoryDeltaMb; }
    public String getSessionReference() { return sessionReference; }
    public void setSessionReference(String sessionReference) { this.sessionReference = sessionReference; }
    public Boolean getIsSimulated() { return isSimulated; }
    public void setIsSimulated(Boolean isSimulated) { this.isSimulated = isSimulated; }
}
