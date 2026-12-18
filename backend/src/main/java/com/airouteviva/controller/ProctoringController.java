package com.airouteviva.controller;

import com.airouteviva.dto.request.ProctoringEventRequest;
import com.airouteviva.dto.request.ResolveIncidentRequest;
import com.airouteviva.dto.response.ProctoringEventResponse;
import com.airouteviva.entity.enums.EventSeverity;
import com.airouteviva.entity.enums.ProctoringEventType;
import com.airouteviva.service.ProctoringService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/proctoring")
@Tag(name = "Proctoring & Evidence", description = "Proctoring violation events and local evidence storage APIs")
@CrossOrigin(origins = "*")
public class ProctoringController {

    private final ProctoringService proctoringService;

    public ProctoringController(ProctoringService proctoringService) {
        this.proctoringService = proctoringService;
    }

    @PostMapping("/events")
    @Operation(summary = "Record proctoring event", description = "Records a proctoring event, stores attached evidence, and triggers vision AI routing if required")
    public ResponseEntity<ProctoringEventResponse> recordEvent(@Valid @RequestBody ProctoringEventRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(proctoringService.recordEvent(request));
    }

    @PostMapping(value = "/analyze", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Analyze proctoring image", description = "Accepts a multipart frame upload, persists evidence safely, and executes vision AI inference through Go router")
    public ResponseEntity<ProctoringEventResponse> analyzeImage(
            @RequestParam("sessionId") String sessionId,
            @RequestParam("eventType") ProctoringEventType eventType,
            @RequestParam(value = "severity", required = false) EventSeverity severity,
            @RequestParam(value = "description", required = false) String description,
            @RequestParam(value = "persistNormal", required = false, defaultValue = "true") boolean persistNormal,
            @RequestParam(value = "recordIncident", required = false, defaultValue = "true") boolean recordIncident,
            @RequestPart("image") MultipartFile image,
            @RequestPart(value = "referenceImage", required = false) MultipartFile referenceImage
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(proctoringService.analyzeImageUpload(
                        sessionId, image, referenceImage, eventType, severity, description, persistNormal, recordIncident
                ));
    }

    @GetMapping("/{sessionId}")
    @Operation(summary = "Get proctoring events", description = "Retrieves all proctoring events recorded for a session")
    public ResponseEntity<List<ProctoringEventResponse>> getEventsForSession(@PathVariable String sessionId) {
        return ResponseEntity.ok(proctoringService.getEventsForSession(sessionId));
    }

    @GetMapping("/evidence/{evidenceId}")
    @Operation(summary = "Download evidence file", description = "Safely downloads an evidence snapshot or clip by evidenceId without exposing disk paths")
    public ResponseEntity<Resource> getEvidenceFile(@PathVariable String evidenceId) {
        var meta = proctoringService.getEvidenceMetadata(evidenceId);
        Resource fileResource = proctoringService.getEvidenceFile(evidenceId);
        MediaType mediaType = MediaType.APPLICATION_OCTET_STREAM;
        if (meta.getFileType() != null && !meta.getFileType().isBlank()) {
            try {
                mediaType = MediaType.parseMediaType(meta.getFileType());
            } catch (Exception ignored) {
                mediaType = MediaType.APPLICATION_OCTET_STREAM;
            }
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + fileResource.getFilename() + "\"")
                .contentType(mediaType)
                .body(fileResource);
    }

    @PostMapping(value = "/events/{eventId}/clip", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Attach video evidence clip", description = "Stores a short local video evidence snippet (.webm/.mp4) for an existing proctoring incident")
    public ResponseEntity<ProctoringEventResponse> attachEvidenceClip(
            @PathVariable String eventId,
            @RequestPart("clip") MultipartFile clip
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(proctoringService.attachEvidenceClip(eventId, clip));
    }

    @PatchMapping("/events/{eventId}/resolve")
    @Operation(summary = "Resolve proctoring incident", description = "Updates incident resolution status (OPEN, ACKNOWLEDGED, RESOLVED, DISMISSED) by management")
    public ResponseEntity<ProctoringEventResponse> resolveIncident(
            @PathVariable String eventId,
            @Valid @RequestBody ResolveIncidentRequest request
    ) {
        return ResponseEntity.ok(proctoringService.resolveIncident(eventId, request));
    }

    @PostMapping("/{sessionId}/telemetry")
    @Operation(summary = "Publish live session device and question telemetry", description = "Broadcasts real camera, microphone, and current question progress over WebSocket to monitoring consoles")
    public ResponseEntity<Map<String, Object>> publishTelemetry(
            @PathVariable String sessionId,
            @RequestBody Map<String, Object> telemetry
    ) {
        return ResponseEntity.ok(proctoringService.publishLiveTelemetry(sessionId, telemetry));
    }
}
