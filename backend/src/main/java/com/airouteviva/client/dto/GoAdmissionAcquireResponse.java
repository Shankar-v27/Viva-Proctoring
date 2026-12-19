package com.airouteviva.client.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonIgnoreProperties(ignoreUnknown = true)
public class GoAdmissionAcquireResponse {
    private String status;
    private String decision;
    @JsonProperty("lease_id")
    private String leaseId;
    @JsonProperty("request_id")
    private String requestId;
    @JsonProperty("session_reference")
    private String sessionReference;
    @JsonProperty("assigned_priority")
    private String assignedPriority;
    @JsonProperty("effective_priority")
    private String effectivePriority;
    @JsonProperty("queue_wait_ms")
    private Double queueWaitMs;
    @JsonProperty("reserved_memory_mb")
    private Long reservedMemoryMb;
    @JsonProperty("used_learned_memory")
    private Boolean usedLearnedMemory;
    private String reason;

    public GoAdmissionAcquireResponse() {}

    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getDecision() { return decision; }
    public void setDecision(String decision) { this.decision = decision; }
    public String getLeaseId() { return leaseId; }
    public void setLeaseId(String leaseId) { this.leaseId = leaseId; }
    public String getRequestId() { return requestId; }
    public void setRequestId(String requestId) { this.requestId = requestId; }
    public String getSessionReference() { return sessionReference; }
    public void setSessionReference(String sessionReference) { this.sessionReference = sessionReference; }
    public String getAssignedPriority() { return assignedPriority; }
    public void setAssignedPriority(String assignedPriority) { this.assignedPriority = assignedPriority; }
    public String getEffectivePriority() { return effectivePriority; }
    public void setEffectivePriority(String effectivePriority) { this.effectivePriority = effectivePriority; }
    public Double getQueueWaitMs() { return queueWaitMs; }
    public void setQueueWaitMs(Double queueWaitMs) { this.queueWaitMs = queueWaitMs; }
    public Long getReservedMemoryMb() { return reservedMemoryMb; }
    public void setReservedMemoryMb(Long reservedMemoryMb) { this.reservedMemoryMb = reservedMemoryMb; }
    public Boolean getUsedLearnedMemory() { return usedLearnedMemory; }
    public void setUsedLearnedMemory(Boolean usedLearnedMemory) { this.usedLearnedMemory = usedLearnedMemory; }
    public String getReason() { return reason; }
    public void setReason(String reason) { this.reason = reason; }
}
