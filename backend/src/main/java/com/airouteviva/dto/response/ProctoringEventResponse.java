package com.airouteviva.dto.response;

import com.airouteviva.entity.enums.EventSeverity;
import com.airouteviva.entity.enums.IncidentResolutionStatus;
import com.airouteviva.entity.enums.ProctoringEventType;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;

@JsonInclude(JsonInclude.Include.NON_NULL)
public class ProctoringEventResponse {
    private String eventId;
    private String sessionId;
    private ProctoringEventType eventType;
    private EventSeverity severity;
    private String description;
    private Instant timestamp;
    private String evidenceId;
    private String evidenceUrl;
    private String clipEvidenceId;
    private String clipEvidenceUrl;
    private Object visionAnalysis;
    private String routingPath;
    private IncidentResolutionStatus resolutionStatus;
    private String resolvedBy;
    private Instant resolvedAt;
    private String resolutionNote;

    public ProctoringEventResponse() {
    }

    public ProctoringEventResponse(String eventId, String sessionId, ProctoringEventType eventType, EventSeverity severity, String description, Instant timestamp, String evidenceId, String evidenceUrl) {
        this.eventId = eventId;
        this.sessionId = sessionId;
        this.eventType = eventType;
        this.severity = severity;
        this.description = description;
        this.timestamp = timestamp;
        this.evidenceId = evidenceId;
        this.evidenceUrl = evidenceUrl;
    }

    public String getEventId() {
        return eventId;
    }

    public void setEventId(String eventId) {
        this.eventId = eventId;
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

    public Instant getTimestamp() {
        return timestamp;
    }

    public void setTimestamp(Instant timestamp) {
        this.timestamp = timestamp;
    }

    public String getEvidenceId() {
        return evidenceId;
    }

    public void setEvidenceId(String evidenceId) {
        this.evidenceId = evidenceId;
    }

    public String getEvidenceUrl() {
        return evidenceUrl;
    }

    public void setEvidenceUrl(String evidenceUrl) {
        this.evidenceUrl = evidenceUrl;
    }

    public String getClipEvidenceId() {
        return clipEvidenceId;
    }

    public void setClipEvidenceId(String clipEvidenceId) {
        this.clipEvidenceId = clipEvidenceId;
    }

    public String getClipEvidenceUrl() {
        return clipEvidenceUrl;
    }

    public void setClipEvidenceUrl(String clipEvidenceUrl) {
        this.clipEvidenceUrl = clipEvidenceUrl;
    }

    public Object getVisionAnalysis() {
        return visionAnalysis;
    }

    public void setVisionAnalysis(Object visionAnalysis) {
        this.visionAnalysis = visionAnalysis;
    }

    public String getRoutingPath() {
        return routingPath;
    }

    public void setRoutingPath(String routingPath) {
        this.routingPath = routingPath;
    }

    public IncidentResolutionStatus getResolutionStatus() {
        return resolutionStatus;
    }

    public void setResolutionStatus(IncidentResolutionStatus resolutionStatus) {
        this.resolutionStatus = resolutionStatus;
    }

    public String getResolvedBy() {
        return resolvedBy;
    }

    public void setResolvedBy(String resolvedBy) {
        this.resolvedBy = resolvedBy;
    }

    public Instant getResolvedAt() {
        return resolvedAt;
    }

    public void setResolvedAt(Instant resolvedAt) {
        this.resolvedAt = resolvedAt;
    }

    public String getResolutionNote() {
        return resolutionNote;
    }

    public void setResolutionNote(String resolutionNote) {
        this.resolutionNote = resolutionNote;
    }
}
