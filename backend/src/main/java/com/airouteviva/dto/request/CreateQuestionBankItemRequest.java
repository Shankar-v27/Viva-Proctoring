package com.airouteviva.dto.request;

import com.airouteviva.entity.enums.QuestionDifficulty;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public class CreateQuestionBankItemRequest {

    @NotBlank(message = "subject is required")
    @Size(max = 128)
    private String subject;

    @NotBlank(message = "topic is required")
    @Size(max = 256)
    private String topic;

    private QuestionDifficulty difficulty = QuestionDifficulty.MEDIUM;

    @Size(max = 64)
    private String questionFormat = "CONCEPTUAL";

    @NotBlank(message = "questionText is required")
    @Size(max = 2048)
    private String questionText;

    @NotBlank(message = "expectedAnswer is required")
    @Size(max = 4096)
    private String expectedAnswer;

    @DecimalMin(value = "0.5", message = "maxMarks must be at least 0.5")
    private Double maxMarks = 10.0;

    @Size(max = 2048)
    private String evaluationRubric;

    private String sourceDocumentId;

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

    public String getQuestionFormat() {
        return questionFormat;
    }

    public void setQuestionFormat(String questionFormat) {
        this.questionFormat = questionFormat;
    }

    public String getQuestionText() {
        return questionText;
    }

    public void setQuestionText(String questionText) {
        this.questionText = questionText;
    }

    public String getExpectedAnswer() {
        return expectedAnswer;
    }

    public void setExpectedAnswer(String expectedAnswer) {
        this.expectedAnswer = expectedAnswer;
    }

    public Double getMaxMarks() {
        return maxMarks;
    }

    public void setMaxMarks(Double maxMarks) {
        this.maxMarks = maxMarks;
    }

    public String getEvaluationRubric() {
        return evaluationRubric;
    }

    public void setEvaluationRubric(String evaluationRubric) {
        this.evaluationRubric = evaluationRubric;
    }

    public String getSourceDocumentId() {
        return sourceDocumentId;
    }

    public void setSourceDocumentId(String sourceDocumentId) {
        this.sourceDocumentId = sourceDocumentId;
    }
}
