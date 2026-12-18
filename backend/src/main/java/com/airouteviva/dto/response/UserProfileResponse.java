package com.airouteviva.dto.response;

import com.airouteviva.entity.enums.Role;
import java.time.Instant;

public class UserProfileResponse {
    private String userId;
    private String username;
    private String email;
    private String fullName;
    private Role role;
    private String studentId;
    private boolean active;
    private Instant createdAt;

    public UserProfileResponse() {
    }

    public UserProfileResponse(
            String userId,
            String username,
            String email,
            String fullName,
            Role role,
            String studentId,
            boolean active,
            Instant createdAt
    ) {
        this.userId = userId;
        this.username = username;
        this.email = email;
        this.fullName = fullName;
        this.role = role;
        this.studentId = studentId;
        this.active = active;
        this.createdAt = createdAt;
    }

    public String getUserId() {
        return userId;
    }

    public void setUserId(String userId) {
        this.userId = userId;
    }

    public String getUsername() {
        return username;
    }

    public void setUsername(String username) {
        this.username = username;
    }

    public String getEmail() {
        return email;
    }

    public void setEmail(String email) {
        this.email = email;
    }

    public String getFullName() {
        return fullName;
    }

    public void setFullName(String fullName) {
        this.fullName = fullName;
    }

    public Role getRole() {
        return role;
    }

    public void setRole(Role role) {
        this.role = role;
    }

    public String getStudentId() {
        return studentId;
    }

    public void setStudentId(String studentId) {
        this.studentId = studentId;
    }

    public boolean isActive() {
        return active;
    }

    public void setActive(boolean active) {
        this.active = active;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }
}
