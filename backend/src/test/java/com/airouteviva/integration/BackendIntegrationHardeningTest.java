package com.airouteviva.integration;

import com.airouteviva.adapter.ExecutionDispatcher;
import com.airouteviva.client.GoRouterClient;
import com.airouteviva.client.dto.GoResourceState;
import com.airouteviva.client.dto.GoRouteRequest;
import com.airouteviva.client.dto.GoRouteResponse;
import com.airouteviva.client.python.PythonAIClient;
import com.airouteviva.client.python.dto.AnswerEvaluationRequest;
import com.airouteviva.client.python.dto.AnswerEvaluationResponse;
import com.airouteviva.client.python.dto.SpeechTranscriptionRequest;
import com.airouteviva.client.python.dto.SpeechTranscriptionResponse;
import com.airouteviva.client.python.dto.VisionAnalysisRequest;
import com.airouteviva.client.python.dto.VisionAnalysisResponse;
import com.airouteviva.dto.request.CreateQuestionRequest;
import com.airouteviva.dto.request.CreateSessionRequest;
import com.airouteviva.dto.request.CreateStudentRequest;
import com.airouteviva.entity.CommunicationMetric;
import com.airouteviva.entity.Evidence;
import com.airouteviva.entity.VivaQuestion;
import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.WorkloadType;
import com.airouteviva.repository.AIRequestRepository;
import com.airouteviva.repository.CommunicationMetricRepository;
import com.airouteviva.repository.EvidenceRepository;
import com.airouteviva.repository.ProctoringEventRepository;
import com.airouteviva.repository.ResourceSnapshotRepository;
import com.airouteviva.repository.RoutingDecisionRepository;
import com.airouteviva.repository.VivaAnswerRepository;
import com.airouteviva.repository.VivaQuestionRepository;
import com.airouteviva.repository.VivaReportRepository;
import com.airouteviva.repository.VivaSessionRepository;
import com.airouteviva.service.StudentService;
import com.airouteviva.service.VivaReportService;
import com.airouteviva.service.VivaSessionService;
import com.airouteviva.websocket.VivaEventPublisher;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@WithMockUser(username = "admin", roles = {"ADMIN"})
class BackendIntegrationHardeningTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private StudentService studentService;

    @Autowired
    private VivaSessionService sessionService;

    @Autowired
    private ExecutionDispatcher executionDispatcher;

    @Autowired
    private EvidenceRepository evidenceRepository;

    @Autowired
    private CommunicationMetricRepository communicationMetricRepository;

    @Autowired
    private VivaQuestionRepository questionRepository;

    @Autowired
    private VivaSessionRepository sessionRepository;

    @Autowired
    private VivaAnswerRepository answerRepository;

    @Autowired
    private ProctoringEventRepository proctoringEventRepository;

    @Autowired
    private AIRequestRepository aiRequestRepository;

    @Autowired
    private RoutingDecisionRepository routingDecisionRepository;

    @Autowired
    private ResourceSnapshotRepository resourceSnapshotRepository;

    @Autowired
    private VivaReportRepository reportRepository;

    @Autowired
    private VivaReportService reportService;

    @MockBean
    private GoRouterClient goRouterClient;

    @MockBean
    private PythonAIClient pythonAIClient;

    @SpyBean
    private VivaEventPublisher eventPublisher;

    @BeforeEach
    void setupMocks() {
        GoResourceState resState = new GoResourceState();
        resState.setCpuUsage(20.0);
        resState.setRamUsage(40.0);
        resState.setRamAvailableMb(4200L);
        resState.setGpuAvailable(false);
        resState.setNetworkStatus("OFFLINE");
        resState.setLatencyMs(10.0);

        GoRouteResponse routeResp = new GoRouteResponse();
        routeResp.setRequestId("REQ-HARDEN-1");
        routeResp.setSelectedPath("LIGHTWEIGHT_LOCAL");
        routeResp.setReasoning("Lightweight local selected for CPU-only host");
        routeResp.setLatencyMs(12.0);
        routeResp.setEstimatedCost(0.0);
        routeResp.setResourceState(resState);
        routeResp.setCacheHit(false);

        when(goRouterClient.routeRequest(any(GoRouteRequest.class))).thenReturn(routeResp);
        when(goRouterClient.getCurrentResources()).thenReturn(resState);
    }

    @Test
    void testMultipartProctoringAnalyze_SendsRealImageAndProtectsFilename() throws Exception {
        String studentId = "STU-PROC-1";
        studentService.createStudent(new CreateStudentRequest(studentId, "Priya Sharma"));
        var session = sessionService.createSession(new CreateSessionRequest(
                studentId, "Computer Vision",
                List.of(new CreateQuestionRequest("What is convolution?", 1, "STANDARD", "Convolution applies learnable kernels over inputs."))
        ));
        sessionService.startSession(session.getSessionId());

        byte[] fakePng = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x01, 0x02};
        String expectedBase64 = Base64.getEncoder().encodeToString(fakePng);

        VisionAnalysisResponse visionResp = new VisionAnalysisResponse(true, 1, List.of(), 0.94, "SUCCESS");
        visionResp.setFacesDetected(1);
        visionResp.setMultipleFaces(false);
        visionResp.setFacePresent(true);
        visionResp.setMethod("local_face_comparison");
        when(pythonAIClient.analyzeVision(any(), any())).thenReturn(visionResp);

        MockMultipartFile imageFile = new MockMultipartFile(
                "image", "../../etc/passwd.png", "image/png", fakePng
        );
        MockMultipartFile refFile = new MockMultipartFile(
                "referenceImage", "ref.png", "image/png", fakePng
        );

        mockMvc.perform(multipart("/api/proctoring/analyze")
                        .file(imageFile)
                        .file(refFile)
                        .param("sessionId", session.getSessionId())
                        .param("eventType", "IDENTITY_VERIFIED")
                        .param("severity", "INFO")
                        .param("description", "Candidate identity check"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.eventType").value("IDENTITY_VERIFIED"))
                .andExpect(jsonPath("$.routingPath").value("LIGHTWEIGHT_LOCAL"))
                .andExpect(jsonPath("$.visionAnalysis.verified").value(true));

        ArgumentCaptor<VisionAnalysisRequest> captor = ArgumentCaptor.forClass(VisionAnalysisRequest.class);
        verify(pythonAIClient, atLeastOnce()).analyzeVision(any(), captor.capture());
        assertEquals(expectedBase64, captor.getValue().getImageBase64());
        assertEquals(expectedBase64, captor.getValue().getReferenceImageBase64());
        assertEquals(studentId, captor.getValue().getCandidateId());

        List<Evidence> savedEvidence = evidenceRepository.findBySessionIdOrderByTimestampAsc(session.getSessionId());
        assertFalse(savedEvidence.isEmpty());
        assertFalse(savedEvidence.get(0).getFileName().contains(".."));
        assertTrue(savedEvidence.get(0).getFileName().endsWith(".png"));
    }

    @Test
    void testMultipartProctoringAnalyze_RejectsUnsupportedFile() throws Exception {
        studentService.createStudent(new CreateStudentRequest("STU-PROC-ERR", "Rohan Verma"));
        var session = sessionService.createSession(new CreateSessionRequest("STU-PROC-ERR", "OS", List.of()));
        MockMultipartFile badFile = new MockMultipartFile(
                "image", "notes.txt", "text/plain", "not an image".getBytes(StandardCharsets.UTF_8)
        );

        mockMvc.perform(multipart("/api/proctoring/analyze")
                        .file(badFile)
                        .param("sessionId", session.getSessionId())
                        .param("eventType", "FACE_ABSENT"))
                .andExpect(status().isBadRequest());

        verify(pythonAIClient, never()).analyzeVision(any(), any());
    }

    @Test
    void testMultipartAudioAnswer_AndFollowUp_FullPipelinePersistence() throws Exception {
        String studentId = "STU-AUDIO-1";
        studentService.createStudent(new CreateStudentRequest(studentId, "Ananya Patel"));
        var session = sessionService.createSession(new CreateSessionRequest(
                studentId,
                "Operating Systems",
                List.of(new CreateQuestionRequest(
                        "What is virtual memory?",
                        1,
                        "STANDARD",
                        "Virtual memory maps virtual addresses to physical RAM frames using page tables."
                ))
        ));
        sessionService.startSession(session.getSessionId());
        String questionId = session.getQuestions().get(0).getQuestionId();

        byte[] fakeWav = new byte[]{0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45};
        String expectedAudioBase64 = Base64.getEncoder().encodeToString(fakeWav);

        SpeechTranscriptionResponse sttResp = new SpeechTranscriptionResponse(
                "Virtual memory abstracts physical RAM using page tables.", 0.92, 4200L
        );
        when(pythonAIClient.transcribeSpeech(any(), any())).thenReturn(sttResp);

        AnswerEvaluationResponse evalResp = new AnswerEvaluationResponse(86.5, "CORRECT", "Covers page tables.");
        when(pythonAIClient.evaluateAnswer(any(), any())).thenReturn(evalResp);

        when(pythonAIClient.analyzeCommunication(any(), any())).thenReturn(Map.of(
                "speakingDurationMs", 4200,
                "wordCount", 8,
                "wordsPerMinute", 114.29,
                "fillerWordCount", 0,
                "pauseCount", 1
        ));

        when(pythonAIClient.generateFollowUp(any(), any())).thenReturn(Map.of(
                "question", "How does a TLB reduce page table lookup overhead?",
                "source", "RULE_BASED_FALLBACK",
                "model", "rule_based_fallback",
                "device", "cpu",
                "processingTimeMs", 1.5
        ));

        MockMultipartFile audioFile = new MockMultipartFile("audio", "answer.wav", "audio/wav", fakeWav);

        mockMvc.perform(multipart("/api/viva/sessions/" + session.getSessionId() + "/answers/audio")
                        .file(audioFile)
                        .param("questionId", questionId)
                        .param("language", "en"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.transcript").value("Virtual memory abstracts physical RAM using page tables."))
                .andExpect(jsonPath("$.semanticScore").value(86.5))
                .andExpect(jsonPath("$.evaluation").value("CORRECT"))
                .andExpect(jsonPath("$.communicationMetrics.wordCount").value(8));

        ArgumentCaptor<SpeechTranscriptionRequest> sttCaptor = ArgumentCaptor.forClass(SpeechTranscriptionRequest.class);
        verify(pythonAIClient).transcribeSpeech(any(), sttCaptor.capture());
        assertEquals(expectedAudioBase64, sttCaptor.getValue().getAudioBase64());

        ArgumentCaptor<AnswerEvaluationRequest> evalCaptor = ArgumentCaptor.forClass(AnswerEvaluationRequest.class);
        verify(pythonAIClient).evaluateAnswer(any(), evalCaptor.capture());
        assertEquals("Virtual memory maps virtual addresses to physical RAM frames using page tables.", evalCaptor.getValue().getReferenceAnswer());

        ArgumentCaptor<Map<String, Object>> commCaptor = ArgumentCaptor.forClass(Map.class);
        verify(pythonAIClient).analyzeCommunication(any(), commCaptor.capture());
        assertEquals("Virtual memory abstracts physical RAM using page tables.", commCaptor.getValue().get("transcript"));
        assertEquals(4200L, ((Number) commCaptor.getValue().get("speakingDurationMs")).longValue());

        CommunicationMetric savedComm = communicationMetricRepository.findBySessionId(session.getSessionId()).orElse(null);
        assertNotNull(savedComm);
        assertEquals(8, savedComm.getWordCount());
        assertEquals(4200L, savedComm.getSpeakingDurationMs());

        mockMvc.perform(post("/api/viva/sessions/" + session.getSessionId() + "/followup")
                        .contentType("application/json")
                        .content("{\"questionId\":\"" + questionId + "\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.questionType").value("FOLLOW_UP"))
                .andExpect(jsonPath("$.source").value("RULE_BASED_FALLBACK"))
                .andExpect(jsonPath("$.questionText").value("How does a TLB reduce page table lookup overhead?"));

        List<VivaQuestion> questions = questionRepository.findBySessionIdOrderByOrderNumberAsc(session.getSessionId());
        assertEquals(2, questions.size());
        assertEquals("FOLLOW_UP", questions.get(1).getQuestionType());

        verify(eventPublisher, atLeastOnce()).publishResourceUpdate(eq(session.getSessionId()), any());
    }

    @Test
    @SuppressWarnings("unchecked")
    void testCacheAndOfflineFallbackExecutionAdapters() {
        Object cachedOut = executionDispatcher.dispatch(
                ExecutionPath.CACHE,
                WorkloadType.ANSWER_EVALUATION,
                Map.of("cachedOutput", Map.of("semanticScore", 91.0, "evaluation", "CORRECT"))
        );
        assertTrue(cachedOut instanceof Map);
        Map<String, Object> cachedMap = (Map<String, Object>) cachedOut;
        assertEquals(true, cachedMap.get("cached"));
        assertEquals(91.0, cachedMap.get("semanticScore"));
        verifyNoInteractions(pythonAIClient);

        Object fallbackOut = executionDispatcher.dispatch(
                ExecutionPath.OFFLINE_FALLBACK,
                WorkloadType.FOLLOW_UP_GENERATION,
                Map.of()
        );
        assertTrue(fallbackOut instanceof Map);
        Map<String, Object> fallbackMap = (Map<String, Object>) fallbackOut;
        assertEquals(true, fallbackMap.get("fallback"));
        assertEquals("OFFLINE_FALLBACK", fallbackMap.get("source"));
        assertEquals("COMPLETED_OFFLINE_FALLBACK", fallbackMap.get("status"));
    }

    @Test
    void testControlledErrorHandling_400_404_413_503() throws Exception {
        studentService.createStudent(new CreateStudentRequest("STU-ERR-CTRL", "Karan Kapoor"));
        var session = sessionService.createSession(new CreateSessionRequest(
                "STU-ERR-CTRL", "Distributed Systems",
                List.of(new CreateQuestionRequest("What is Paxos?", 1, "STANDARD"))
        ));
        sessionService.startSession(session.getSessionId());
        String questionId = session.getQuestions().get(0).getQuestionId();

        // 1. Oversized image > 10 MB -> 413 PAYLOAD_TOO_LARGE
        byte[] oversized = new byte[10 * 1024 * 1024 + 128];
        MockMultipartFile hugeImg = new MockMultipartFile("image", "huge.png", "image/png", oversized);
        mockMvc.perform(multipart("/api/proctoring/analyze")
                        .file(hugeImg)
                        .param("sessionId", session.getSessionId())
                        .param("eventType", "UNAUTHORIZED_OBJECT"))
                .andExpect(status().isPayloadTooLarge());

        // 2. Invalid audio file type -> 400 BAD_REQUEST
        MockMultipartFile badAudio = new MockMultipartFile("audio", "malware.exe", "application/octet-stream", new byte[]{1, 2, 3});
        mockMvc.perform(multipart("/api/viva/sessions/" + session.getSessionId() + "/answers/audio")
                        .file(badAudio)
                        .param("questionId", questionId))
                .andExpect(status().isBadRequest());

        // 3. Invalid session -> 404 NOT_FOUND
        byte[] validPng = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x01};
        MockMultipartFile pngFile = new MockMultipartFile("image", "frame.png", "image/png", validPng);
        mockMvc.perform(multipart("/api/proctoring/analyze")
                        .file(pngFile)
                        .param("sessionId", "SES-DOES-NOT-EXIST")
                        .param("eventType", "FACE_ABSENT"))
                .andExpect(status().isNotFound());

        // 4. Missing model in Python (503) -> 503 SERVICE_UNAVAILABLE (no fake AI result)
        doThrow(HttpServerErrorException.create(HttpStatus.SERVICE_UNAVAILABLE, "Service Unavailable", HttpHeaders.EMPTY,
                "{\"detail\":\"ONNX model unavailable\"}".getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8))
                .when(pythonAIClient).analyzeVision(any(), any());
        mockMvc.perform(multipart("/api/proctoring/analyze")
                        .file(pngFile)
                        .param("sessionId", session.getSessionId())
                        .param("eventType", "UNAUTHORIZED_OBJECT"))
                .andExpect(status().isServiceUnavailable());

        // 5. Python service unreachable -> 503 SERVICE_UNAVAILABLE
        doThrow(new ResourceAccessException("Connection refused"))
                .when(pythonAIClient).analyzeVision(any(), any());
        mockMvc.perform(multipart("/api/proctoring/analyze")
                        .file(pngFile)
                        .param("sessionId", session.getSessionId())
                        .param("eventType", "MULTIPLE_FACE"))
                .andExpect(status().isServiceUnavailable());
    }

    @Test
    void testDeleteSession_CleansUpAllLinkedRecordsAndEvidenceFiles() throws Exception {
        String studentId = "STU-DEL-1";
        studentService.createStudent(new CreateStudentRequest(studentId, "Rohan Verma"));
        var session = sessionService.createSession(new CreateSessionRequest(
                studentId, "Algorithms",
                List.of(new CreateQuestionRequest("Explain Dijkstra's algorithm.", 1, "STANDARD", "Greedy shortest paths on non-negative edges."))
        ));
        String sessionId = session.getSessionId();
        String questionId = session.getQuestions().get(0).getQuestionId();
        sessionService.startSession(sessionId);

        VisionAnalysisResponse visionResp = new VisionAnalysisResponse(true, 1, List.of(), 0.92, "SUCCESS");
        when(pythonAIClient.analyzeVision(any(), any())).thenReturn(visionResp);
        byte[] fakePng = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x01};
        MockMultipartFile imageFile = new MockMultipartFile("image", "frame.png", "image/png", fakePng);

        mockMvc.perform(multipart("/api/proctoring/analyze")
                        .file(imageFile)
                        .param("sessionId", sessionId)
                        .param("eventType", "FACE_ABSENT"))
                .andExpect(status().isCreated());

        List<Evidence> savedEvidence = evidenceRepository.findBySessionIdOrderByTimestampAsc(sessionId);
        assertEquals(1, savedEvidence.size());
        Path storedFile = Paths.get(savedEvidence.get(0).getFilePath());
        assertTrue(Files.exists(storedFile));

        when(pythonAIClient.evaluateAnswer(any(), any()))
                .thenReturn(new AnswerEvaluationResponse(82.0, "GOOD", "Covers greedy relaxation."));
        when(pythonAIClient.analyzeCommunication(any(), any()))
                .thenReturn(Map.of("speakingDurationMs", 3000, "wordCount", 6, "wordsPerMinute", 120.0, "fillerWordCount", 0, "pauseCount", 0));

        mockMvc.perform(post("/api/viva/sessions/" + sessionId + "/answers")
                        .contentType("application/json")
                        .content("{\"questionId\":\"" + questionId + "\",\"transcript\":\"Dijkstra picks nearest unvisited vertex greedily.\",\"durationMs\":3000}"))
                .andExpect(status().isCreated());

        sessionService.completeSession(sessionId);
        reportService.generateReport(sessionId);

        List<String> reqIds = aiRequestRepository.findBySessionIdOrderByCreatedAtAsc(sessionId).stream()
                .map(r -> r.getRequestId())
                .toList();
        assertFalse(reqIds.isEmpty());

        mockMvc.perform(delete("/api/viva/sessions/" + sessionId))
                .andExpect(status().isNoContent());

        assertFalse(sessionRepository.existsBySessionId(sessionId));
        assertTrue(questionRepository.findBySessionIdOrderByOrderNumberAsc(sessionId).isEmpty());
        assertTrue(answerRepository.findByQuestionIdIn(List.of(questionId)).isEmpty());
        assertTrue(communicationMetricRepository.findBySessionId(sessionId).isEmpty());
        assertTrue(proctoringEventRepository.findBySessionIdOrderByTimestampAsc(sessionId).isEmpty());
        assertTrue(evidenceRepository.findBySessionIdOrderByTimestampAsc(sessionId).isEmpty());
        assertTrue(aiRequestRepository.findBySessionIdOrderByCreatedAtAsc(sessionId).isEmpty());
        assertTrue(routingDecisionRepository.findByRequestIdIn(reqIds).isEmpty());
        assertTrue(resourceSnapshotRepository.findByRequestIdInOrderByTimestampAsc(reqIds).isEmpty());
        assertTrue(reportRepository.findBySessionId(sessionId).isEmpty());
        assertFalse(Files.exists(storedFile));

        // Missing session returns 404
        mockMvc.perform(delete("/api/viva/sessions/" + sessionId))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/viva/sessions/" + sessionId))
                .andExpect(status().isNotFound());
    }

    @Test
    void testFaceOccludedAndLookingAwayProctoringEventsPersistCleanly() throws Exception {
        String studentId = "STU-POSE-OCC";
        studentService.createStudent(new CreateStudentRequest(studentId, "Meera Nair"));
        var session = sessionService.createSession(new CreateSessionRequest(studentId, "Networks", List.of()));
        sessionService.startSession(session.getSessionId());

        MockMultipartFile frameFile = new MockMultipartFile(
                "image", "frame.jpg", "image/jpeg", new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0x00}
        );

        VisionAnalysisResponse occResp = new VisionAnalysisResponse(false, 1, List.of(), 0.88, "FACE_OCCLUDED");
        occResp.setFacePresent(true);
        occResp.setFaceOccluded(true);
        occResp.setOcclusionReason("LOWER_FACE_COVERED");
        when(pythonAIClient.analyzeVision(any(), any())).thenReturn(occResp);

        mockMvc.perform(multipart("/api/proctoring/analyze")
                        .file(frameFile)
                        .param("sessionId", session.getSessionId())
                        .param("eventType", "FACE_OCCLUDED"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.eventType").value("FACE_OCCLUDED"))
                .andExpect(jsonPath("$.severity").value("WARNING"));

        VisionAnalysisResponse awayResp = new VisionAnalysisResponse(false, 1, List.of(), 0.91, "LOOKING_AWAY");
        awayResp.setFacePresent(true);
        awayResp.setFaceOccluded(false);
        awayResp.setLookingAway(true);
        awayResp.setGazeDirection("RIGHT");
        when(pythonAIClient.analyzeVision(any(), any())).thenReturn(awayResp);

        mockMvc.perform(multipart("/api/proctoring/analyze")
                        .file(frameFile)
                        .param("sessionId", session.getSessionId())
                        .param("eventType", "LOOKING_AWAY"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.eventType").value("LOOKING_AWAY"))
                .andExpect(jsonPath("$.severity").value("WARNING"));

        var saved = proctoringEventRepository.findBySessionIdOrderByTimestampAsc(session.getSessionId());
        assertEquals(2, saved.size());
        assertEquals("FACE_OCCLUDED", saved.get(0).getEventType().name());
        assertEquals("LOOKING_AWAY", saved.get(1).getEventType().name());
    }
}
