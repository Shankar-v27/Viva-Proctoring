package com.airouteviva.dto.request;

import com.airouteviva.entity.enums.IncidentResolutionStatus;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public class ResolveIncidentRequest {

    @NotNull(message = "status is required")
    private IncidentResolutionStatus status;

    @Size(max = 512, message = "resolutionNote must be <= 512 characters")
    private String resolutionNote;

    public ResolveIncidentRequest() {
    }

    public ResolveIncidentRequest(IncidentResolutionStatus status, String resolutionNote) {
        this.status = status;
        this.resolutionNote = resolutionNote;
    }

    public IncidentResolutionStatus getStatus() {
        return status;
    }

    public void setStatus(IncidentResolutionStatus status) {
        this.status = status;
    }

    public String getResolutionNote() {
        return resolutionNote;
    }

    public void setResolutionNote(String resolutionNote) {
        this.resolutionNote = resolutionNote;
    }
}
