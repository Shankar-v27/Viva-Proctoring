package com.airouteviva.entity;

import com.airouteviva.entity.enums.ExecutionPath;
import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "routing_decisions", indexes = {
    @Index(name = "idx_routing_request_id", columnList = "request_id", unique = true),
    @Index(name = "idx_routing_selected_path", columnList = "selected_path"),
    @Index(name = "idx_routing_timestamp", columnList = "timestamp")
})
public class RoutingDecision {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "request_id", nullable = false, unique = true, length = 64)
    private String requestId;

    @Enumerated(EnumType.STRING)
    @Column(name = "selected_path", nullable = false, length = 64)
    private ExecutionPath selectedPath;

    @Column(name = "reasoning", nullable = false, length = 2048)
    private String reasoning;

    @Column(name = "latency_ms", nullable = false)
    private Double latencyMs;

    @Column(name = "estimated_cost", nullable = false)
    private Double estimatedCost;

    @Column(name = "cache_hit")
    private Boolean cacheHit;

    @Column(name = "reason_code", length = 64)
    private String reasonCode;

    @Column(name = "privacy_restricted", nullable = false)
    private boolean privacyRestricted = false;

    @Column(name = "rejected_alternatives_json", length = 4096)
    private String rejectedAlternativesJson;

    @Column(name = "fallback_used", nullable = false)
    private boolean fallbackUsed = false;

    @Column(name = "provider_or_model", length = 128)
    private String providerOrModel;

    @Column(name = "routing_latency_ms")
    private Double routingLatencyMs;

    @Column(name = "timestamp", nullable = false)
    private Instant timestamp;

    public RoutingDecision() {
    }

    public RoutingDecision(String requestId, ExecutionPath selectedPath, String reasoning, Double latencyMs, Double estimatedCost, Boolean cacheHit, Instant timestamp) {
        this.requestId = requestId;
        this.selectedPath = selectedPath;
        this.reasoning = reasoning;
        this.latencyMs = latencyMs;
        this.estimatedCost = estimatedCost;
        this.cacheHit = cacheHit;
        this.timestamp = timestamp != null ? timestamp : Instant.now();
    }

    @PrePersist
    public void onPrePersist() {
        if (this.timestamp == null) {
            this.timestamp = Instant.now();
        }
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getRequestId() {
        return requestId;
    }

    public void setRequestId(String requestId) {
        this.requestId = requestId;
    }

    public ExecutionPath getSelectedPath() {
        return selectedPath;
    }

    public void setSelectedPath(ExecutionPath selectedPath) {
        this.selectedPath = selectedPath;
    }

    public String getReasoning() {
        return reasoning;
    }

    public void setReasoning(String reasoning) {
        this.reasoning = reasoning;
    }

    public Double getLatencyMs() {
        return latencyMs;
    }

    public void setLatencyMs(Double latencyMs) {
        this.latencyMs = latencyMs;
    }

    public Double getEstimatedCost() {
        return estimatedCost;
    }

    public void setEstimatedCost(Double estimatedCost) {
        this.estimatedCost = estimatedCost;
    }

    public Boolean getCacheHit() {
        return cacheHit;
    }

    public void setCacheHit(Boolean cacheHit) {
        this.cacheHit = cacheHit;
    }

    public String getReasonCode() {
        return reasonCode;
    }

    public void setReasonCode(String reasonCode) {
        this.reasonCode = reasonCode;
    }

    public boolean isPrivacyRestricted() {
        return privacyRestricted;
    }

    public void setPrivacyRestricted(boolean privacyRestricted) {
        this.privacyRestricted = privacyRestricted;
    }

    public String getRejectedAlternativesJson() {
        return rejectedAlternativesJson;
    }

    public void setRejectedAlternativesJson(String rejectedAlternativesJson) {
        this.rejectedAlternativesJson = rejectedAlternativesJson;
    }

    public boolean isFallbackUsed() {
        return fallbackUsed;
    }

    public void setFallbackUsed(boolean fallbackUsed) {
        this.fallbackUsed = fallbackUsed;
    }

    public String getProviderOrModel() {
        return providerOrModel;
    }

    public void setProviderOrModel(String providerOrModel) {
        this.providerOrModel = providerOrModel;
    }

    public Double getRoutingLatencyMs() {
        return routingLatencyMs;
    }

    public void setRoutingLatencyMs(Double routingLatencyMs) {
        this.routingLatencyMs = routingLatencyMs;
    }

    public Instant getTimestamp() {
        return timestamp;
    }

    public void setTimestamp(Instant timestamp) {
        this.timestamp = timestamp;
    }
}
