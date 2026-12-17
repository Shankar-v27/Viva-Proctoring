package com.airouteviva.client.python.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public class VisionAnalysisRequest {
    private String workloadType;
    private String imageBase64;
    private String candidateId;
    private String referenceImageBase64;
    private String executionPath;

    public VisionAnalysisRequest() {
    }

    public VisionAnalysisRequest(String workloadType, String imageBase64, String candidateId) {
        this.workloadType = workloadType;
        this.imageBase64 = imageBase64;
        this.candidateId = candidateId;
    }

    public VisionAnalysisRequest(String workloadType, String imageBase64, String candidateId, String referenceImageBase64, String executionPath) {
        this.workloadType = workloadType;
        this.imageBase64 = imageBase64;
        this.candidateId = candidateId;
        this.referenceImageBase64 = referenceImageBase64;
        this.executionPath = executionPath;
    }

    public String getWorkloadType() {
        return workloadType;
    }

    public void setWorkloadType(String workloadType) {
        this.workloadType = workloadType;
    }

    public String getImageBase64() {
        return imageBase64;
    }

    public void setImageBase64(String imageBase64) {
        this.imageBase64 = imageBase64;
    }

    public String getCandidateId() {
        return candidateId;
    }

    public void setCandidateId(String candidateId) {
        this.candidateId = candidateId;
    }

    public String getReferenceImageBase64() {
        return referenceImageBase64;
    }

    public void setReferenceImageBase64(String referenceImageBase64) {
        this.referenceImageBase64 = referenceImageBase64;
    }

    public String getExecutionPath() {
        return executionPath;
    }

    public void setExecutionPath(String executionPath) {
        this.executionPath = executionPath;
    }
}
