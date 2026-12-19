package com.airouteviva.client.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

public class GoAdmissionReleaseRequest {
    @JsonProperty("lease_id")
    private String leaseId;
    @JsonProperty("request_id")
    private String requestId;
    @JsonProperty("execution_success")
    private boolean executionSuccess;

    public GoAdmissionReleaseRequest() {}

    public GoAdmissionReleaseRequest(String leaseId, String requestId, boolean executionSuccess) {
        this.leaseId = leaseId;
        this.requestId = requestId;
        this.executionSuccess = executionSuccess;
    }

    public String getLeaseId() { return leaseId; }
    public void setLeaseId(String leaseId) { this.leaseId = leaseId; }
    public String getRequestId() { return requestId; }
    public void setRequestId(String requestId) { this.requestId = requestId; }
    public boolean isExecutionSuccess() { return executionSuccess; }
    public void setExecutionSuccess(boolean executionSuccess) { this.executionSuccess = executionSuccess; }
}
