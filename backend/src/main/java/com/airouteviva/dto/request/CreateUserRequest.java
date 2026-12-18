package com.airouteviva.dto.request;

import com.airouteviva.entity.enums.Role;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public class CreateUserRequest {

    @NotBlank(message = "username is required")
    @Size(min = 3, max = 128)
    private String username;

    private String email;

    @NotBlank(message = "fullName is required")
    @Size(min = 2, max = 128)
    private String fullName;

    @NotBlank(message = "password is required")
    @Size(min = 6, max = 128)
    private String password;

    @NotNull(message = "role is required")
    private Role role;

    public CreateUserRequest() {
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

    public String getPassword() {
        return password;
    }

    public void setPassword(String password) {
        this.password = password;
    }

    public Role getRole() {
        return role;
    }

    public void setRole(Role role) {
        this.role = role;
    }
}
