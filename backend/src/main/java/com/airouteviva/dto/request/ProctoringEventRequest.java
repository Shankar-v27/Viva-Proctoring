package com.airouteviva.dto.request;

import com.airouteviva.entity.enums.EventSeverity;
import com.airouteviva.entity.enums.ProctoringEventType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

public class ProctoringEventRequest {

    @NotBlank(message = "sessionId is required")
    private String sessionId;

    @NotNull(message = "eventType is required")
    private ProctoringEventType eventType;

    private EventSeverity severity;

    private String description;

    private String evidenceBase64; // Base64 encoded snapshot/clip

    private String referenceImageBase64; // Optional enrolled candidate image for IDENTITY_VERIFICATION

    private String candidateId;

    private String fileName;

    private String fileType; // image/jpeg, image/png, video/mp4

    private Boolean persistNormal = Boolean.TRUE;

    private Boolean recordIncident = Boolean.TRUE;

    public ProctoringEventRequest() {
    }

    public ProctoringEventRequest(String sessionId, ProctoringEventType eventType, EventSeverity severity, String description) {
        this.sessionId = sessionId;
        this.eventType = eventType;
        this.severity = severity != null ? severity : EventSeverity.INFO;
        this.description = description;
    }

    public String getSessionId() {
        return sessionId;
    }

    public void setSessionId(String sessionId) {
        this.sessionId = sessionId;
    }

    public ProctoringEventType getEventType() {
        return eventType;
    }

    public void setEventType(ProctoringEventType eventType) {
        this.eventType = eventType;
    }

    public EventSeverity getSeverity() {
        return severity;
    }

    public void setSeverity(EventSeverity severity) {
        this.severity = severity;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public String getEvidenceBase64() {
        return evidenceBase64;
    }

    public void setEvidenceBase64(String evidenceBase64) {
        this.evidenceBase64 = evidenceBase64;
    }

    public String getReferenceImageBase64() {
        return referenceImageBase64;
    }

    public void setReferenceImageBase64(String referenceImageBase64) {
        this.referenceImageBase64 = referenceImageBase64;
    }

    public String getCandidateId() {
        return candidateId;
    }

    public void setCandidateId(String candidateId) {
        this.candidateId = candidateId;
    }

    public String getFileName() {
        return fileName;
    }

    public void setFileName(String fileName) {
        this.fileName = fileName;
    }

    public String getFileType() {
        return fileType;
    }

    public void setFileType(String fileType) {
        this.fileType = fileType;
    }

    public Boolean getPersistNormal() {
        return persistNormal;
    }

    public void setPersistNormal(Boolean persistNormal) {
        this.persistNormal = persistNormal;
    }

    public Boolean getRecordIncident() {
        return recordIncident;
    }

    public void setRecordIncident(Boolean recordIncident) {
        this.recordIncident = recordIncident;
    }
}
