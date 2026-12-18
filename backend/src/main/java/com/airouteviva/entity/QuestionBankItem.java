package com.airouteviva.entity;

import com.airouteviva.entity.enums.QuestionDifficulty;
import com.airouteviva.entity.enums.QuestionStatus;
import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "question_bank_items", indexes = {
    @Index(name = "idx_qb_item_id", columnList = "question_id", unique = true),
    @Index(name = "idx_qb_item_status", columnList = "status"),
    @Index(name = "idx_qb_item_subject", columnList = "subject"),
    @Index(name = "idx_qb_item_doc_id", columnList = "source_document_id")
})
public class QuestionBankItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "question_id", nullable = false, unique = true, length = 64)
    private String questionId;

    @Column(name = "subject", nullable = false, length = 128)
    private String subject;

    @Column(name = "topic", nullable = false, length = 256)
    private String topic;

    @Enumerated(EnumType.STRING)
    @Column(name = "difficulty", nullable = false, length = 32)
    private QuestionDifficulty difficulty;

    @Column(name = "question_format", nullable = false, length = 64)
    private String questionFormat;

    @Column(name = "question_text", nullable = false, length = 2048)
    private String questionText;

    @Column(name = "expected_answer", nullable = false, length = 4096)
    private String expectedAnswer;

    @Column(name = "max_marks", nullable = false)
    private Double maxMarks = 10.0;

    @Column(name = "evaluation_rubric", length = 2048)
    private String evaluationRubric;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private QuestionStatus status;

    @Column(name = "source_type", nullable = false, length = 32)
    private String sourceType;

    @Column(name = "source_document_id", length = 64)
    private String sourceDocumentId;

    @Column(name = "generation_path", length = 64)
    private String generationPath;

    @Column(name = "created_by", length = 128)
    private String createdBy;

    @Column(name = "approved_by", length = 128)
    private String approvedBy;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    public void onPrePersist() {
        this.createdAt = Instant.now();
        this.updatedAt = Instant.now();
        if (this.status == null) {
            this.status = QuestionStatus.DRAFT;
        }
        if (this.difficulty == null) {
            this.difficulty = QuestionDifficulty.MEDIUM;
        }
        if (this.maxMarks == null) {
            this.maxMarks = 10.0;
        }
    }

    @PreUpdate
    public void onPreUpdate() {
        this.updatedAt = Instant.now();
    }

    public Long getId() {
        return id;
    }

    public String getQuestionId() {
        return questionId;
    }

    public void setQuestionId(String questionId) {
        this.questionId = questionId;
    }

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

    public QuestionStatus getStatus() {
        return status;
    }

    public void setStatus(QuestionStatus status) {
        this.status = status;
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

    public String getGenerationPath() {
        return generationPath;
    }

    public void setGenerationPath(String generationPath) {
        this.generationPath = generationPath;
    }

    public String getCreatedBy() {
        return createdBy;
    }

    public void setCreatedBy(String createdBy) {
        this.createdBy = createdBy;
    }

    public String getApprovedBy() {
        return approvedBy;
    }

    public void setApprovedBy(String approvedBy) {
        this.approvedBy = approvedBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
