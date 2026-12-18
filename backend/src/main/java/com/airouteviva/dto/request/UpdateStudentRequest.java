package com.airouteviva.dto.request;

import jakarta.validation.constraints.Size;

public class UpdateStudentRequest {

    @Size(min = 2, max = 128, message = "name must be between 2 and 128 characters")
    private String name;

    private String email;
    private String department;
    private Boolean active;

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

    public Boolean getActive() {
        return active;
    }

    public void setActive(Boolean active) {
        this.active = active;
    }
}
