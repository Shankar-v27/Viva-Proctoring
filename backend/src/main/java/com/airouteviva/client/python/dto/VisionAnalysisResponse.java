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
    private Boolean faceOccluded;
    private Boolean lookingAway;
    private String occlusionReason;
    private String gazeDirection;
    private Double headYawDeg;
    private Double headPitchDeg;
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

    public Boolean getFaceOccluded() {
        return faceOccluded;
    }

    public void setFaceOccluded(Boolean faceOccluded) {
        this.faceOccluded = faceOccluded;
    }

    public Boolean getLookingAway() {
        return lookingAway;
    }

    public void setLookingAway(Boolean lookingAway) {
        this.lookingAway = lookingAway;
    }

    public String getOcclusionReason() {
        return occlusionReason;
    }

    public void setOcclusionReason(String occlusionReason) {
        this.occlusionReason = occlusionReason;
    }

    public String getGazeDirection() {
        return gazeDirection;
    }

    public void setGazeDirection(String gazeDirection) {
        this.gazeDirection = gazeDirection;
    }

    public Double getHeadYawDeg() {
        return headYawDeg;
    }

    public void setHeadYawDeg(Double headYawDeg) {
        this.headYawDeg = headYawDeg;
    }

    public Double getHeadPitchDeg() {
        return headPitchDeg;
    }

    public void setHeadPitchDeg(Double headPitchDeg) {
        this.headPitchDeg = headPitchDeg;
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
