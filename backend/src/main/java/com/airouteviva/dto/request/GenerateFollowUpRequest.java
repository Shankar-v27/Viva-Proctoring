package com.airouteviva.dto.request;

public class GenerateFollowUpRequest {

    private String questionId;
    private String questionText;
    private String studentAnswer;
    private String topic;
    private String depth;

    public GenerateFollowUpRequest() {
    }

    public GenerateFollowUpRequest(String questionId, String questionText, String studentAnswer, String topic) {
        this.questionId = questionId;
        this.questionText = questionText;
        this.studentAnswer = studentAnswer;
        this.topic = topic;
    }

    public String getQuestionId() {
        return questionId;
    }

    public void setQuestionId(String questionId) {
        this.questionId = questionId;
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

    public String getTopic() {
        return topic;
    }

    public void setTopic(String topic) {
        this.topic = topic;
    }

    public String getDepth() {
        return depth;
    }

    public void setDepth(String depth) {
        this.depth = depth;
    }
}
