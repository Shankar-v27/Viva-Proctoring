package com.airouteviva.dto.response;

import java.time.Instant;

public class StudentResponse {
    private String studentId;
    private String name;
    private String email;
    private String department;
    private boolean active = true;
    private boolean enrollmentPhotoUploaded;
    private Instant createdAt;

    public StudentResponse() {
    }

    public StudentResponse(String studentId, String name, Instant createdAt) {
        this.studentId = studentId;
        this.name = name;
        this.createdAt = createdAt;
    }

    public StudentResponse(
            String studentId,
            String name,
            String email,
            String department,
            boolean active,
            boolean enrollmentPhotoUploaded,
            Instant createdAt
    ) {
        this.studentId = studentId;
        this.name = name;
        this.email = email;
        this.department = department;
        this.active = active;
        this.enrollmentPhotoUploaded = enrollmentPhotoUploaded;
        this.createdAt = createdAt;
    }

    public String getStudentId() {
        return studentId;
    }

    public void setStudentId(String studentId) {
        this.studentId = studentId;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getEmail() {
        return email;
    }

    public void setEmail(String email) {
        this.email = email;
    }

    public String getDepartment() {
        return department;
    }

    public void setDepartment(String department) {
        this.department = department;
    }

    public boolean isActive() {
        return active;
    }

    public void setActive(boolean active) {
        this.active = active;
    }

    public boolean isEnrollmentPhotoUploaded() {
        return enrollmentPhotoUploaded;
    }

    public void setEnrollmentPhotoUploaded(boolean enrollmentPhotoUploaded) {
        this.enrollmentPhotoUploaded = enrollmentPhotoUploaded;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }
}
