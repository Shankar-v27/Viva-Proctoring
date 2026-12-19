package com.airouteviva.controller;

import com.airouteviva.dto.request.CreateSessionRequest;
import com.airouteviva.dto.request.GenerateFollowUpRequest;
import com.airouteviva.dto.request.SubmitAnswerRequest;
import com.airouteviva.dto.response.FollowUpQuestionResponse;
import com.airouteviva.dto.response.VivaAnswerResponse;
import com.airouteviva.dto.response.VivaQuestionResponse;
import com.airouteviva.dto.response.VivaSessionResponse;
import com.airouteviva.service.VivaSessionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/viva/sessions")
@Tag(name = "Viva Session Management", description = "Session lifecycle, question retrieval, and answer submission")
@CrossOrigin(origins = "*")
public class VivaSessionController {

    private final VivaSessionService sessionService;

    public VivaSessionController(VivaSessionService sessionService) {
        this.sessionService = sessionService;
    }

    @GetMapping
    @Operation(summary = "List all viva sessions", description = "Management-only endpoint returning all viva sessions")
    public ResponseEntity<List<VivaSessionResponse>> listAllSessions() {
        return ResponseEntity.ok(sessionService.listAllSessions());
    }

    @GetMapping("/my")
    @Operation(summary = "List assigned viva sessions for authenticated student", description = "Student-only endpoint returning assigned viva sessions")
    public ResponseEntity<List<VivaSessionResponse>> getMySessions() {
        return ResponseEntity.ok(sessionService.getMySessions());
    }

    @PostMapping
    @Operation(summary = "Create viva session", description = "Initializes a new viva examination session with optional question set")
    public ResponseEntity<VivaSessionResponse> createSession(@Valid @RequestBody CreateSessionRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(sessionService.createSession(request));
    }

    @GetMapping("/{sessionId}")
    @Operation(summary = "Get viva session", description = "Retrieves session status and questions by sessionId")
    public ResponseEntity<VivaSessionResponse> getSession(@PathVariable String sessionId) {
        return ResponseEntity.ok(sessionService.getSession(sessionId));
    }

    @PostMapping("/{sessionId}/start")
    @Operation(summary = "Start viva session", description = "Transitions session from CREATED to ACTIVE")
    public ResponseEntity<VivaSessionResponse> startSession(@PathVariable String sessionId) {
        return ResponseEntity.ok(sessionService.startSession(sessionId));
    }

    @PostMapping("/{sessionId}/complete")
    @Operation(summary = "Complete viva session", description = "Transitions session from ACTIVE to COMPLETED")
    public ResponseEntity<VivaSessionResponse> completeSession(@PathVariable String sessionId) {
        return ResponseEntity.ok(sessionService.completeSession(sessionId));
    }

    @GetMapping("/{sessionId}/questions")
    @Operation(summary = "Get session questions", description = "Returns ordered questions for the session")
    public ResponseEntity<List<VivaQuestionResponse>> getQuestions(@PathVariable String sessionId) {
        return ResponseEntity.ok(sessionService.getQuestions(sessionId));
    }

    @PostMapping("/{sessionId}/answers")
    @Operation(summary = "Submit question answer", description = "Submits an answer, routes speech-to-text, answer-evaluation, and communication analysis through Go AI router")
    public ResponseEntity<VivaAnswerResponse> submitAnswer(
            @PathVariable String sessionId,
            @Valid @RequestBody SubmitAnswerRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(sessionService.submitAnswer(sessionId, request));
    }

    @PostMapping(value = "/{sessionId}/transcribe", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Transcribe spoken audio preview", description = "Runs Go Router + local Faster-Whisper STT and returns live transcript without grading yet")
    public ResponseEntity<Map<String, Object>> transcribeAudioPreview(
            @PathVariable String sessionId,
            @RequestParam(value = "questionId", required = false) String questionId,
            @RequestPart("audio") MultipartFile audio,
            @RequestParam(value = "language", required = false) String language,
            @RequestParam(value = "durationMs", required = false) Long durationMs
    ) {
        return ResponseEntity.ok(sessionService.transcribeAudioPreview(sessionId, questionId, audio, language, durationMs));
    }

    @PostMapping(value = "/{sessionId}/answers/audio", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Submit audio answer", description = "Uploads spoken answer audio, executes STT -> Evaluation -> Communication analysis via Go router and Python AI")
    public ResponseEntity<VivaAnswerResponse> submitAudioAnswer(
            @PathVariable String sessionId,
            @RequestParam("questionId") String questionId,
            @RequestPart("audio") MultipartFile audio,
            @RequestParam(value = "language", required = false) String language,
            @RequestParam(value = "referenceAnswer", required = false) String referenceAnswer,
            @RequestParam(value = "durationMs", required = false) Long durationMs
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(sessionService.submitAudioAnswer(sessionId, questionId, audio, language, referenceAnswer, durationMs));
    }

    @PostMapping("/{sessionId}/followup")
    @Operation(summary = "Generate follow-up question", description = "Routes follow-up question generation through Go AI router and persists generated question")
    public ResponseEntity<FollowUpQuestionResponse> generateFollowUp(
            @PathVariable String sessionId,
            @RequestBody(required = false) GenerateFollowUpRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(sessionService.generateFollowUp(sessionId, request));
    }

    @GetMapping("/{sessionId}/answers")
    @Operation(summary = "Get session answers", description = "Returns all answers and evaluations for this session")
    public ResponseEntity<List<VivaAnswerResponse>> getAnswers(@PathVariable String sessionId) {
        return ResponseEntity.ok(sessionService.getAnswers(sessionId));
    }

    @DeleteMapping("/{sessionId}")
    @Operation(summary = "Delete viva session", description = "Deletes a viva session and all associated questions, answers, evaluations, AI requests, routing records, proctoring events, reports, and stored evidence files")
    public ResponseEntity<Void> deleteSession(@PathVariable String sessionId) {
        sessionService.deleteSession(sessionId);
        return ResponseEntity.noContent().build();
    }
}
