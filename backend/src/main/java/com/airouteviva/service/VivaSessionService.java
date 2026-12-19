package com.airouteviva.service;

import com.airouteviva.client.python.dto.AnswerEvaluationResponse;
import com.airouteviva.client.python.dto.SpeechTranscriptionResponse;
import com.airouteviva.dto.request.CreateQuestionRequest;
import com.airouteviva.dto.request.CreateSessionRequest;
import com.airouteviva.dto.request.GenerateFollowUpRequest;
import com.airouteviva.dto.request.SubmitAnswerRequest;
import com.airouteviva.dto.response.AIOrchestrationResult;
import com.airouteviva.dto.response.FollowUpQuestionResponse;
import com.airouteviva.dto.response.VivaAnswerResponse;
import com.airouteviva.dto.response.VivaQuestionResponse;
import com.airouteviva.dto.response.VivaSessionResponse;
import com.airouteviva.entity.*;
import com.airouteviva.entity.enums.Complexity;
import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.Priority;
import com.airouteviva.entity.enums.QuestionStatus;
import com.airouteviva.entity.enums.SessionStatus;
import com.airouteviva.entity.enums.WorkloadType;
import com.airouteviva.exception.DuplicateResourceException;
import com.airouteviva.exception.InvalidSessionStateException;
import com.airouteviva.exception.ResourceNotFoundException;
import com.airouteviva.repository.*;
import com.airouteviva.security.SecurityUtils;
import com.airouteviva.websocket.VivaEventPublisher;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Stream;

@Service
public class VivaSessionService {

    private static final Logger log = LoggerFactory.getLogger(VivaSessionService.class);
    private static final Pattern SAFE_SESSION_ID = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");
    private static final long MAX_AUDIO_BYTES = 25L * 1024 * 1024;
    private static final Set<String> ALLOWED_AUDIO_MIME_TYPES = Set.of(
            "audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/mp3",
            "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/ogg", "audio/flac",
            "audio/webm", "application/octet-stream"
    );

    private final VivaSessionRepository sessionRepository;
    private final VivaQuestionRepository questionRepository;
    private final VivaAnswerRepository answerRepository;
    private final AnswerEvaluationRepository evaluationRepository;
    private final CommunicationMetricRepository communicationMetricRepository;
    private final ProctoringEventRepository proctoringEventRepository;
    private final EvidenceRepository evidenceRepository;
    private final AIRequestRepository aiRequestRepository;
    private final RoutingDecisionRepository routingDecisionRepository;
    private final ResourceSnapshotRepository resourceSnapshotRepository;
    private final VivaReportRepository reportRepository;
    private final StudentRepository studentRepository;
    private final QuestionBankItemRepository questionBankItemRepository;
    private final AIOrchestrationService aiOrchestrationService;
    private final VivaEventPublisher eventPublisher;
    private final String evidenceStoragePath;

    public VivaSessionService(
            VivaSessionRepository sessionRepository,
            VivaQuestionRepository questionRepository,
            VivaAnswerRepository answerRepository,
            AnswerEvaluationRepository evaluationRepository,
            CommunicationMetricRepository communicationMetricRepository,
            ProctoringEventRepository proctoringEventRepository,
            EvidenceRepository evidenceRepository,
            AIRequestRepository aiRequestRepository,
            RoutingDecisionRepository routingDecisionRepository,
            ResourceSnapshotRepository resourceSnapshotRepository,
            VivaReportRepository reportRepository,
            StudentRepository studentRepository,
            QuestionBankItemRepository questionBankItemRepository,
            AIOrchestrationService aiOrchestrationService,
            VivaEventPublisher eventPublisher,
            @Value("${app.evidence.storage-path:./data/evidence}") String evidenceStoragePath
    ) {
        this.sessionRepository = sessionRepository;
        this.questionRepository = questionRepository;
        this.answerRepository = answerRepository;
        this.evaluationRepository = evaluationRepository;
        this.communicationMetricRepository = communicationMetricRepository;
        this.proctoringEventRepository = proctoringEventRepository;
        this.evidenceRepository = evidenceRepository;
        this.aiRequestRepository = aiRequestRepository;
        this.routingDecisionRepository = routingDecisionRepository;
        this.resourceSnapshotRepository = resourceSnapshotRepository;
        this.reportRepository = reportRepository;
        this.studentRepository = studentRepository;
        this.questionBankItemRepository = questionBankItemRepository;
        this.aiOrchestrationService = aiOrchestrationService;
        this.eventPublisher = eventPublisher;
        this.evidenceStoragePath = evidenceStoragePath;
    }

    @Transactional
    public VivaSessionResponse createSession(CreateSessionRequest request) {
        if (!studentRepository.existsByStudentId(request.getStudentId())) {
            throw new ResourceNotFoundException("Student not found with ID: " + request.getStudentId());
        }

        String sessionId = request.getSessionId() != null && !request.getSessionId().isBlank()
                ? request.getSessionId()
                : "SES-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();

        if (sessionRepository.existsBySessionId(sessionId)) {
            throw new DuplicateResourceException("Session with ID " + sessionId + " already exists");
        }

        VivaSession session = new VivaSession(sessionId, request.getStudentId(), request.getTopic());
        session.setTimeLimitMinutes(request.getTimeLimitMinutes());
        session.setMaxQuestions(request.getMaxQuestions());
        if (request.getMaxFollowups() != null) {
            session.setMaxFollowups(request.getMaxFollowups());
        }
        if (request.getProctoringRequired() != null) {
            session.setProctoringRequired(request.getProctoringRequired());
        }
        session.setScheduledAt(request.getScheduledAt());
        if (request.getPublished() != null) {
            session.setPublished(request.getPublished());
        }
        session.setCreatedBy(SecurityUtils.getCurrentUser().map(u -> u.getUsername()).orElse("management"));
        session = sessionRepository.save(session);

        List<VivaQuestionResponse> questionResponses = new ArrayList<>();
        int nextOrder = 1;
        if (request.getQuestions() != null && !request.getQuestions().isEmpty()) {
            for (CreateQuestionRequest qReq : request.getQuestions()) {
                String qId = qReq.getQuestionId() != null && !qReq.getQuestionId().isBlank()
                        ? qReq.getQuestionId()
                        : "Q-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();

                int orderNum = qReq.getOrderNumber() != null ? qReq.getOrderNumber() : nextOrder;
                nextOrder = Math.max(nextOrder, orderNum + 1);
                VivaQuestion question = new VivaQuestion(
                        qId,
                        sessionId,
                        qReq.getQuestionText(),
                        orderNum,
                        qReq.getQuestionType(),
                        qReq.getReferenceAnswer()
                );
                question = questionRepository.save(question);
                questionResponses.add(mapQuestion(question));
            }
        }

        if (request.getQuestionBankIds() != null && !request.getQuestionBankIds().isEmpty()) {
            List<QuestionBankItem> chosenItems = new ArrayList<>();
            for (String bankId : request.getQuestionBankIds()) {
                QuestionBankItem bankItem = questionBankItemRepository.findByQuestionId(bankId)
                        .orElseThrow(() -> new ResourceNotFoundException("Question bank item not found: " + bankId));
                if (bankItem.getStatus() != QuestionStatus.APPROVED) {
                    throw new InvalidSessionStateException(
                            "Only APPROVED questions can be assigned to Viva sessions (" + bankId + " is " + bankItem.getStatus() + ")"
                    );
                }
                chosenItems.add(bankItem);
            }
            if (Boolean.TRUE.equals(request.getRandomizeFromBank()) && chosenItems.size() > 1) {
                Collections.shuffle(chosenItems);
            }
            int limit = (request.getMaxQuestions() != null && request.getMaxQuestions() > 0)
                    ? Math.min(request.getMaxQuestions(), chosenItems.size())
                    : chosenItems.size();
            for (int i = 0; i < limit; i++) {
                QuestionBankItem bankItem = chosenItems.get(i);
                String qId = "Q-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
                VivaQuestion question = new VivaQuestion(
                        qId,
                        sessionId,
                        bankItem.getQuestionText(),
                        nextOrder++,
                        bankItem.getQuestionFormat(),
                        bankItem.getExpectedAnswer()
                );
                question.setSourceBankQuestionId(bankItem.getQuestionId());
                question.setMaxMarks(bankItem.getMaxMarks());
                question.setEvaluationRubric(bankItem.getEvaluationRubric());
                question = questionRepository.save(question);
                questionResponses.add(mapQuestion(question));
            }
        } else if (request.getSourceDocumentId() != null && !request.getSourceDocumentId().isBlank()) {
            String docId = request.getSourceDocumentId().trim();
            List<QuestionBankItem> docQuestions = new ArrayList<>(
                    questionBankItemRepository.findBySourceDocumentIdAndStatusOrderByCreatedAtAsc(docId, QuestionStatus.APPROVED)
            );
            if (docQuestions.isEmpty()) {
                throw new InvalidSessionStateException(
                        "No APPROVED questions found for PDF document " + docId + ". Import and approve questions first."
                );
            }
            if (Boolean.TRUE.equals(request.getRandomizeFromBank()) && docQuestions.size() > 1) {
                Collections.shuffle(docQuestions);
            }
            int limit = (request.getMaxQuestions() != null && request.getMaxQuestions() > 0)
                    ? Math.min(request.getMaxQuestions(), docQuestions.size())
                    : docQuestions.size();
            for (int i = 0; i < limit; i++) {
                QuestionBankItem bankItem = docQuestions.get(i);
                String qId = "Q-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
                VivaQuestion question = new VivaQuestion(
                        qId,
                        sessionId,
                        bankItem.getQuestionText(),
                        nextOrder++,
                        bankItem.getQuestionFormat(),
                        bankItem.getExpectedAnswer()
                );
                question.setSourceBankQuestionId(bankItem.getQuestionId());
                question.setMaxMarks(bankItem.getMaxMarks());
                question.setEvaluationRubric(bankItem.getEvaluationRubric());
                question = questionRepository.save(question);
                questionResponses.add(mapQuestion(question));
            }
        }

        log.info("Created viva session: id={}, student={}, topic={}", sessionId, request.getStudentId(), request.getTopic());
        return mapSession(session, questionResponses);
    }

    @Transactional(readOnly = true)
    public List<VivaSessionResponse> listAllSessions() {
        return sessionRepository.findAll().stream()
                .sorted(Comparator.comparing(VivaSession::getCreatedAt).reversed())
                .map(s -> mapSession(s, getQuestionsInternal(s.getSessionId())))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<VivaSessionResponse> getMySessions() {
        String studentId = SecurityUtils.requireCurrentUser().getStudentId();
        if (studentId == null || studentId.isBlank()) {
            return List.of();
        }
        return sessionRepository.findByStudentId(studentId).stream()
                .sorted(Comparator.comparing(VivaSession::getCreatedAt).reversed())
                .map(s -> mapSession(s, getQuestionsInternal(s.getSessionId())))
                .toList();
    }

    @Transactional(readOnly = true)
    public VivaSessionResponse getSession(String sessionId) {
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());
        List<VivaQuestionResponse> questions = getQuestionsInternal(sessionId);
        return mapSession(session, questions);
    }

    @Transactional
    public VivaSessionResponse startSession(String sessionId) {
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());

        if (session.getStatus() != SessionStatus.CREATED) {
            throw new InvalidSessionStateException("Cannot start session in status: " + session.getStatus());
        }

        session.startSession();
        session = sessionRepository.save(session);
        log.info("Session started: {}", sessionId);

        eventPublisher.publish(new com.airouteviva.websocket.VivaWebSocketEvent(
                com.airouteviva.websocket.WebSocketEventType.AI_REQUEST_STARTED,
                sessionId,
                null,
                "Viva session started: " + sessionId
        ));

        return mapSession(session, getQuestions(sessionId));
    }

    @Transactional
    public VivaSessionResponse completeSession(String sessionId) {
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());

        if (session.getStatus() != SessionStatus.ACTIVE) {
            throw new InvalidSessionStateException("Cannot complete session in status: " + session.getStatus());
        }

        session.completeSession();
        session = sessionRepository.save(session);
        log.info("Session completed: {}", sessionId);

        eventPublisher.publishVivaCompleted(sessionId, "Viva session completed successfully");

        return mapSession(session, getQuestions(sessionId));
    }

    /**
     * Deletes a viva session and all dependent records (questions, answers, evaluations,
     * communication metrics, proctoring events, evidence rows/files, AI requests,
     * routing decisions, resource snapshots, and generated reports).
     */
    @Transactional
    public void deleteSession(String sessionId) {
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));

        List<VivaQuestion> questions = questionRepository.findBySessionIdOrderByOrderNumberAsc(sessionId);
        List<String> questionIds = questions.stream().map(VivaQuestion::getQuestionId).toList();
        if (!questionIds.isEmpty()) {
            List<VivaAnswer> answers = answerRepository.findByQuestionIdIn(questionIds);
            List<String> answerIds = answers.stream().map(VivaAnswer::getAnswerId).toList();
            if (!answerIds.isEmpty()) {
                List<AnswerEvaluation> evaluations = evaluationRepository.findByAnswerIdIn(answerIds);
                if (!evaluations.isEmpty()) {
                    evaluationRepository.deleteAll(evaluations);
                }
            }
            if (!answers.isEmpty()) {
                answerRepository.deleteAll(answers);
            }
            questionRepository.deleteAll(questions);
        }

        communicationMetricRepository.deleteBySessionId(sessionId);

        List<ProctoringEvent> proctoringEvents = proctoringEventRepository.findBySessionIdOrderByTimestampAsc(sessionId);
        if (!proctoringEvents.isEmpty()) {
            proctoringEventRepository.deleteAll(proctoringEvents);
        }

        List<Evidence> evidenceList = evidenceRepository.findBySessionIdOrderByTimestampAsc(sessionId);
        List<String> evidenceFilePaths = evidenceList.stream()
                .map(Evidence::getFilePath)
                .filter(p -> p != null && !p.isBlank())
                .toList();
        if (!evidenceList.isEmpty()) {
            evidenceRepository.deleteAll(evidenceList);
        }

        List<AIRequest> aiRequests = aiRequestRepository.findBySessionIdOrderByCreatedAtAsc(sessionId);
        List<String> requestIds = aiRequests.stream().map(AIRequest::getRequestId).toList();
        if (!requestIds.isEmpty()) {
            List<RoutingDecision> routingDecisions = routingDecisionRepository.findByRequestIdIn(requestIds);
            if (!routingDecisions.isEmpty()) {
                routingDecisionRepository.deleteAll(routingDecisions);
            }
            List<ResourceSnapshot> snapshots = resourceSnapshotRepository.findByRequestIdInOrderByTimestampAsc(requestIds);
            if (!snapshots.isEmpty()) {
                resourceSnapshotRepository.deleteAll(snapshots);
            }
            aiRequestRepository.deleteAll(aiRequests);
        }

        reportRepository.findBySessionId(sessionId).ifPresent(reportRepository::delete);

        sessionRepository.delete(session);
        sessionRepository.flush();

        deleteEvidenceFilesQuietly(sessionId, evidenceFilePaths);
        log.info("Deleted viva session and associated records: {}", sessionId);
    }

    private void deleteEvidenceFilesQuietly(String sessionId, List<String> filePaths) {
        Path baseDir = Paths.get(evidenceStoragePath).toAbsolutePath().normalize();
        for (String rawPath : filePaths) {
            try {
                Path target = Paths.get(rawPath).toAbsolutePath().normalize();
                if (target.startsWith(baseDir)) {
                    Files.deleteIfExists(target);
                }
            } catch (Exception ex) {
                log.warn("Failed to remove evidence file {} for session {}: {}", rawPath, sessionId, ex.getMessage());
            }
        }
        if (sessionId == null || !SAFE_SESSION_ID.matcher(sessionId).matches()) {
            return;
        }
        Path sessionDir = baseDir.resolve(sessionId).normalize();
        if (sessionDir.startsWith(baseDir) && Files.isDirectory(sessionDir)) {
            try (Stream<Path> walk = Files.walk(sessionDir)) {
                walk.sorted(Comparator.reverseOrder()).forEach(path -> {
                    try {
                        Files.deleteIfExists(path);
                    } catch (IOException ex) {
                        log.warn("Failed to clean evidence path {} for session {}: {}", path, sessionId, ex.getMessage());
                    }
                });
            } catch (IOException ex) {
                log.warn("Failed to traverse evidence directory for session {}: {}", sessionId, ex.getMessage());
            }
        }
    }

    @Transactional(readOnly = true)
    public List<VivaQuestionResponse> getQuestions(String sessionId) {
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());
        return getQuestionsInternal(sessionId);
    }

    private List<VivaQuestionResponse> getQuestionsInternal(String sessionId) {
        return questionRepository.findBySessionIdOrderByOrderNumberAsc(sessionId).stream()
                .map(this::mapQuestion)
                .toList();
    }

    /**
     * Multipart Audio Answer Submission Flow:
     * Validates uploaded audio, encodes bytes in memory (no arbitrary disk paths),
     * and delegates to submitAnswer() for STT -> Answer Evaluation -> Communication Analysis.
     */
    public VivaAnswerResponse submitAudioAnswer(
            String sessionId,
            String questionId,
            MultipartFile audio,
            String language,
            String referenceAnswer
    ) {
        return submitAudioAnswer(sessionId, questionId, audio, language, referenceAnswer, null);
    }

    public VivaAnswerResponse submitAudioAnswer(
            String sessionId,
            String questionId,
            MultipartFile audio,
            String language,
            String referenceAnswer,
            Long durationMs
    ) {
        byte[] audioBytes = validateAudioFile(audio);
        SubmitAnswerRequest request = new SubmitAnswerRequest();
        request.setQuestionId(questionId);
        request.setAudioBase64(Base64.getEncoder().encodeToString(audioBytes));
        request.setLanguage(language != null && !language.isBlank() ? language.trim() : "en");
        request.setReferenceAnswer(referenceAnswer);
        if (durationMs != null && durationMs > 0) {
            request.setDurationMs(durationMs);
        }
        return submitAnswer(sessionId, request);
    }

    /**
     * Live Audio Preview Transcription Flow:
     * Validates uploaded audio, routes SPEECH_TO_TEXT through Go Router -> Python Faster-Whisper,
     * publishes TRANSCRIPT_UPDATE over WebSocket, and returns transcript & metadata without grading/persisting an answer.
     */
    public Map<String, Object> transcribeAudioPreview(
            String sessionId,
            String questionId,
            MultipartFile audio,
            String language,
            Long durationMs
    ) {
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());
        if (session.getStatus() != SessionStatus.ACTIVE) {
            throw new InvalidSessionStateException("Audio transcription is only allowed during an ACTIVE session");
        }

        byte[] audioBytes = validateAudioFile(audio);
        String cleanAudioBase64 = Base64.getEncoder().encodeToString(audioBytes);
        String lang = language != null && !language.isBlank() ? language.trim() : "en";

        Map<String, Object> sttPayload = new HashMap<>();
        if (questionId != null && !questionId.isBlank()) {
            sttPayload.put("questionId", questionId.trim());
        }
        sttPayload.put("audioBase64", cleanAudioBase64);
        sttPayload.put("language", lang);
        if (durationMs != null && durationMs > 0) {
            sttPayload.put("durationMs", durationMs);
            sttPayload.put("audioDurationMs", durationMs);
        }

        AIOrchestrationResult sttResult = aiOrchestrationService.orchestrateAIRequest(
                sessionId,
                WorkloadType.SPEECH_TO_TEXT,
                Complexity.MEDIUM,
                Priority.HIGH,
                sttPayload
        );

        String transcript = "";
        double confidence = 0.0;
        Long resolvedDur = durationMs;
        String model = null;
        String device = null;
        String status = "COMPLETED";

        Object sttOut = sttResult.getExecutionOutput();
        if (sttOut instanceof SpeechTranscriptionResponse sttResp) {
            if (sttResp.getTranscript() != null) {
                transcript = sttResp.getTranscript();
            }
            confidence = sttResp.getConfidence();
            if (sttResp.getDurationMs() != null && sttResp.getDurationMs() > 0) {
                resolvedDur = sttResp.getDurationMs();
            }
            model = sttResp.getModel();
            device = sttResp.getDevice();
            if (sttResp.getStatus() != null) status = sttResp.getStatus();
        } else if (sttOut instanceof Map<?, ?> sttMap) {
            String mapTranscript = extractString(sttMap, "transcript", "text");
            if (mapTranscript != null) transcript = mapTranscript;
            Double mapConf = extractDouble(sttMap, "confidence");
            if (mapConf != null) confidence = mapConf;
            Long mapDur = extractLong(sttMap, "durationMs", "audioDurationMs");
            if (mapDur != null && mapDur > 0) resolvedDur = mapDur;
            model = extractString(sttMap, "model");
            device = extractString(sttMap, "device");
            String mapStatus = extractString(sttMap, "status");
            if (mapStatus != null) status = mapStatus;
        }

        String pathName = sttResult.getRoutingDecision().getSelectedPath().name();
        if (questionId != null && !questionId.isBlank() && !transcript.isBlank()) {
            eventPublisher.publishTranscriptUpdate(sessionId, questionId.trim(), transcript);
        }

        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("transcript", transcript);
        resp.put("confidence", confidence);
        resp.put("durationMs", resolvedDur != null ? resolvedDur : 0L);
        resp.put("language", lang);
        resp.put("model", model);
        resp.put("device", device);
        resp.put("routingPath", pathName);
        resp.put("status", status);
        return resp;
    }

    /**
     * Answer Submission Flow (Section 26):
     * 1. Validate session
     * 2. SPEECH_TO_TEXT AI workload if audio exists -> Go router -> Path -> Transcript
     * 3. ANSWER_EVALUATION AI workload -> Go router -> Path -> Evaluation
     * 4. COMMUNICATION_ANALYSIS AI workload -> Go router -> Path -> CommunicationMetric
     * 5. Persist and return
     */
    public VivaAnswerResponse submitAnswer(String sessionId, SubmitAnswerRequest request) {
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());

        if (session.getStatus() != SessionStatus.ACTIVE) {
            throw new InvalidSessionStateException("Answers can only be submitted during an ACTIVE session (current: " + session.getStatus() + ")");
        }

        VivaQuestion question = questionRepository.findByQuestionId(request.getQuestionId())
                .orElseThrow(() -> new ResourceNotFoundException("Question not found: " + request.getQuestionId()));

        if (!sessionId.equals(question.getSessionId())) {
            throw new ResourceNotFoundException("Question " + request.getQuestionId() + " does not belong to session " + sessionId);
        }

        String transcript = request.getTranscript();
        Long resolvedDurationMs = request.getDurationMs();
        String cleanAudioBase64 = stripDataUriPrefix(request.getAudioBase64());
        List<?> sttSegments = null;
        Integer sttPauseCount = null;
        Integer sttActiveSpeechMs = null;
        Integer sttLongestPauseMs = null;

        // 1. SPEECH_TO_TEXT routing when real audio is supplied
        if (cleanAudioBase64 != null && !cleanAudioBase64.isBlank()) {
            decodeAndValidateAudioBase64(cleanAudioBase64);
            Map<String, Object> sttPayload = new HashMap<>();
            sttPayload.put("questionId", question.getQuestionId());
            sttPayload.put("audioBase64", cleanAudioBase64);
            sttPayload.put("language", request.getLanguage() != null && !request.getLanguage().isBlank() ? request.getLanguage().trim() : "en");
            if (resolvedDurationMs != null && resolvedDurationMs > 0) {
                sttPayload.put("durationMs", resolvedDurationMs);
                sttPayload.put("audioDurationMs", resolvedDurationMs);
            }

            AIOrchestrationResult sttResult = aiOrchestrationService.orchestrateAIRequest(
                    sessionId,
                    WorkloadType.SPEECH_TO_TEXT,
                    Complexity.MEDIUM,
                    Priority.HIGH,
                    sttPayload
            );

            Object sttOut = sttResult.getExecutionOutput();
            if (sttOut instanceof SpeechTranscriptionResponse sttResp) {
                if (sttResp.getTranscript() != null && !sttResp.getTranscript().isBlank()) {
                    transcript = sttResp.getTranscript();
                }
                if ((resolvedDurationMs == null || resolvedDurationMs <= 0) && sttResp.getDurationMs() != null && sttResp.getDurationMs() > 0) {
                    resolvedDurationMs = sttResp.getDurationMs();
                }
                sttSegments = sttResp.getSegments();
                sttPauseCount = sttResp.getPauseCount();
                sttActiveSpeechMs = sttResp.getActiveSpeechMs();
                sttLongestPauseMs = sttResp.getLongestPauseMs();
            } else if (sttOut instanceof Map<?, ?> sttMap) {
                String mapTranscript = extractString(sttMap, "transcript", "text");
                if (mapTranscript != null && !mapTranscript.isBlank()) {
                    transcript = mapTranscript;
                }
                Long mapDur = extractLong(sttMap, "durationMs", "audioDurationMs");
                if ((resolvedDurationMs == null || resolvedDurationMs <= 0) && mapDur != null && mapDur > 0) {
                    resolvedDurationMs = mapDur;
                }
                if (sttMap.get("segments") instanceof List<?> segList) {
                    sttSegments = segList;
                }
                sttPauseCount = extractInteger(sttMap, "pauseCount");
                sttActiveSpeechMs = extractInteger(sttMap, "activeSpeechMs");
                sttLongestPauseMs = extractInteger(sttMap, "longestPauseMs");
            }
            if (transcript == null || transcript.isBlank()) {
                ExecutionPath sttPath = sttResult.getRoutingDecision().getSelectedPath();
                transcript = sttPath == ExecutionPath.OFFLINE_FALLBACK
                        ? "Speech processed via fallback path: OFFLINE_FALLBACK"
                        : "[No clear speech detected]";
            }
            eventPublisher.publishTranscriptUpdate(sessionId, question.getQuestionId(), transcript);
        }

        if (transcript == null || transcript.isBlank()) {
            transcript = "No answer provided";
        }

        // 2. Save VivaAnswer
        String answerId = request.getAnswerId() != null && !request.getAnswerId().isBlank()
                ? request.getAnswerId()
                : "ANS-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();

        VivaAnswer answer = new VivaAnswer(answerId, question.getQuestionId(), transcript, resolvedDurationMs);
        answer = answerRepository.save(answer);

        // 3. ANSWER_EVALUATION routing with optional reference answer
        String effectiveReference = (request.getReferenceAnswer() != null && !request.getReferenceAnswer().isBlank())
                ? request.getReferenceAnswer()
                : question.getReferenceAnswer();

        Map<String, Object> evalPayload = new HashMap<>();
        evalPayload.put("questionText", question.getQuestionText());
        evalPayload.put("studentAnswer", transcript);
        if (effectiveReference != null && !effectiveReference.isBlank()) {
            evalPayload.put("referenceAnswer", effectiveReference);
        }
        if (question.getEvaluationRubric() != null && !question.getEvaluationRubric().isBlank()) {
            evalPayload.put("rubric", question.getEvaluationRubric());
        }
        if (question.getMaxMarks() != null && question.getMaxMarks() > 0) {
            evalPayload.put("maxMarks", question.getMaxMarks());
        }

        AIOrchestrationResult evalResult = aiOrchestrationService.orchestrateAIRequest(
                sessionId,
                WorkloadType.ANSWER_EVALUATION,
                Complexity.HIGH,
                Priority.HIGH,
                evalPayload
        );

        Double score = 0.0;
        String evaluationText = "Answer evaluated via " + evalResult.getRoutingDecision().getSelectedPath();
        String feedbackText = "Evaluation recorded via " + evalResult.getRoutingDecision().getSelectedPath() + ".";

        Object evalOut = evalResult.getExecutionOutput();
        if (evalOut instanceof AnswerEvaluationResponse evalResp) {
            if (evalResp.getSemanticScore() != null) score = evalResp.getSemanticScore();
            if (evalResp.getEvaluation() != null) evaluationText = evalResp.getEvaluation();
            if (evalResp.getFeedback() != null) feedbackText = evalResp.getFeedback();
        } else if (evalOut instanceof Map<?, ?> evalMap) {
            Double mapScore = extractDouble(evalMap, "semanticScore", "score");
            if (mapScore != null) score = mapScore;
            String mapEval = extractString(evalMap, "evaluation");
            if (mapEval != null) evaluationText = mapEval;
            String mapFeedback = extractString(evalMap, "feedback", "status");
            if (mapFeedback != null) feedbackText = mapFeedback;
        }

        String evalId = "EVAL-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        AnswerEvaluation answerEvaluation = new AnswerEvaluation(evalId, answer.getAnswerId(), score, evaluationText, feedbackText);
        evaluationRepository.save(answerEvaluation);

        eventPublisher.publishAnswerEvaluation(sessionId, answer.getAnswerId(), answerEvaluation);

        // 4. COMMUNICATION_ANALYSIS routing with actual transcript and duration
        Map<String, Object> commMetricsResponse = null;
        if (!"No answer provided".equals(transcript)) {
            Map<String, Object> commPayload = new HashMap<>();
            commPayload.put("transcript", transcript);
            if (resolvedDurationMs != null && resolvedDurationMs > 0) {
                commPayload.put("speakingDurationMs", resolvedDurationMs);
                commPayload.put("durationMs", resolvedDurationMs);
            }
            if (sttSegments != null && !sttSegments.isEmpty()) {
                commPayload.put("segments", sttSegments);
            }
            if (sttPauseCount != null) {
                commPayload.put("pauseCount", sttPauseCount);
            }
            if (sttActiveSpeechMs != null) {
                commPayload.put("activeSpeechMs", sttActiveSpeechMs);
            }
            if (sttLongestPauseMs != null) {
                commPayload.put("longestPauseMs", sttLongestPauseMs);
            }
            if (request.getLanguage() != null && !request.getLanguage().isBlank()) {
                commPayload.put("language", request.getLanguage().trim());
            }

            AIOrchestrationResult commResult = aiOrchestrationService.orchestrateAIRequest(
                    sessionId,
                    WorkloadType.COMMUNICATION_ANALYSIS,
                    Complexity.LOW,
                    Priority.MEDIUM,
                    commPayload
            );

            if (commResult.getExecutionOutput() instanceof Map<?, ?> commMap) {
                commMetricsResponse = persistAndBuildCommunicationMetrics(sessionId, commMap);
            }
        }

        VivaAnswerResponse response = new VivaAnswerResponse(
                answer.getAnswerId(),
                question.getQuestionId(),
                answer.getTranscript(),
                answer.getDurationMs(),
                answer.getSubmittedAt()
        );
        response.setSemanticScore(score);
        response.setEvaluation(evaluationText);
        response.setFeedback(feedbackText);
        response.setEvaluationRoutingPath(evalResult.getRoutingDecision().getSelectedPath().name());
        response.setCommunicationMetrics(commMetricsResponse);

        return response;
    }

    /**
     * Generates a contextual follow-up question via Go Router -> Python Follow-Up service,
     * persists it as a FOLLOW_UP question in the session, and returns full provenance.
     */
    public FollowUpQuestionResponse generateFollowUp(String sessionId, GenerateFollowUpRequest request) {
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());

        if (session.getStatus() != SessionStatus.ACTIVE && session.getStatus() != SessionStatus.CREATED) {
            throw new InvalidSessionStateException("Follow-up questions cannot be generated for a " + session.getStatus() + " session");
        }

        List<VivaQuestion> existingQuestions = questionRepository.findBySessionIdOrderByOrderNumberAsc(sessionId);
        long followUpCount = existingQuestions.stream()
                .filter(q -> "FOLLOW_UP".equalsIgnoreCase(q.getQuestionType()))
                .count();
        if (session.getMaxFollowups() != null && followUpCount >= session.getMaxFollowups()) {
            throw new IllegalArgumentException(
                    "Configured follow-up limit reached (" + session.getMaxFollowups() + ") for session " + sessionId
            );
        }
        VivaQuestion anchorQuestion = null;
        if (request != null && request.getQuestionId() != null && !request.getQuestionId().isBlank()) {
            anchorQuestion = questionRepository.findByQuestionId(request.getQuestionId())
                    .orElseThrow(() -> new ResourceNotFoundException("Question not found: " + request.getQuestionId()));
        } else if (!existingQuestions.isEmpty()) {
            anchorQuestion = existingQuestions.get(existingQuestions.size() - 1);
        }

        String questionText = (request != null && request.getQuestionText() != null && !request.getQuestionText().isBlank())
                ? request.getQuestionText().trim()
                : (anchorQuestion != null ? anchorQuestion.getQuestionText() : "Explain a core concept in " + session.getTopic() + ".");

        String studentAnswer = (request != null && request.getStudentAnswer() != null && !request.getStudentAnswer().isBlank())
                ? request.getStudentAnswer().trim()
                : null;
        if (studentAnswer == null && anchorQuestion != null) {
            studentAnswer = answerRepository.findTopByQuestionIdOrderBySubmittedAtDesc(anchorQuestion.getQuestionId())
                    .map(VivaAnswer::getTranscript)
                    .orElse(null);
        }

        String topic = (request != null && request.getTopic() != null && !request.getTopic().isBlank())
                ? request.getTopic().trim()
                : session.getTopic();

        int nextOrder = existingQuestions.stream()
                .mapToInt(VivaQuestion::getOrderNumber)
                .max()
                .orElse(0) + 1;

        Map<String, Object> followupPayload = new HashMap<>();
        followupPayload.put("question", questionText);
        if (studentAnswer != null && !studentAnswer.isBlank()) {
            followupPayload.put("studentAnswer", studentAnswer);
        }
        if (anchorQuestion != null) {
            if (anchorQuestion.getReferenceAnswer() != null && !anchorQuestion.getReferenceAnswer().isBlank()) {
                followupPayload.put("referenceAnswer", anchorQuestion.getReferenceAnswer());
            }
            if (anchorQuestion.getEvaluationRubric() != null && !anchorQuestion.getEvaluationRubric().isBlank()) {
                followupPayload.put("rubric", anchorQuestion.getEvaluationRubric());
            }
        }
        List<String> previousFollowUps = existingQuestions.stream()
                .filter(q -> "FOLLOW_UP".equalsIgnoreCase(q.getQuestionType()))
                .map(VivaQuestion::getQuestionText)
                .toList();
        if (!previousFollowUps.isEmpty()) {
            followupPayload.put("previousFollowUps", previousFollowUps);
        }
        if (session.getMaxFollowups() != null) {
            followupPayload.put("maxFollowUps", session.getMaxFollowups());
        }
        followupPayload.put("topic", topic);
        followupPayload.put("orderNumber", nextOrder);
        if (request != null && request.getDepth() != null && !request.getDepth().isBlank()) {
            followupPayload.put("depth", request.getDepth().trim());
        }

        AIOrchestrationResult aiResult = aiOrchestrationService.orchestrateAIRequest(
                sessionId,
                WorkloadType.FOLLOW_UP_GENERATION,
                Complexity.MEDIUM,
                Priority.LOW,
                followupPayload
        );

        String generatedText = "Can you explain the trade-offs and edge cases of what you just described in " + topic + "?";
        String source = aiResult.getRoutingDecision().getSelectedPath().name();
        String model = null;
        String device = null;
        String fallbackReason = null;
        Double processingTimeMs = null;

        if (aiResult.getExecutionOutput() instanceof Map<?, ?> map) {
            String q = extractString(map, "question", "questionText");
            if (q != null && !q.isBlank()) {
                generatedText = q;
            }
            String s = extractString(map, "source");
            if (s != null && !s.isBlank()) {
                source = s;
            }
            model = extractString(map, "model");
            device = extractString(map, "device");
            fallbackReason = extractString(map, "fallbackReason");
            processingTimeMs = extractDouble(map, "processingTimeMs");
        }

        String followUpId = "Q-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
        VivaQuestion savedQuestion = new VivaQuestion(
                followUpId,
                sessionId,
                generatedText,
                nextOrder,
                "FOLLOW_UP"
        );
        savedQuestion = questionRepository.save(savedQuestion);

        FollowUpQuestionResponse resp = new FollowUpQuestionResponse(
                savedQuestion.getQuestionId(),
                savedQuestion.getSessionId(),
                savedQuestion.getQuestionText(),
                savedQuestion.getOrderNumber(),
                savedQuestion.getQuestionType(),
                savedQuestion.getCreatedAt()
        );
        resp.setSource(source);
        resp.setRoutingPath(aiResult.getRoutingDecision().getSelectedPath().name());
        resp.setModel(model);
        resp.setDevice(device);
        resp.setFallbackReason(fallbackReason);
        resp.setProcessingTimeMs(processingTimeMs);
        return resp;
    }

    @Transactional(readOnly = true)
    public List<VivaAnswerResponse> getAnswers(String sessionId) {
        VivaSession session = sessionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session not found: " + sessionId));
        SecurityUtils.assertStudentOwnsResource(session.getStudentId());
        List<VivaQuestion> questions = questionRepository.findBySessionIdOrderByOrderNumberAsc(sessionId);
        List<String> questionIds = questions.stream().map(VivaQuestion::getQuestionId).toList();
        List<VivaAnswer> answers = answerRepository.findByQuestionIdIn(questionIds);

        Map<String, Object> sessionCommMetrics = communicationMetricRepository.findBySessionId(sessionId)
                .map(m -> {
                    Map<String, Object> map = new HashMap<>();
                    map.put("speakingDurationMs", m.getSpeakingDurationMs());
                    map.put("wordCount", m.getWordCount());
                    map.put("wordsPerMinute", m.getWordsPerMinute());
                    map.put("fillerWordCount", m.getFillerWordCount());
                    map.put("pauseCount", m.getPauseCount());
                    return map;
                })
                .orElse(null);

        List<String> evalRequestIds = aiRequestRepository.findBySessionIdAndWorkloadType(sessionId, WorkloadType.ANSWER_EVALUATION)
                .stream()
                .map(AIRequest::getRequestId)
                .toList();
        List<String> evalPaths = evalRequestIds.isEmpty()
                ? List.of()
                : routingDecisionRepository.findByRequestIdIn(evalRequestIds).stream()
                        .map(rd -> rd.getSelectedPath() != null ? rd.getSelectedPath().name() : null)
                        .filter(java.util.Objects::nonNull)
                        .toList();

        List<VivaAnswerResponse> results = new ArrayList<>();
        for (int i = 0; i < answers.size(); i++) {
            VivaAnswer ans = answers.get(i);
            VivaAnswerResponse resp = new VivaAnswerResponse(
                    ans.getAnswerId(),
                    ans.getQuestionId(),
                    ans.getTranscript(),
                    ans.getDurationMs(),
                    ans.getSubmittedAt()
            );
            evaluationRepository.findByAnswerId(ans.getAnswerId()).ifPresent(eval -> {
                resp.setSemanticScore(eval.getSemanticScore());
                resp.setEvaluation(eval.getEvaluation());
                resp.setFeedback(eval.getFeedback());
            });
            if (i < evalPaths.size()) {
                resp.setEvaluationRoutingPath(evalPaths.get(i));
            } else if (!evalPaths.isEmpty()) {
                resp.setEvaluationRoutingPath(evalPaths.get(evalPaths.size() - 1));
            }
            if (sessionCommMetrics != null) {
                resp.setCommunicationMetrics(sessionCommMetrics);
            }
            results.add(resp);
        }
        return results;
    }

    private VivaSessionResponse mapSession(VivaSession session, List<VivaQuestionResponse> questions) {
        VivaSessionResponse resp = new VivaSessionResponse(
                session.getSessionId(),
                session.getStudentId(),
                session.getTopic(),
                session.getStatus(),
                session.getStartedAt(),
                session.getEndedAt(),
                session.getCreatedAt(),
                questions
        );
        resp.setTimeLimitMinutes(session.getTimeLimitMinutes());
        resp.setMaxQuestions(session.getMaxQuestions());
        resp.setMaxFollowups(session.getMaxFollowups());
        resp.setProctoringRequired(session.isProctoringRequired());
        return resp;
    }

    private VivaQuestionResponse mapQuestion(VivaQuestion question) {
        VivaQuestionResponse resp = new VivaQuestionResponse(
                question.getQuestionId(),
                question.getSessionId(),
                question.getQuestionText(),
                question.getOrderNumber(),
                question.getQuestionType(),
                question.getCreatedAt()
        );
        if (!SecurityUtils.isStudentSession()) {
            resp.setReferenceAnswer(question.getReferenceAnswer());
        }
        return resp;
    }

    private Map<String, Object> persistAndBuildCommunicationMetrics(String sessionId, Map<?, ?> commMap) {
        Long speakingDurationMs = extractLong(commMap, "speakingDurationMs");
        Integer wordCount = extractInteger(commMap, "wordCount");
        Double wordsPerMinute = extractDouble(commMap, "wordsPerMinute");
        Integer fillerWordCount = extractInteger(commMap, "fillerWordCount");
        Integer pauseCount = extractInteger(commMap, "pauseCount");

        Map<String, Object> metricsOut = new LinkedHashMap<>();
        commMap.forEach((k, v) -> {
            if (k != null && v != null) {
                metricsOut.put(String.valueOf(k), v);
            }
        });

        if (wordCount != null && speakingDurationMs != null) {
            int safeFiller = fillerWordCount != null ? fillerWordCount : 0;
            int safePause = pauseCount != null ? pauseCount : 0;
            double safeWpm = wordsPerMinute != null ? wordsPerMinute : 0.0;

            CommunicationMetric entity = communicationMetricRepository.findBySessionId(sessionId).orElse(null);
            if (entity == null) {
                entity = new CommunicationMetric(sessionId, speakingDurationMs, wordCount, safeWpm, safeFiller, safePause);
            } else {
                long totalDur = (entity.getSpeakingDurationMs() != null ? entity.getSpeakingDurationMs() : 0L) + speakingDurationMs;
                int totalWords = (entity.getWordCount() != null ? entity.getWordCount() : 0) + wordCount;
                int totalFiller = (entity.getFillerWordCount() != null ? entity.getFillerWordCount() : 0) + safeFiller;
                int totalPauses = (entity.getPauseCount() != null ? entity.getPauseCount() : 0) + safePause;
                double combinedWpm = totalDur > 0
                        ? Math.round((totalWords / (totalDur / 60000.0)) * 100.0) / 100.0
                        : safeWpm;
                entity.setSpeakingDurationMs(totalDur);
                entity.setWordCount(totalWords);
                entity.setWordsPerMinute(combinedWpm);
                entity.setFillerWordCount(totalFiller);
                entity.setPauseCount(totalPauses);
            }
            communicationMetricRepository.save(entity);
        }

        return metricsOut;
    }

    private byte[] validateAudioFile(MultipartFile audio) {
        if (audio == null || audio.isEmpty()) {
            throw new IllegalArgumentException("audio file must not be empty");
        }
        if (audio.getSize() > MAX_AUDIO_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "audio file exceeds 25 MB limit");
        }
        String contentType = audio.getContentType();
        if (contentType != null && !contentType.isBlank()) {
            String normalized = contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
            if (!ALLOWED_AUDIO_MIME_TYPES.contains(normalized)) {
                throw new IllegalArgumentException("Unsupported audio content type: " + normalized);
            }
        }
        String originalName = audio.getOriginalFilename();
        if (originalName != null && !originalName.isBlank()) {
            String lower = originalName.toLowerCase(Locale.ROOT);
            boolean validExt = lower.endsWith(".wav") || lower.endsWith(".mp3") || lower.endsWith(".m4a")
                    || lower.endsWith(".ogg") || lower.endsWith(".flac") || lower.endsWith(".webm");
            if (!validExt) {
                throw new IllegalArgumentException("Unsupported audio file extension");
            }
        }
        try {
            byte[] bytes = audio.getBytes();
            if (bytes.length == 0) {
                throw new IllegalArgumentException("audio file is empty");
            }
            if (bytes.length > MAX_AUDIO_BYTES) {
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "audio file exceeds 25 MB limit");
            }
            return bytes;
        } catch (IOException ex) {
            throw new IllegalArgumentException("Could not read uploaded audio file");
        }
    }

    private String stripDataUriPrefix(String raw) {
        if (raw == null) return null;
        String trimmed = raw.trim();
        if (trimmed.startsWith("data:") && trimmed.contains(",")) {
            return trimmed.substring(trimmed.indexOf(',') + 1).trim();
        }
        return trimmed;
    }

    private void decodeAndValidateAudioBase64(String cleanBase64) {
        byte[] decoded;
        try {
            decoded = Base64.getDecoder().decode(cleanBase64);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Invalid base64 encoding for audioBase64");
        }
        if (decoded.length == 0) {
            throw new IllegalArgumentException("audioBase64 decoded to 0 bytes");
        }
        if (decoded.length > MAX_AUDIO_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "audioBase64 exceeds 25 MB limit");
        }
    }

    private String extractString(Map<?, ?> map, String... keys) {
        for (String key : keys) {
            Object val = map.get(key);
            if (val != null) {
                String s = String.valueOf(val).trim();
                if (!s.isEmpty()) return s;
            }
        }
        return null;
    }

    private Long extractLong(Map<?, ?> map, String... keys) {
        for (String key : keys) {
            Object val = map.get(key);
            if (val instanceof Number n) return n.longValue();
            if (val != null) {
                try {
                    return Long.parseLong(String.valueOf(val).trim());
                } catch (NumberFormatException ignored) {
                }
            }
        }
        return null;
    }

    private Integer extractInteger(Map<?, ?> map, String... keys) {
        for (String key : keys) {
            Object val = map.get(key);
            if (val instanceof Number n) return n.intValue();
            if (val != null) {
                try {
                    return Integer.parseInt(String.valueOf(val).trim());
                } catch (NumberFormatException ignored) {
                }
            }
        }
        return null;
    }

    private Double extractDouble(Map<?, ?> map, String... keys) {
        for (String key : keys) {
            Object val = map.get(key);
            if (val instanceof Number n) return n.doubleValue();
            if (val != null) {
                try {
                    return Double.parseDouble(String.valueOf(val).trim());
                } catch (NumberFormatException ignored) {
                }
            }
        }
        return null;
    }
}
