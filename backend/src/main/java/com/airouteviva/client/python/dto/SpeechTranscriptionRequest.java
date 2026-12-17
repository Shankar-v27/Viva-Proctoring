package com.airouteviva.client.python.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public class SpeechTranscriptionRequest {
    private String audioBase64;
    private Long durationMs;
    private String language;
    private String executionPath;

    public SpeechTranscriptionRequest() {
    }

    public SpeechTranscriptionRequest(String audioBase64, Long durationMs, String language) {
        this.audioBase64 = audioBase64;
        this.durationMs = durationMs;
        this.language = language != null ? language : "en";
    }

    public SpeechTranscriptionRequest(String audioBase64, Long durationMs, String language, String executionPath) {
        this.audioBase64 = audioBase64;
        this.durationMs = durationMs;
        this.language = language != null ? language : "en";
        this.executionPath = executionPath;
    }

    public String getAudioBase64() {
        return audioBase64;
    }

    public void setAudioBase64(String audioBase64) {
        this.audioBase64 = audioBase64;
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

    public String getExecutionPath() {
        return executionPath;
    }

    public void setExecutionPath(String executionPath) {
        this.executionPath = executionPath;
    }
}
