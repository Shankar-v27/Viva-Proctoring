package com.airouteviva.dto.response;

import java.util.List;

public class QuestionGenerationResponse {
    private String requestId;
    private String selectedPath;
    private String reasoning;
    private String provider;
    private String model;
    private Double routingLatencyMs;
    private Double aiInferenceLatencyMs;
    private Double estimatedCost;
    private List<QuestionBankItemResponse> questions;

    public String getRequestId() {
        return requestId;
    }

    public void setRequestId(String requestId) {
        this.requestId = requestId;
    }

    public String getSelectedPath() {
        return selectedPath;
    }

    public void setSelectedPath(String selectedPath) {
        this.selectedPath = selectedPath;
    }

    public String getReasoning() {
        return reasoning;
    }

    public void setReasoning(String reasoning) {
        this.reasoning = reasoning;
    }

    public String getProvider() {
        return provider;
    }

    public void setProvider(String provider) {
        this.provider = provider;
    }

    public String getModel() {
        return model;
    }

    public void setModel(String model) {
        this.model = model;
    }

    public Double getRoutingLatencyMs() {
        return routingLatencyMs;
    }

    public void setRoutingLatencyMs(Double routingLatencyMs) {
        this.routingLatencyMs = routingLatencyMs;
    }

    public Double getAiInferenceLatencyMs() {
        return aiInferenceLatencyMs;
    }

    public void setAiInferenceLatencyMs(Double aiInferenceLatencyMs) {
        this.aiInferenceLatencyMs = aiInferenceLatencyMs;
    }

    public Double getEstimatedCost() {
        return estimatedCost;
    }

    public void setEstimatedCost(Double estimatedCost) {
        this.estimatedCost = estimatedCost;
    }

    public List<QuestionBankItemResponse> getQuestions() {
        return questions;
    }

    public void setQuestions(List<QuestionBankItemResponse> questions) {
        this.questions = questions;
    }
}
