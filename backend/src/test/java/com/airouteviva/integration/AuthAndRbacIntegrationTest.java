package com.airouteviva.integration;

import com.airouteviva.dto.request.CreateQuestionRequest;
import com.airouteviva.dto.request.CreateSessionRequest;
import com.airouteviva.dto.request.CreateStudentRequest;
import com.airouteviva.entity.QuestionBankDocument;
import com.airouteviva.entity.enums.DocumentStatus;
import com.airouteviva.repository.QuestionBankDocumentRepository;
import com.airouteviva.service.StudentService;
import com.airouteviva.service.VivaSessionService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AuthAndRbacIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private StudentService studentService;

    @Autowired
    private VivaSessionService sessionService;

    @Autowired
    private QuestionBankDocumentRepository questionBankDocumentRepository;

    private String loginAndExtractToken(String endpoint, String username, String password) throws Exception {
        MvcResult result = mockMvc.perform(post(endpoint)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"" + username + "\",\"password\":\"" + password + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andReturn();
        JsonNode root = objectMapper.readTree(result.getResponse().getContentAsString());
        return root.get("token").asText();
    }

    @Test
    void managementAndStudentLoginEnforcePortalSeparation() throws Exception {
        // Admin & Teacher succeed on management login
        String adminToken = loginAndExtractToken("/api/auth/management/login", "admin", "Admin@123");
        String teacherToken = loginAndExtractToken("/api/auth/management/login", "teacher", "Teacher@123");
        assertNotNull(adminToken);
        assertNotNull(teacherToken);

        // Student succeeds on student login
        String studentToken = loginAndExtractToken("/api/auth/student/login", "STU-101", "Student@123");
        assertNotNull(studentToken);

        // Student cannot log in via management login
        mockMvc.perform(post("/api/auth/management/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"STU-101\",\"password\":\"Student@123\"}"))
                .andExpect(status().isForbidden());

        // Teacher/Admin cannot log in via student login
        mockMvc.perform(post("/api/auth/student/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"teacher\",\"password\":\"Teacher@123\"}"))
                .andExpect(status().isForbidden());

        // Wrong password returns 401
        mockMvc.perform(post("/api/auth/student/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"STU-101\",\"password\":\"WrongPass\"}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void unauthenticatedRequestsRejectedWith401AndInvalidJwtRejected() throws Exception {
        mockMvc.perform(get("/api/students"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/viva/sessions/my"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/auth/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer invalid.jwt.token"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void rbacPreventsStudentFromManagementApisAndTeacherFromAdminApis() throws Exception {
        String adminToken = loginAndExtractToken("/api/auth/management/login", "admin", "Admin@123");
        String teacherToken = loginAndExtractToken("/api/auth/management/login", "teacher", "Teacher@123");
        String studentToken = loginAndExtractToken("/api/auth/student/login", "STU-101", "Student@123");

        // Admin can access /api/admin/users
        mockMvc.perform(get("/api/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk());

        // Teacher is forbidden from /api/admin/users
        mockMvc.perform(get("/api/admin/users")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken))
                .andExpect(status().isForbidden());

        // Teacher can list students and access routing dashboard
        mockMvc.perform(get("/api/students")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken))
                .andExpect(status().isOk());

        // Student is forbidden from management APIs
        mockMvc.perform(get("/api/students")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/students")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studentId\":\"STU-HACK\",\"name\":\"Hacker\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/routing/live/metrics")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/viva/sessions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studentId\":\"STU-101\",\"topic\":\"OS\",\"questions\":[]}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void studentOwnershipEnforcedAcrossSessionsAndRecords() throws Exception {
        CreateStudentRequest otherReq = new CreateStudentRequest("STU-OTHER-99", "Other Student");
        otherReq.setPassword("Other@123");
        studentService.createStudent(otherReq);

        var otherSession = sessionService.createSession(new CreateSessionRequest(
                "STU-OTHER-99",
                "Database Internals",
                List.of(new CreateQuestionRequest("What is B+Tree?", 1, "STANDARD", "Balanced tree index"))
        ));
        var ownSession = sessionService.createSession(new CreateSessionRequest(
                "STU-101",
                "Computer Networks",
                List.of(new CreateQuestionRequest("Explain TCP congestion control.", 1, "STANDARD", "AIMD slow start"))
        ));

        String stu101Token = loginAndExtractToken("/api/auth/student/login", "STU-101", "Student@123");

        // STU-101 can view own profile and own session (with referenceAnswer stripped!)
        mockMvc.perform(get("/api/students/STU-101")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.studentId").value("STU-101"));

        mockMvc.perform(get("/api/viva/sessions/my")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].sessionId").value(ownSession.getSessionId()));

        mockMvc.perform(get("/api/viva/sessions/" + ownSession.getSessionId())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.questions[0].referenceAnswer").doesNotExist());

        // STU-101 cannot view another student's profile or session
        mockMvc.perform(get("/api/students/STU-OTHER-99")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/viva/sessions/" + otherSession.getSessionId())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/viva/sessions/" + otherSession.getSessionId() + "/start")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token))
                .andExpect(status().isForbidden());

        // Student telemetry works on own session and is forbidden on other student's session
        mockMvc.perform(post("/api/proctoring/" + ownSession.getSessionId() + "/telemetry")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"cameraStatus\":\"granted\",\"micStatus\":\"granted\",\"currentQuestionIndex\":0,\"totalQuestions\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.telemetry").value(true));

        mockMvc.perform(post("/api/proctoring/" + otherSession.getSessionId() + "/telemetry")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"cameraStatus\":\"granted\"}"))
                .andExpect(status().isForbidden());

        // Create incident, verify default OPEN resolutionStatus, student cannot resolve (403), teacher resolves (200)
        String teacherToken = loginAndExtractToken("/api/auth/management/login", "teacher", "Teacher@123");
        MvcResult evtRes = mockMvc.perform(post("/api/proctoring/events")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sessionId\":\"" + ownSession.getSessionId() + "\",\"eventType\":\"MULTIPLE_FACE\",\"severity\":\"WARNING\",\"description\":\"Two people spotted\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.resolutionStatus").value("OPEN"))
                .andReturn();
        String eventId = objectMapper.readTree(evtRes.getResponse().getContentAsString()).get("eventId").asText();

        mockMvc.perform(patch("/api/proctoring/events/" + eventId + "/resolve")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"RESOLVED\",\"resolutionNote\":\"False trigger\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/proctoring/events/" + eventId + "/resolve")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"RESOLVED\",\"resolutionNote\":\"Verified background reflection\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resolutionStatus").value("RESOLVED"))
                .andExpect(jsonPath("$.resolvedBy").value("teacher"));

        // Attach local short video clip evidence to incident
        MockMultipartFile clipFile = new MockMultipartFile(
                "clip", "incident-snippet.webm", "video/webm", new byte[]{0x1A, 0x45, (byte) 0xDF, (byte) 0xA3, 0x01, 0x02}
        );
        MvcResult clipRes = mockMvc.perform(multipart("/api/proctoring/events/" + eventId + "/clip")
                        .file(clipFile)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + stu101Token))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.clipEvidenceId").isNotEmpty())
                .andExpect(jsonPath("$.clipEvidenceUrl").isNotEmpty())
                .andReturn();
        String clipId = objectMapper.readTree(clipRes.getResponse().getContentAsString()).get("clipEvidenceId").asText();

        mockMvc.perform(get("/api/proctoring/evidence/" + clipId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken))
                .andExpect(status().isOk());
    }

    @Test
    void directPdfQuestionImportAndQuestionLimitSessionCreation() throws Exception {
        String teacherToken = loginAndExtractToken("/api/auth/management/login", "teacher", "Teacher@123");

        QuestionBankDocument doc = new QuestionBankDocument();
        doc.setDocId("DOC-TEST100");
        doc.setOriginalFilename("os-100-questions.pdf");
        doc.setStoragePath("./data/evidence/question_bank_pdfs/DOC-TEST100.pdf");
        doc.setFileSizeBytes(2048L);
        doc.setSha256("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
        doc.setSubject("Operating Systems");
        doc.setStatus(DocumentStatus.EXTRACTED);
        doc.setExtractionMethod("PYMUPDF");
        doc.setPageCount(2);
        doc.setScannedPdf(false);
        doc.setExtractedText("""
                Page 1 of 2
                1. What is a process control block (PCB) in an operating system?
                Answer: A PCB stores process state, program counter, registers, and scheduling info.
                2. Explain the difference between paging and segmentation.
                3) What are the four necessary conditions for deadlock?
                Q4: How does virtual memory use page tables and the TLB?
                5. Explain thrashing and how working-set size prevents it.
                """);
        questionBankDocumentRepository.save(doc);

        mockMvc.perform(post("/api/question-bank/pdfs/DOC-TEST100/import")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subject\":\"Operating Systems\",\"autoApprove\":false}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.detectedCount").value(5))
                .andExpect(jsonPath("$.importedCount").value(5))
                .andExpect(jsonPath("$.autoApproved").value(false));

        mockMvc.perform(post("/api/question-bank/questions/approve-bulk")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sourceDocumentId\":\"DOC-TEST100\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approvedCount").value(5));

        mockMvc.perform(post("/api/viva/sessions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studentId\":\"STU-101\",\"topic\":\"OS Viva Pool\",\"sourceDocumentId\":\"DOC-TEST100\",\"maxQuestions\":3,\"randomizeFromBank\":false}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.questions.length()").value(3))
                .andExpect(jsonPath("$.maxQuestions").value(3));
    }
}
