package com.airouteviva.client.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonInclude(JsonInclude.Include.NON_NULL)
public class GoAdmissionAcquireRequest {
    @JsonProperty("request_id")
    private String requestId;
    @JsonProperty("session_reference")
    private String sessionReference;
    @JsonProperty("workload_type")
    private String workloadType;
    @JsonProperty("selected_path")
    private String selectedPath;
    @JsonProperty("estimated_memory_mb")
    private Double estimatedMemoryMb;
    @JsonProperty("deadline_ms")
    private Long deadlineMs;

    public GoAdmissionAcquireRequest() {}

    public GoAdmissionAcquireRequest(String requestId, String sessionReference, String workloadType,
                                     String selectedPath, Double estimatedMemoryMb, Long deadlineMs) {
        this.requestId = requestId;
        this.sessionReference = sessionReference;
        this.workloadType = workloadType;
        this.selectedPath = selectedPath;
        this.estimatedMemoryMb = estimatedMemoryMb;
        this.deadlineMs = deadlineMs;
    }

    public String getRequestId() { return requestId; }
    public void setRequestId(String requestId) { this.requestId = requestId; }
    public String getSessionReference() { return sessionReference; }
    public void setSessionReference(String sessionReference) { this.sessionReference = sessionReference; }
    public String getWorkloadType() { return workloadType; }
    public void setWorkloadType(String workloadType) { this.workloadType = workloadType; }
    public String getSelectedPath() { return selectedPath; }
    public void setSelectedPath(String selectedPath) { this.selectedPath = selectedPath; }
    public Double getEstimatedMemoryMb() { return estimatedMemoryMb; }
    public void setEstimatedMemoryMb(Double estimatedMemoryMb) { this.estimatedMemoryMb = estimatedMemoryMb; }
    public Long getDeadlineMs() { return deadlineMs; }
    public void setDeadlineMs(Long deadlineMs) { this.deadlineMs = deadlineMs; }
}
