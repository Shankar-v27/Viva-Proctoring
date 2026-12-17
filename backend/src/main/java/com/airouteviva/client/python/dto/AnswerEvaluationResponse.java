package com.airouteviva.client.python.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
@JsonInclude(JsonInclude.Include.NON_NULL)
public class AnswerEvaluationResponse {
    private Double semanticScore; // 0.0 - 100.0
    private String evaluation;
    private String feedback;
    private Double cosineSimilarity;
    private String scoreBand;
    private List<String> keyConceptCoverage;
    private List<String> missingConcepts;
    private String referenceUsed;
    private Double processingTimeMs;
    private String model;
    private String device;
    private String status;

    public AnswerEvaluationResponse() {
    }

    public AnswerEvaluationResponse(Double semanticScore, String evaluation, String feedback) {
        this.semanticScore = semanticScore;
        this.evaluation = evaluation;
        this.feedback = feedback;
    }

    public Double getSemanticScore() {
        return semanticScore;
    }

    public void setSemanticScore(Double semanticScore) {
        this.semanticScore = semanticScore;
    }

    public String getEvaluation() {
        return evaluation;
    }

    public void setEvaluation(String evaluation) {
        this.evaluation = evaluation;
    }

    public String getFeedback() {
        return feedback;
    }

    public void setFeedback(String feedback) {
        this.feedback = feedback;
    }

    public Double getCosineSimilarity() {
        return cosineSimilarity;
    }

    public void setCosineSimilarity(Double cosineSimilarity) {
        this.cosineSimilarity = cosineSimilarity;
    }

    public String getScoreBand() {
        return scoreBand;
    }

    public void setScoreBand(String scoreBand) {
        this.scoreBand = scoreBand;
    }

    public List<String> getKeyConceptCoverage() {
        return keyConceptCoverage;
    }

    public void setKeyConceptCoverage(List<String> keyConceptCoverage) {
        this.keyConceptCoverage = keyConceptCoverage;
    }

    public List<String> getMissingConcepts() {
        return missingConcepts;
    }

    public void setMissingConcepts(List<String> missingConcepts) {
        this.missingConcepts = missingConcepts;
    }

    public String getReferenceUsed() {
        return referenceUsed;
    }

    public void setReferenceUsed(String referenceUsed) {
        this.referenceUsed = referenceUsed;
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
