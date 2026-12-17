package com.airouteviva.client.python.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
@JsonInclude(JsonInclude.Include.NON_NULL)
public class VisionAnalysisResponse {
    private boolean verified;
    private int faceCount;
    private List<String> detectedObjects;
    private double confidence;
    private String status;
    private Integer facesDetected;
    private Boolean multipleFaces;
    private Boolean facePresent;
    private String method;
    private String reason;
    private Double processingTimeMs;
    private String model;
    private String device;

    public VisionAnalysisResponse() {
    }

    public VisionAnalysisResponse(boolean verified, int faceCount, List<String> detectedObjects, double confidence, String status) {
        this.verified = verified;
        this.faceCount = faceCount;
        this.detectedObjects = detectedObjects;
        this.confidence = confidence;
        this.status = status;
    }

    public boolean isVerified() {
        return verified;
    }

    public void setVerified(boolean verified) {
        this.verified = verified;
    }

    public int getFaceCount() {
        return faceCount;
    }

    public void setFaceCount(int faceCount) {
        this.faceCount = faceCount;
    }

    public List<String> getDetectedObjects() {
        return detectedObjects;
    }

    public void setDetectedObjects(List<String> detectedObjects) {
        this.detectedObjects = detectedObjects;
    }

    public double getConfidence() {
        return confidence;
    }

    public void setConfidence(double confidence) {
        this.confidence = confidence;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public Integer getFacesDetected() {
        return facesDetected;
    }

    public void setFacesDetected(Integer facesDetected) {
        this.facesDetected = facesDetected;
    }

    public Boolean getMultipleFaces() {
        return multipleFaces;
    }

    public void setMultipleFaces(Boolean multipleFaces) {
        this.multipleFaces = multipleFaces;
    }

    public Boolean getFacePresent() {
        return facePresent;
    }

    public void setFacePresent(Boolean facePresent) {
        this.facePresent = facePresent;
    }

    public String getMethod() {
        return method;
    }

    public void setMethod(String method) {
        this.method = method;
    }

    public String getReason() {
        return reason;
    }

    public void setReason(String reason) {
        this.reason = reason;
    }

    public Double getProcessingTimeMs() {
        return processingTimeMs;
    }

    public void setProcessingTimeMs(Double processingTimeMs) {
        this.processingTimeMs = processingTimeMs;
    }

    public String getModel() {
        return model;
    }

    public void setModel(String model) {
        this.model = model;
    }

    public String getDevice() {
        return device;
    }

    public void setDevice(String device) {
        this.device = device;
    }
}
