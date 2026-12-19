package com.airouteviva.dto.request;

import jakarta.validation.constraints.NotBlank;
import java.time.Instant;
import java.util.List;

public class CreateSessionRequest {

    private String sessionId; // optional, generated if null

    @NotBlank(message = "studentId is required")
    private String studentId;

    @NotBlank(message = "topic is required")
    private String topic;

    private List<CreateQuestionRequest> questions;

    private List<String> questionBankIds;

    private String sourceDocumentId;

    private Boolean randomizeFromBank;

    private Integer timeLimitMinutes;

    private Integer maxQuestions;

    private Integer maxFollowups;

    private Boolean proctoringRequired;

    private Instant scheduledAt;

    private Boolean published;

    public CreateSessionRequest() {
    }

    public CreateSessionRequest(String studentId, String topic, List<CreateQuestionRequest> questions) {
        this.studentId = studentId;
        this.topic = topic;
        this.questions = questions;
    }

    public String getSessionId() {
        return sessionId;
    }

    public void setSessionId(String sessionId) {
        this.sessionId = sessionId;
    }

    public String getStudentId() {
        return studentId;
    }

    public void setStudentId(String studentId) {
        this.studentId = studentId;
    }

    public String getTopic() {
        return topic;
    }

    public void setTopic(String topic) {
        this.topic = topic;
    }

    public List<CreateQuestionRequest> getQuestions() {
        return questions;
    }

    public void setQuestions(List<CreateQuestionRequest> questions) {
        this.questions = questions;
    }

    public List<String> getQuestionBankIds() {
        return questionBankIds;
    }

    public void setQuestionBankIds(List<String> questionBankIds) {
        this.questionBankIds = questionBankIds;
    }

    public String getSourceDocumentId() {
        return sourceDocumentId;
    }

    public void setSourceDocumentId(String sourceDocumentId) {
        this.sourceDocumentId = sourceDocumentId;
    }

    public Boolean getRandomizeFromBank() {
        return randomizeFromBank;
    }

    public void setRandomizeFromBank(Boolean randomizeFromBank) {
        this.randomizeFromBank = randomizeFromBank;
    }

    public Integer getTimeLimitMinutes() {
        return timeLimitMinutes;
    }

    public void setTimeLimitMinutes(Integer timeLimitMinutes) {
        this.timeLimitMinutes = timeLimitMinutes;
    }

    public Integer getMaxQuestions() {
        return maxQuestions;
    }

    public void setMaxQuestions(Integer maxQuestions) {
        this.maxQuestions = maxQuestions;
    }

    public Integer getMaxFollowups() {
        return maxFollowups;
    }

    public void setMaxFollowups(Integer maxFollowups) {
        this.maxFollowups = maxFollowups;
    }

    public Boolean getProctoringRequired() {
        return proctoringRequired;
    }

    public void setProctoringRequired(Boolean proctoringRequired) {
        this.proctoringRequired = proctoringRequired;
    }

    public Instant getScheduledAt() {
        return scheduledAt;
    }

    public void setScheduledAt(Instant scheduledAt) {
        this.scheduledAt = scheduledAt;
    }

    public Boolean getPublished() {
        return published;
    }

    public void setPublished(Boolean published) {
        this.published = published;
    }
}
