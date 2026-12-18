package com.airouteviva.entity;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "viva_questions", indexes = {
    @Index(name = "idx_question_question_id", columnList = "question_id", unique = true),
    @Index(name = "idx_question_session_id", columnList = "session_id")
})
public class VivaQuestion {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "question_id", nullable = false, unique = true, length = 64)
    private String questionId;

    @Column(name = "session_id", nullable = false, length = 64)
    private String sessionId;

    @Column(name = "question_text", nullable = false, length = 2048)
    private String questionText;

    @Column(name = "order_number", nullable = false)
    private Integer orderNumber;

    @Column(name = "question_type", nullable = false, length = 64)
    private String questionType;

    @Column(name = "reference_answer", length = 4096)
    private String referenceAnswer;

    @Column(name = "source_bank_question_id", length = 64)
    private String sourceBankQuestionId;

    @Column(name = "max_marks")
    private Double maxMarks;

    @Column(name = "evaluation_rubric", length = 2048)
    private String evaluationRubric;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    public VivaQuestion() {
    }

    public VivaQuestion(String questionId, String sessionId, String questionText, Integer orderNumber, String questionType) {
        this.questionId = questionId;
        this.sessionId = sessionId;
        this.questionText = questionText;
        this.orderNumber = orderNumber;
        this.questionType = questionType != null ? questionType : "STANDARD";
    }

    public VivaQuestion(String questionId, String sessionId, String questionText, Integer orderNumber, String questionType, String referenceAnswer) {
        this(questionId, sessionId, questionText, orderNumber, questionType);
        this.referenceAnswer = referenceAnswer;
    }

    @PrePersist
    public void onPrePersist() {
        this.createdAt = Instant.now();
        if (this.questionType == null) {
            this.questionType = "STANDARD";
        }
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getQuestionId() {
        return questionId;
    }

    public void setQuestionId(String questionId) {
        this.questionId = questionId;
    }

    public String getSessionId() {
        return sessionId;
    }

    public void setSessionId(String sessionId) {
        this.sessionId = sessionId;
    }

    public String getQuestionText() {
        return questionText;
    }

    public void setQuestionText(String questionText) {
        this.questionText = questionText;
    }

    public Integer getOrderNumber() {
        return orderNumber;
    }

    public void setOrderNumber(Integer orderNumber) {
        this.orderNumber = orderNumber;
    }

    public String getQuestionType() {
        return questionType;
    }

    public void setQuestionType(String questionType) {
        this.questionType = questionType;
    }

    public String getReferenceAnswer() {
        return referenceAnswer;
    }

    public void setReferenceAnswer(String referenceAnswer) {
        this.referenceAnswer = referenceAnswer;
    }

    public String getSourceBankQuestionId() {
        return sourceBankQuestionId;
    }

    public void setSourceBankQuestionId(String sourceBankQuestionId) {
        this.sourceBankQuestionId = sourceBankQuestionId;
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

    public Instant getCreatedAt() {
        return createdAt;
    }
}
