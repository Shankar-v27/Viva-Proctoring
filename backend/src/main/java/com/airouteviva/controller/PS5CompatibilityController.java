package com.airouteviva.controller;

import com.airouteviva.dto.request.CreateSessionRequest;
import com.airouteviva.dto.request.ProctoringEventRequest;
import com.airouteviva.dto.response.ProctoringEventResponse;
import com.airouteviva.dto.response.VivaReportResponse;
import com.airouteviva.dto.response.VivaSessionResponse;
import com.airouteviva.security.SecurityUtils;
import com.airouteviva.service.ProctoringService;
import com.airouteviva.service.VivaReportService;
import com.airouteviva.service.VivaSessionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * Official PS5 API contract compatibility adapter:
 * - POST /api/v1/session/start
 * - POST /api/v1/session/{session_id}/event
 * - GET /api/v1/session/{session_id}/report
 */
@RestController
@RequestMapping("/api/v1/session")
@Tag(name = "PS5 Compatibility API", description = "Official PS5 session, event, and report contract endpoints")
@CrossOrigin(origins = "*")
public class PS5CompatibilityController {

    private final VivaSessionService sessionService;
    private final ProctoringService proctoringService;
    private final VivaReportService reportService;

    public PS5CompatibilityController(
            VivaSessionService sessionService,
            ProctoringService proctoringService,
            VivaReportService reportService
    ) {
        this.sessionService = sessionService;
        this.proctoringService = proctoringService;
        this.reportService = reportService;
    }

    @PostMapping("/start")
    @Operation(summary = "PS5 start session", description = "Starts an existing session by sessionId, or (for management roles) creates and starts a new session")
    public ResponseEntity<VivaSessionResponse> startSession(@RequestBody Map<String, Object> body) {
        Object sidObj = body.get("sessionId");
        if (sidObj != null && !sidObj.toString().isBlank()) {
            return ResponseEntity.ok(sessionService.startSession(sidObj.toString().trim()));
        }

        if (SecurityUtils.isStudentSession()) {
            throw new AccessDeniedException("Students can only start pre-assigned sessions by sessionId");
        }
        String studentId = body.get("studentId") != null ? body.get("studentId").toString().trim() : null;
        String topic = body.get("topic") != null ? body.get("topic").toString().trim() : null;
        if (studentId == null || studentId.isBlank() || topic == null || topic.isBlank()) {
            throw new IllegalArgumentException("Provide either sessionId or (studentId and topic)");
        }
        CreateSessionRequest createReq = new CreateSessionRequest();
        createReq.setStudentId(studentId);
        createReq.setTopic(topic);
        VivaSessionResponse created = sessionService.createSession(createReq);
        return ResponseEntity.status(HttpStatus.CREATED).body(sessionService.startSession(created.getSessionId()));
    }

    @PostMapping("/{sessionId}/event")
    @Operation(summary = "PS5 record proctoring event", description = "Routes event/vision evidence through Go Router and persists incident/report reference")
    public ResponseEntity<ProctoringEventResponse> recordEvent(
            @PathVariable("sessionId") String sessionId,
            @Valid @RequestBody ProctoringEventRequest request
    ) {
        request.setSessionId(sessionId);
        return ResponseEntity.status(HttpStatus.CREATED).body(proctoringService.recordEvent(request));
    }

    @GetMapping("/{sessionId}/report")
    @Operation(summary = "PS5 get consolidated viva report", description = "Generates or returns consolidated viva academic and proctoring report")
    public ResponseEntity<VivaReportResponse> getReport(@PathVariable("sessionId") String sessionId) {
        return ResponseEntity.ok(reportService.generateReport(sessionId));
    }
}
