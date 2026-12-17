package com.airouteviva.client.python.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public class AnswerEvaluationRequest {
    private String questionText;
    private String studentAnswer;
    private String complexity;
    private String referenceAnswer;
    private String executionPath;

    public AnswerEvaluationRequest() {
    }

    public AnswerEvaluationRequest(String questionText, String studentAnswer, String complexity) {
        this.questionText = questionText;
        this.studentAnswer = studentAnswer;
        this.complexity = complexity;
    }

    public AnswerEvaluationRequest(String questionText, String studentAnswer, String complexity, String referenceAnswer, String executionPath) {
        this.questionText = questionText;
        this.studentAnswer = studentAnswer;
        this.complexity = complexity;
        this.referenceAnswer = referenceAnswer;
        this.executionPath = executionPath;
    }

    public String getQuestionText() {
        return questionText;
    }

    public void setQuestionText(String questionText) {
        this.questionText = questionText;
    }

    public String getStudentAnswer() {
        return studentAnswer;
    }

    public void setStudentAnswer(String studentAnswer) {
        this.studentAnswer = studentAnswer;
    }

    public String getComplexity() {
        return complexity;
    }

    public void setComplexity(String complexity) {
        this.complexity = complexity;
    }

    public String getReferenceAnswer() {
        return referenceAnswer;
    }

    public void setReferenceAnswer(String referenceAnswer) {
        this.referenceAnswer = referenceAnswer;
    }

    public String getExecutionPath() {
        return executionPath;
    }

    public void setExecutionPath(String executionPath) {
        this.executionPath = executionPath;
    }
}
