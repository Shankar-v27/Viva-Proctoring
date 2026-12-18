package com.airouteviva.dto.request;

import com.airouteviva.entity.enums.QuestionDifficulty;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;

import java.util.List;

public class GenerateQuestionsRequest {

    @NotBlank(message = "subject is required")
    private String subject;

    @NotBlank(message = "topic is required")
    private String topic;

    private QuestionDifficulty difficulty = QuestionDifficulty.MEDIUM;

    @Min(1)
    @Max(15)
    private Integer count = 3;

    private String questionFormat = "CONCEPTUAL";

    @DecimalMin("0.5")
    private Double marksPerQuestion = 10.0;

    private String evaluationRubric;

    /**
     * TOPIC | PDF_DOCUMENT | EXISTING_BANK
     */
    private String sourceType = "TOPIC";

    private String sourceDocumentId;

    private List<String> sourceQuestionIds;

    /**
     * CLOUD_API | LOCAL_MODEL
     */
    @NotBlank(message = "executionMode is required (CLOUD_API or LOCAL_MODEL)")
    private String executionMode = "LOCAL_MODEL";

    public String getSubject() {
        return subject;
    }

    public void setSubject(String subject) {
        this.subject = subject;
    }

    public String getTopic() {
        return topic;
    }

    public void setTopic(String topic) {
        this.topic = topic;
    }

    public QuestionDifficulty getDifficulty() {
        return difficulty;
    }

    public void setDifficulty(QuestionDifficulty difficulty) {
        this.difficulty = difficulty;
    }

    public Integer getCount() {
        return count;
    }

    public void setCount(Integer count) {
        this.count = count;
    }

    public String getQuestionFormat() {
        return questionFormat;
    }

    public void setQuestionFormat(String questionFormat) {
        this.questionFormat = questionFormat;
    }

    public Double getMarksPerQuestion() {
        return marksPerQuestion;
    }

    public void setMarksPerQuestion(Double marksPerQuestion) {
        this.marksPerQuestion = marksPerQuestion;
    }

    public String getEvaluationRubric() {
        return evaluationRubric;
    }

    public void setEvaluationRubric(String evaluationRubric) {
        this.evaluationRubric = evaluationRubric;
    }

    public String getSourceType() {
        return sourceType;
    }

    public void setSourceType(String sourceType) {
        this.sourceType = sourceType;
    }

    public String getSourceDocumentId() {
        return sourceDocumentId;
    }

    public void setSourceDocumentId(String sourceDocumentId) {
        this.sourceDocumentId = sourceDocumentId;
    }

    public List<String> getSourceQuestionIds() {
        return sourceQuestionIds;
    }

    public void setSourceQuestionIds(List<String> sourceQuestionIds) {
        this.sourceQuestionIds = sourceQuestionIds;
    }

    public String getExecutionMode() {
        return executionMode;
    }

    public void setExecutionMode(String executionMode) {
        this.executionMode = executionMode;
    }
}
