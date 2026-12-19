package com.airouteviva.client.python.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;
import java.util.Map;

@JsonIgnoreProperties(ignoreUnknown = true)
@JsonInclude(JsonInclude.Include.NON_NULL)
public class SpeechTranscriptionResponse {
    private String transcript;
    private double confidence;
    private Long durationMs;
    private String language;
    private List<Map<String, Object>> segments;
    private Integer pauseCount;
    private Integer longestPauseMs;
    private Integer activeSpeechMs;
    private Double processingTimeMs;
    private String model;
    private String device;
    private String status;

    public SpeechTranscriptionResponse() {
    }

    public SpeechTranscriptionResponse(String transcript, double confidence, Long durationMs) {
        this.transcript = transcript;
        this.confidence = confidence;
        this.durationMs = durationMs;
    }

    public String getTranscript() {
        return transcript;
    }

    public void setTranscript(String transcript) {
        this.transcript = transcript;
    }

    public double getConfidence() {
        return confidence;
    }

    public void setConfidence(double confidence) {
        this.confidence = confidence;
    }

    public Long getDurationMs() {
        return durationMs;
    }

    public void setDurationMs(Long durationMs) {
        this.durationMs = durationMs;
    }

    public String getLanguage() {
        return language;
    }

    public void setLanguage(String language) {
        this.language = language;
    }

    public List<Map<String, Object>> getSegments() {
        return segments;
    }

    public void setSegments(List<Map<String, Object>> segments) {
        this.segments = segments;
    }

    public Integer getPauseCount() {
        return pauseCount;
    }

    public void setPauseCount(Integer pauseCount) {
        this.pauseCount = pauseCount;
    }

    public Integer getLongestPauseMs() {
        return longestPauseMs;
    }

    public void setLongestPauseMs(Integer longestPauseMs) {
        this.longestPauseMs = longestPauseMs;
    }

    public Integer getActiveSpeechMs() {
        return activeSpeechMs;
    }

    public void setActiveSpeechMs(Integer activeSpeechMs) {
        this.activeSpeechMs = activeSpeechMs;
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

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }
}
