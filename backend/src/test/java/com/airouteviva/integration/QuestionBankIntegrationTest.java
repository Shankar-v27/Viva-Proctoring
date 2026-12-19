package com.airouteviva.integration;

import com.airouteviva.client.GoRouterClient;
import com.airouteviva.client.dto.GoResourceState;
import com.airouteviva.client.dto.GoRouteRequest;
import com.airouteviva.client.dto.GoRouteResponse;
import com.airouteviva.client.python.PythonAIClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class QuestionBankIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockBean
    private GoRouterClient goRouterClient;

    @MockBean
    private PythonAIClient pythonAIClient;

    private String teacherToken;
    private String studentToken;

    @BeforeEach
    void setup() throws Exception {
        teacherToken = login("/api/auth/management/login", "teacher", "Teacher@123");
        studentToken = login("/api/auth/student/login", "STU-101", "Student@123");

        GoResourceState rs = new GoResourceState();
        rs.setCpuUsage(22.0);
        rs.setRamUsage(45.0);
        rs.setRamAvailableMb(4000L);
        rs.setGpuAvailable(false);
        rs.setNetworkStatus("GOOD");
        rs.setLatencyMs(15.0);

        when(goRouterClient.routeRequest(any(GoRouteRequest.class))).thenAnswer(inv -> {
            GoRouteRequest req = inv.getArgument(0);
            GoRouteResponse resp = new GoRouteResponse();
            resp.setRequestId("REQ-QB-1");
            resp.setLatencyMs(8.0);
            resp.setEstimatedCost(0.0);
            resp.setResourceState(rs);
            resp.setCacheHit(false);
            if (req.getPayload() instanceof Map<?, ?> map && "CLOUD_API".equals(map.get("requestedPath"))) {
                resp.setSelectedPath("LOCAL_MODEL");
                resp.setReasoning("Cloud unavailable: No approved free-tier cloud API key configured");
                resp.setInfeasiblePaths(Map.of("CLOUD_API", "No approved free-tier cloud API key configured"));
            } else {
                resp.setSelectedPath("LOCAL_MODEL");
                resp.setReasoning("Selected LOCAL_MODEL for local Ollama question generation");
            }
            return resp;
        });
    }

    private String login(String endpoint, String user, String pass) throws Exception {
        MvcResult res = mockMvc.perform(post(endpoint)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"" + user + "\",\"password\":\"" + pass + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("token").asText();
    }

    @Test
    void studentCannotAccessQuestionBankEndpoints() throws Exception {
        mockMvc.perform(get("/api/question-bank/questions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/question-bank/questions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subject\":\"OS\",\"topic\":\"Paging\",\"questionText\":\"Q?\",\"expectedAnswer\":\"A\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void pdfUploadExtractionAndLocalOllamaGenerationLifecycle() throws Exception {
        // 1. Reject non-PDF payload
        MockMultipartFile invalidFile = new MockMultipartFile(
                "file", "notes.txt", "text/plain", "not a pdf".getBytes(StandardCharsets.UTF_8)
        );
        mockMvc.perform(multipart("/api/question-bank/pdfs")
                        .file(invalidFile)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken))
                .andExpect(status().isBadRequest());

        // 2. Valid PDF upload + local extraction
        when(pythonAIClient.extractPdf(anyString(), any(), anyString())).thenReturn(Map.of(
                "status", "EXTRACTED",
                "extractionMethod", "PYMUPDF",
                "pageCount", 2,
                "scannedPdf", false,
                "extractedText", "Deadlock occurs when mutual exclusion, hold and wait, no preemption, and circular wait hold."
        ));

        byte[] fakePdf = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF".getBytes(StandardCharsets.US_ASCII);
        MockMultipartFile validPdf = new MockMultipartFile(
                "file", "deadlocks.pdf", "application/pdf", fakePdf
        );

        MvcResult pdfRes = mockMvc.perform(multipart("/api/question-bank/pdfs")
                        .file(validPdf)
                        .param("subject", "Operating Systems")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("EXTRACTED"))
                .andExpect(jsonPath("$.extractionMethod").value("PYMUPDF"))
                .andReturn();
        String docId = objectMapper.readTree(pdfRes.getResponse().getContentAsString()).get("docId").asText();

        // 3. CLOUD_API fails honestly when no API key is configured
        mockMvc.perform(post("/api/question-bank/generate")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subject\":\"Operating Systems\",\"topic\":\"Deadlocks\",\"sourceType\":\"PDF_DOCUMENT\",\"sourceDocumentId\":\"" + docId + "\",\"executionMode\":\"CLOUD_API\",\"count\":1}"))
                .andExpect(status().isServiceUnavailable());

        // 4. LOCAL_MODEL retry generates DRAFT question from extracted PDF text
        when(pythonAIClient.generateQuestionsLocal(anyString(), any())).thenReturn(Map.of(
                "status", "SUCCESS",
                "provider", "OLLAMA",
                "executionPath", "LOCAL_MODEL",
                "model", "qwen2.5:1.5b",
                "questions", List.of(Map.of(
                        "questionText", "State the four Coffman conditions required for deadlock.",
                        "expectedAnswer", "Mutual exclusion, hold and wait, no preemption, circular wait.",
                        "evaluationRubric", "1 mark per condition + explanation.",
                        "difficulty", "MEDIUM",
                        "questionFormat", "CONCEPTUAL",
                        "maxMarks", 10.0
                ))
        ));

        MvcResult genRes = mockMvc.perform(post("/api/question-bank/generate")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subject\":\"Operating Systems\",\"topic\":\"Deadlocks\",\"sourceType\":\"PDF_DOCUMENT\",\"sourceDocumentId\":\"" + docId + "\",\"executionMode\":\"LOCAL_MODEL\",\"count\":1}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.selectedPath").value("LOCAL_MODEL"))
                .andExpect(jsonPath("$.questions[0].status").value("DRAFT"))
                .andReturn();

        JsonNode genJson = objectMapper.readTree(genRes.getResponse().getContentAsString());
        String draftQuestionId = genJson.get("questions").get(0).get("questionId").asText();

        // 5. Draft question cannot be assigned to Viva session until approved
        mockMvc.perform(post("/api/viva/sessions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studentId\":\"STU-101\",\"topic\":\"Deadlocks\",\"questionBankIds\":[\"" + draftQuestionId + "\"]}"))
                .andExpect(status().isUnprocessableEntity());

        // 6. Approve question, then assign to Viva session
        mockMvc.perform(post("/api/question-bank/questions/" + draftQuestionId + "/approve")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("APPROVED"));

        mockMvc.perform(post("/api/viva/sessions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studentId\":\"STU-101\",\"topic\":\"Deadlocks\",\"questionBankIds\":[\"" + draftQuestionId + "\"]}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.questions[0].questionText").value("State the four Coffman conditions required for deadlock."));
    }

    @Test
    void manualAndPdfImportWorkWithoutMandatoryExpectedAnswer() throws Exception {
        mockMvc.perform(post("/api/question-bank/questions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subject\":\"OS\",\"topic\":\"Threads\",\"questionText\":\"What is a context switch?\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.questionText").value("What is a context switch?"))
                .andExpect(jsonPath("$.expectedAnswer").doesNotExist());

        when(pythonAIClient.extractPdf(anyString(), any(), anyString())).thenReturn(Map.of(
                "status", "EXTRACTED",
                "extractionMethod", "PYMUPDF",
                "pageCount", 1,
                "scannedPdf", false,
                "extractedText", "1. What is virtual memory?\n2. Explain thrashing in paging systems."
        ));

        byte[] fakePdf = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF".getBytes(StandardCharsets.US_ASCII);
        MockMultipartFile qPdf = new MockMultipartFile("file", "questions-only.pdf", "application/pdf", fakePdf);
        MvcResult pdfRes = mockMvc.perform(multipart("/api/question-bank/pdfs")
                        .file(qPdf)
                        .param("subject", "Operating Systems")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken))
                .andExpect(status().isCreated())
                .andReturn();
        String docId = objectMapper.readTree(pdfRes.getResponse().getContentAsString()).get("docId").asText();

        mockMvc.perform(post("/api/question-bank/pdfs/" + docId + "/import")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + teacherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"autoApprove\":true}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.importedCount").value(2))
                .andExpect(jsonPath("$.questions[0].expectedAnswer").doesNotExist())
                .andExpect(jsonPath("$.questions[0].status").value("APPROVED"));
    }
}
