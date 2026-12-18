package com.airouteviva.dto.response;

import java.time.Instant;

public class AuthResponse {
    private String token;
    private String tokenType = "Bearer";
    private Instant expiresAt;
    private UserProfileResponse user;

    public AuthResponse() {
    }

    public AuthResponse(String token, Instant expiresAt, UserProfileResponse user) {
        this.token = token;
        this.expiresAt = expiresAt;
        this.user = user;
    }

    public String getToken() {
        return token;
    }

    public void setToken(String token) {
        this.token = token;
    }

    public String getTokenType() {
        return tokenType;
    }

    public void setTokenType(String tokenType) {
        this.tokenType = tokenType;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }

    public void setExpiresAt(Instant expiresAt) {
        this.expiresAt = expiresAt;
    }

    public UserProfileResponse getUser() {
        return user;
    }

    public void setUser(UserProfileResponse user) {
        this.user = user;
    }
}
