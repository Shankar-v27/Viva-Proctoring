package com.airouteviva.service;

import com.airouteviva.client.GoRouterClient;
import com.airouteviva.client.python.PythonAIClient;
import com.airouteviva.dto.request.CreateQuestionBankItemRequest;
import com.airouteviva.dto.request.GenerateQuestionsRequest;
import com.airouteviva.dto.response.AIOrchestrationResult;
import com.airouteviva.dto.response.QuestionBankDocumentResponse;
import com.airouteviva.dto.response.QuestionBankItemResponse;
import com.airouteviva.dto.response.QuestionGenerationResponse;
import com.airouteviva.entity.QuestionBankDocument;
import com.airouteviva.entity.QuestionBankItem;
import com.airouteviva.entity.enums.*;
import com.airouteviva.exception.InvalidSessionStateException;
import com.airouteviva.exception.ResourceNotFoundException;
import com.airouteviva.repository.QuestionBankDocumentRepository;
import com.airouteviva.repository.QuestionBankItemRepository;
import com.airouteviva.security.SecurityUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class QuestionBankService {

    private static final Logger log = LoggerFactory.getLogger(QuestionBankService.class);
    private static final long MAX_PDF_BYTES = 25L * 1024 * 1024;
    private static final Pattern NUMBERED_Q_PATTERN = Pattern.compile(
            "^(?:Q(?:uestion)?\\s*[.#:-]?\\s*\\d+\\s*[).:\\-]|\\(?\\d{1,3}[).:\\-])\\s+(.+)$",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern STANDALONE_Q_NUMBER_PATTERN = Pattern.compile(
            "^(?:Q(?:uestion)?\\s*[.#:-]?\\s*)?(\\d{1,3})[).:\\-]?$",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern ANSWER_PREFIX_PATTERN = Pattern.compile(
            "^(?:Ans(?:wer)?|Expected(?:\\s+Answer)?|A|Key\\s*Points?|Solution)\\s*[:\\-]\\s*(.+)$",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern PAGE_NOISE_PATTERN = Pattern.compile(
            "^(?:page\\s+\\d+(?:\\s+of\\s+\\d+)?|\\d+\\s*/\\s*\\d+|[-_=]{3,})$",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern LEVEL_BANNER_PATTERN = Pattern.compile(
            "^(Beginner|Easy|Intermediate|Medium|Advanced|Hard)(?:\\s+Level)?\\b.*$",
            Pattern.CASE_INSENSITIVE
    );

    private final QuestionBankDocumentRepository documentRepository;
    private final QuestionBankItemRepository questionRepository;
    private final PythonAIClient pythonAIClient;
    private final CloudQuestionGenerationService cloudService;
    private final AIOrchestrationService aiOrchestrationService;
    private final GoRouterClient goRouterClient;
    private final String documentsUrl;
    private final String questionsUrl;
    private final String evidenceStoragePath;

    public QuestionBankService(
            QuestionBankDocumentRepository documentRepository,
            QuestionBankItemRepository questionRepository,
            PythonAIClient pythonAIClient,
            CloudQuestionGenerationService cloudService,
            AIOrchestrationService aiOrchestrationService,
            GoRouterClient goRouterClient,
            @Value("${app.python-ai.documents-url:http://localhost:8001/documents}") String documentsUrl,
            @Value("${app.python-ai.questions-url:http://localhost:8001/questions}") String questionsUrl,
            @Value("${app.evidence.storage-path:./data/evidence}") String evidenceStoragePath
    ) {
        this.documentRepository = documentRepository;
        this.questionRepository = questionRepository;
        this.pythonAIClient = pythonAIClient;
        this.cloudService = cloudService;
        this.aiOrchestrationService = aiOrchestrationService;
        this.goRouterClient = goRouterClient;
        this.documentsUrl = documentsUrl;
        this.questionsUrl = questionsUrl;
        this.evidenceStoragePath = evidenceStoragePath;
    }

    @Transactional
    public QuestionBankDocumentResponse uploadAndExtractPdf(MultipartFile file, String subject) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("PDF file is required");
        }
        if (file.getSize() > MAX_PDF_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "PDF exceeds 25 MB limit");
        }

        String originalName = file.getOriginalFilename() != null ? Paths.get(file.getOriginalFilename()).getFileName().toString() : "document.pdf";
        String contentType = file.getContentType() != null ? file.getContentType().toLowerCase(Locale.ROOT) : "";
        if (!originalName.toLowerCase(Locale.ROOT).endsWith(".pdf") && !contentType.contains("pdf")) {
            throw new IllegalArgumentException("Only PDF files are accepted");
        }

        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw new IllegalArgumentException("Unable to read uploaded PDF bytes");
        }

        // Verify actual %PDF- magic header
        String head = new String(bytes, 0, Math.min(bytes.length, 32), StandardCharsets.US_ASCII).trim();
        if (!head.startsWith("%PDF-")) {
            throw new IllegalArgumentException("Invalid PDF content: missing %PDF- header");
        }

        String docId = "DOC-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String safeFileName = docId + ".pdf";
        Path pdfDir = Paths.get(evidenceStoragePath, "question_bank_pdfs").toAbsolutePath().normalize();
        Path targetPath = pdfDir.resolve(safeFileName).normalize();
        if (!targetPath.startsWith(pdfDir)) {
            throw new IllegalArgumentException("Unsafe PDF storage path");
        }

        try {
            Files.createDirectories(pdfDir);
            Files.write(targetPath, bytes);
        } catch (IOException ex) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to store PDF locally");
        }

        QuestionBankDocument doc = new QuestionBankDocument();
        doc.setDocId(docId);
        doc.setOriginalFilename(originalName);
        doc.setStoragePath(targetPath.toString());
        doc.setFileSizeBytes((long) bytes.length);
        doc.setSha256(sha256Hex(bytes));
        doc.setSubject(subject != null && !subject.isBlank() ? subject.trim() : null);
        doc.setStatus(DocumentStatus.UPLOADED);
        doc.setUploadedBy(SecurityUtils.getCurrentUser().map(u -> u.getUsername()).orElse("management"));

        String pdfReqId = "PDF-" + docId;
        String pdfLeaseId = null;
        boolean pdfSuccess = false;
        long pdfStartNs = System.nanoTime();
        try {
            var acq = goRouterClient.acquireAdmission(new com.airouteviva.client.dto.GoAdmissionAcquireRequest(
                    pdfReqId,
                    "MGMT-PDF-UPLOAD",
                    "PDF_EXTRACTION",
                    "LOCAL_MODEL",
                    384.0,
                    15000L
            ));
            if (acq != null && !"ADMITTED".equalsIgnoreCase(acq.getStatus())) {
                throw new ResponseStatusException(
                        "DEFERRED".equalsIgnoreCase(acq.getStatus()) ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.SERVICE_UNAVAILABLE,
                        "PDF extraction " + acq.getStatus() + ": " + acq.getReason()
                );
            }
            if (acq != null) {
                pdfLeaseId = acq.getLeaseId();
            }

            Map<String, Object> extracted = pythonAIClient.extractPdf(documentsUrl, bytes, originalName);
            String extStatus = String.valueOf(extracted.getOrDefault("status", "FAILED"));
            doc.setExtractionMethod(strOrNull(extracted.get("extractionMethod")));
            doc.setPageCount(intOrNull(extracted.get("pageCount")));
            doc.setScannedPdf(Boolean.TRUE.equals(extracted.get("scannedPdf")));
            doc.setExtractedText(strOrNull(extracted.get("extractedText")));
            doc.setErrorMessage(strOrNull(extracted.get("errorMessage")));
            if ("OCR_EXTRACTED".equalsIgnoreCase(extStatus)) {
                doc.setStatus(DocumentStatus.OCR_EXTRACTED);
                pdfSuccess = true;
            } else if ("EXTRACTED".equalsIgnoreCase(extStatus)) {
                doc.setStatus(DocumentStatus.EXTRACTED);
                pdfSuccess = true;
            } else {
                doc.setStatus(DocumentStatus.FAILED);
            }
        } catch (ResponseStatusException rse) {
            throw rse;
        } catch (Exception ex) {
            log.warn("Local PDF extraction failed for {}: {}", docId, ex.getMessage());
            doc.setStatus(DocumentStatus.FAILED);
            doc.setExtractionMethod("NONE");
            doc.setErrorMessage("Local PDF extraction error: " + ex.getMessage());
        } finally {
            double pdfElapsedMs = Math.round(((System.nanoTime() - pdfStartNs) / 1_000_000.0) * 100.0) / 100.0;
            try {
                com.airouteviva.client.dto.GoExecutionFeedbackRequest fb = new com.airouteviva.client.dto.GoExecutionFeedbackRequest();
                fb.setRequestId(pdfReqId);
                fb.setWorkloadType("PDF_EXTRACTION");
                fb.setSelectedPath("LOCAL_MODEL");
                fb.setModelIdentifier("pymupdf-rapidocr");
                fb.setExecutionLatencyMs(pdfElapsedMs);
                fb.setExecutionSuccess(pdfSuccess);
                fb.setSessionReference("MGMT-PDF-UPLOAD");
                goRouterClient.sendExecutionFeedback(fb);
            } catch (Exception ignored) {
                // non-fatal best effort
            }
            if (pdfLeaseId != null && !pdfLeaseId.isBlank()) {
                goRouterClient.releaseAdmission(new com.airouteviva.client.dto.GoAdmissionReleaseRequest(pdfLeaseId, pdfReqId, pdfSuccess));
            }
        }

        doc = documentRepository.save(doc);
        return mapDocument(doc);
    }

    @Transactional(readOnly = true)
    public List<QuestionBankDocumentResponse> listDocuments() {
        return documentRepository.findAllByOrderByCreatedAtDesc().stream()
                .map(this::mapDocument)
                .toList();
    }

    @Transactional(readOnly = true)
    public QuestionBankDocumentResponse getDocument(String docId) {
        QuestionBankDocument doc = documentRepository.findByDocId(docId)
                .orElseThrow(() -> new ResourceNotFoundException("Question bank PDF not found: " + docId));
        return mapDocument(doc);
    }

    @Transactional
    public QuestionBankItemResponse createManualQuestion(CreateQuestionBankItemRequest req) {
        QuestionBankItem item = new QuestionBankItem();
        item.setQuestionId("QB-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
        item.setSubject(req.getSubject().trim());
        item.setTopic(req.getTopic().trim());
        item.setDifficulty(req.getDifficulty() != null ? req.getDifficulty() : QuestionDifficulty.MEDIUM);
        item.setQuestionFormat(req.getQuestionFormat() != null && !req.getQuestionFormat().isBlank()
                ? req.getQuestionFormat().trim().toUpperCase(Locale.ROOT)
                : "CONCEPTUAL");
        item.setQuestionText(req.getQuestionText().trim());
        item.setExpectedAnswer(strOrNull(req.getExpectedAnswer()));
        item.setMaxMarks(req.getMaxMarks() != null ? req.getMaxMarks() : 10.0);
        item.setEvaluationRubric(strOrNull(req.getEvaluationRubric()));
        item.setStatus(QuestionStatus.DRAFT);
        item.setSourceType("MANUAL");
        item.setSourceDocumentId(strOrNull(req.getSourceDocumentId()));
        item.setGenerationPath("MANUAL");
        item.setCreatedBy(SecurityUtils.getCurrentUser().map(u -> u.getUsername()).orElse("management"));
        return mapItem(questionRepository.save(item));
    }

    @Transactional
    public QuestionBankItemResponse updateQuestion(String questionId, CreateQuestionBankItemRequest req) {
        QuestionBankItem item = questionRepository.findByQuestionId(questionId)
                .orElseThrow(() -> new ResourceNotFoundException("Question not found: " + questionId));
        if (item.getStatus() == QuestionStatus.ARCHIVED) {
            throw new InvalidSessionStateException("Archived questions cannot be edited");
        }
        item.setSubject(req.getSubject().trim());
        item.setTopic(req.getTopic().trim());
        if (req.getDifficulty() != null) {
            item.setDifficulty(req.getDifficulty());
        }
        if (req.getQuestionFormat() != null && !req.getQuestionFormat().isBlank()) {
            item.setQuestionFormat(req.getQuestionFormat().trim().toUpperCase(Locale.ROOT));
        }
        item.setQuestionText(req.getQuestionText().trim());
        item.setExpectedAnswer(strOrNull(req.getExpectedAnswer()));
        if (req.getMaxMarks() != null) {
            item.setMaxMarks(req.getMaxMarks());
        }
        item.setEvaluationRubric(strOrNull(req.getEvaluationRubric()));
        return mapItem(questionRepository.save(item));
    }

    @Transactional
    public QuestionBankItemResponse approveQuestion(String questionId) {
        QuestionBankItem item = questionRepository.findByQuestionId(questionId)
                .orElseThrow(() -> new ResourceNotFoundException("Question not found: " + questionId));
        item.setStatus(QuestionStatus.APPROVED);
        item.setApprovedBy(SecurityUtils.getCurrentUser().map(u -> u.getUsername()).orElse("management"));
        return mapItem(questionRepository.save(item));
    }

    @Transactional
    public QuestionBankItemResponse archiveQuestion(String questionId) {
        QuestionBankItem item = questionRepository.findByQuestionId(questionId)
                .orElseThrow(() -> new ResourceNotFoundException("Question not found: " + questionId));
        item.setStatus(QuestionStatus.ARCHIVED);
        return mapItem(questionRepository.save(item));
    }

    @Transactional
    public void deleteDraftQuestion(String questionId) {
        QuestionBankItem item = questionRepository.findByQuestionId(questionId)
                .orElseThrow(() -> new ResourceNotFoundException("Question not found: " + questionId));
        if (item.getStatus() == QuestionStatus.APPROVED) {
            throw new InvalidSessionStateException("Approved questions cannot be deleted directly; archive them first");
        }
        questionRepository.delete(item);
    }

    @Transactional(readOnly = true)
    public List<QuestionBankItemResponse> listQuestions(
            String subject,
            String topic,
            QuestionDifficulty difficulty,
            QuestionStatus status,
            String sourceDocumentId,
            String query
    ) {
        String qLower = query != null && !query.isBlank() ? query.trim().toLowerCase(Locale.ROOT) : null;
        return questionRepository.findAllByOrderByCreatedAtDesc().stream()
                .filter(i -> subject == null || subject.isBlank() || i.getSubject().equalsIgnoreCase(subject.trim()))
                .filter(i -> topic == null || topic.isBlank() || i.getTopic().toLowerCase(Locale.ROOT).contains(topic.trim().toLowerCase(Locale.ROOT)))
                .filter(i -> difficulty == null || i.getDifficulty() == difficulty)
                .filter(i -> status == null || i.getStatus() == status)
                .filter(i -> sourceDocumentId == null || sourceDocumentId.isBlank() || sourceDocumentId.equals(i.getSourceDocumentId()))
                .filter(i -> qLower == null
                        || i.getQuestionText().toLowerCase(Locale.ROOT).contains(qLower)
                        || i.getTopic().toLowerCase(Locale.ROOT).contains(qLower)
                        || i.getSubject().toLowerCase(Locale.ROOT).contains(qLower))
                .map(this::mapItem)
                .toList();
    }

    public Map<String, Object> getAIStatus() {
        var cloud = cloudService.getAvailability();
        Map<String, Object> ollama = Map.of(
                "available", false,
                "reachable", false,
                "installedModels", List.of(),
                "mode", "DISABLED",
                "error", "Ollama disabled; using Groq Cloud API for Question Generation and local Python AI libraries for Viva"
        );
        Map<String, Object> goHealth = Map.of("status", "DOWN");
        try {
            goHealth = goRouterClient.getHealth();
        } catch (Exception ex) {
            goHealth = Map.of("status", "DOWN", "error", ex.getMessage());
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("cloud", Map.of(
                "configured", cloud.configured(),
                "provider", cloud.provider(),
                "model", cloud.model() != null ? cloud.model() : "",
                "reason", cloud.reason()
        ));
        res.put("ollama", ollama);
        res.put("goRouter", goHealth);
        return res;
    }

    @Transactional
    @SuppressWarnings("unchecked")
    public QuestionGenerationResponse generateQuestions(GenerateQuestionsRequest req) {
        String mode = req.getExecutionMode().trim().toUpperCase(Locale.ROOT);
        if (!"CLOUD_API".equals(mode) && !"LOCAL_MODEL".equals(mode)) {
            throw new IllegalArgumentException("executionMode must be CLOUD_API or LOCAL_MODEL");
        }

        String sourceType = req.getSourceType() != null ? req.getSourceType().trim().toUpperCase(Locale.ROOT) : "TOPIC";
        String sourceText = resolveSourceMaterial(req, sourceType);

        var cloudAvail = cloudService.getAvailability();

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("subject", req.getSubject().trim());
        payload.put("topic", req.getTopic().trim());
        payload.put("difficulty", req.getDifficulty() != null ? req.getDifficulty().name() : "MEDIUM");
        payload.put("count", req.getCount() != null ? req.getCount() : 3);
        payload.put("questionFormat", req.getQuestionFormat() != null ? req.getQuestionFormat().trim().toUpperCase(Locale.ROOT) : "CONCEPTUAL");
        payload.put("marksPerQuestion", req.getMarksPerQuestion() != null ? req.getMarksPerQuestion() : 10.0);
        if (req.getEvaluationRubric() != null && !req.getEvaluationRubric().isBlank()) {
            payload.put("evaluationRubric", req.getEvaluationRubric().trim());
        }
        if (sourceText != null && !sourceText.isBlank()) {
            payload.put("sourceText", sourceText);
        }
        payload.put("requestedPath", mode);
        payload.put("strictRequestedPath", mode);
        payload.put("cloudConfigured", cloudAvail.configured());
        payload.put("sourceType", sourceType);

        AIOrchestrationResult orch = aiOrchestrationService.orchestrateAIRequest(
                "MGMT-QGEN",
                WorkloadType.QUESTION_GENERATION,
                Complexity.HIGH,
                Priority.MEDIUM,
                payload
        );

        Map<String, Object> execOut = orch.getExecutionOutput() instanceof Map<?, ?> m
                ? (Map<String, Object>) m
                : Map.of();

        List<Map<String, Object>> generatedList = execOut.get("questions") instanceof List<?> rawList
                ? (List<Map<String, Object>>) rawList
                : List.of();

        if (generatedList.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "AI provider returned no generated questions");
        }

        String creator = SecurityUtils.getCurrentUser().map(u -> u.getUsername()).orElse("management");
        String selectedPath = orch.getRoutingDecision().getSelectedPath().name();
        String persistedSourceType = switch (sourceType) {
            case "PDF_DOCUMENT" -> "AI_PDF";
            case "EXISTING_BANK" -> "AI_EXISTING_BANK";
            default -> "AI_TOPIC";
        };

        List<QuestionBankItemResponse> savedResponses = new ArrayList<>();
        for (Map<String, Object> itemMap : generatedList) {
            String qText = strOrNull(itemMap.get("questionText"));
            String expAns = strOrNull(itemMap.get("expectedAnswer"));
            if (qText == null || expAns == null) continue;

            QuestionBankItem entity = new QuestionBankItem();
            entity.setQuestionId("QB-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
            entity.setSubject(req.getSubject().trim());
            entity.setTopic(req.getTopic().trim());
            entity.setDifficulty(req.getDifficulty() != null ? req.getDifficulty() : QuestionDifficulty.MEDIUM);
            entity.setQuestionFormat(strOrNull(itemMap.get("questionFormat")) != null
                    ? String.valueOf(itemMap.get("questionFormat"))
                    : "CONCEPTUAL");
            entity.setQuestionText(truncate(qText, 2048));
            entity.setExpectedAnswer(truncate(expAns, 4096));
            entity.setMaxMarks(doubleOrDefault(itemMap.get("maxMarks"), req.getMarksPerQuestion() != null ? req.getMarksPerQuestion() : 10.0));
            entity.setEvaluationRubric(truncate(strOrNull(itemMap.get("evaluationRubric")), 2048));
            entity.setStatus(QuestionStatus.DRAFT);
            entity.setSourceType(persistedSourceType);
            entity.setSourceDocumentId("PDF_DOCUMENT".equals(sourceType) ? strOrNull(req.getSourceDocumentId()) : null);
            entity.setGenerationPath(selectedPath);
            entity.setCreatedBy(creator);
            savedResponses.add(mapItem(questionRepository.save(entity)));
        }

        QuestionGenerationResponse resp = new QuestionGenerationResponse();
        resp.setRequestId(orch.getAiRequest().getRequestId());
        resp.setSelectedPath(selectedPath);
        resp.setReasoning(orch.getRoutingDecision().getReasoning());
        resp.setProvider(strOrNull(execOut.get("provider")));
        resp.setModel(strOrNull(execOut.get("model")));
        resp.setRoutingLatencyMs(orch.getRoutingLatencyMs());
        resp.setAiInferenceLatencyMs(orch.getAiInferenceLatencyMs());
        resp.setEstimatedCost(orch.getRoutingDecision().getEstimatedCost());
        resp.setQuestions(savedResponses);
        return resp;
    }

    /**
     * Deterministically parses existing viva questions directly from an extracted PDF
     * without invoking Ollama or external Cloud APIs.
     */
    @Transactional
    @SuppressWarnings("unchecked")
    public Map<String, Object> importQuestionsFromPdf(String docId, Map<String, Object> options) {
        QuestionBankDocument doc = documentRepository.findByDocId(docId.trim())
                .orElseThrow(() -> new ResourceNotFoundException("Uploaded PDF not found: " + docId));
        if (doc.getStatus() == DocumentStatus.FAILED || doc.getExtractedText() == null || doc.getExtractedText().isBlank()) {
            throw new InvalidSessionStateException(
                    "PDF document " + doc.getDocId() + " has no extracted text available for import"
            );
        }

        Map<String, Object> opts = options != null ? options : Map.of();
        String subject = strOrNull(opts.get("subject"));
        if (subject == null) {
            subject = doc.getSubject() != null && !doc.getSubject().isBlank() ? doc.getSubject() : "General";
        }
        String topic = strOrNull(opts.get("topic"));
        if (topic == null) {
            String baseName = doc.getOriginalFilename() != null ? doc.getOriginalFilename().replaceFirst("(?i)\\.pdf$", "") : doc.getDocId();
            topic = truncate(baseName, 200);
        }
        QuestionDifficulty difficulty = QuestionDifficulty.MEDIUM;
        String diffRaw = strOrNull(opts.get("difficulty"));
        if (diffRaw != null) {
            try {
                difficulty = QuestionDifficulty.valueOf(diffRaw.toUpperCase(Locale.ROOT));
            } catch (IllegalArgumentException ignored) {
                difficulty = QuestionDifficulty.MEDIUM;
            }
        }
        String format = strOrNull(opts.get("questionFormat"));
        format = format != null ? format.toUpperCase(Locale.ROOT) : "CONCEPTUAL";
        double marks = doubleOrDefault(opts.get("marksPerQuestion"), 10.0);
        if (marks <= 0) marks = 10.0;
        boolean autoApprove = !Boolean.FALSE.equals(opts.get("autoApprove"));
        Integer maxImportRaw = intOrNull(opts.get("maxImport"));
        int maxImport = (maxImportRaw != null && maxImportRaw > 0) ? Math.min(maxImportRaw, 500) : 500;
        String rubric = strOrNull(opts.get("evaluationRubric"));

        List<ParsedPdfQuestion> parsed = parseQuestionsDeterministically(doc.getExtractedText(), maxImport);
        if (parsed.isEmpty()) {
            throw new IllegalArgumentException(
                    "Could not detect numbered (1., Q1:) or '?'-ending questions in " + doc.getOriginalFilename()
                            + ". Inspect Preview text or add manually."
            );
        }

        Set<String> existingNorm = new HashSet<>();
        for (QuestionBankItem existing : questionRepository.findBySourceDocumentIdOrderByCreatedAtAsc(doc.getDocId())) {
            if (existing.getQuestionText() != null) {
                existingNorm.add(normalizeQuestionKey(existing.getQuestionText()));
            }
        }

        String actor = SecurityUtils.getCurrentUser().map(u -> u.getUsername()).orElse("management");
        List<QuestionBankItemResponse> saved = new ArrayList<>();
        int skippedDuplicates = 0;

        for (ParsedPdfQuestion pq : parsed) {
            String key = normalizeQuestionKey(pq.questionText());
            if (existingNorm.contains(key)) {
                skippedDuplicates++;
                continue;
            }
            existingNorm.add(key);

            String expectedAns = strOrNull(pq.answerText());
            String resolvedTopic = (opts.get("topic") == null && pq.sectionTopic() != null)
                    ? pq.sectionTopic()
                    : topic;
            QuestionDifficulty resolvedDiff = (diffRaw == null && pq.difficulty() != null)
                    ? pq.difficulty()
                    : difficulty;

            QuestionBankItem entity = new QuestionBankItem();
            entity.setQuestionId("QB-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
            entity.setSubject(truncate(subject, 128));
            entity.setTopic(truncate(resolvedTopic, 256));
            entity.setDifficulty(resolvedDiff);
            entity.setQuestionFormat(format);
            entity.setQuestionText(truncate(pq.questionText(), 2048));
            entity.setExpectedAnswer(expectedAns != null ? truncate(expectedAns, 4096) : null);
            entity.setMaxMarks(marks);
            entity.setEvaluationRubric(rubric != null ? truncate(rubric, 2048) : null);
            entity.setStatus(autoApprove ? QuestionStatus.APPROVED : QuestionStatus.DRAFT);
            entity.setSourceType("PDF_IMPORT");
            entity.setSourceDocumentId(doc.getDocId());
            entity.setGenerationPath("DIRECT_PDF_IMPORT");
            entity.setCreatedBy(actor);
            if (autoApprove) {
                entity.setApprovedBy(actor);
            }
            saved.add(mapItem(questionRepository.save(entity)));
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("docId", doc.getDocId());
        result.put("filename", doc.getOriginalFilename());
        result.put("detectedCount", parsed.size());
        result.put("importedCount", saved.size());
        result.put("skippedDuplicates", skippedDuplicates);
        result.put("autoApproved", autoApprove);
        result.put("questions", saved);
        return result;
    }

    @Transactional
    @SuppressWarnings("unchecked")
    public Map<String, Object> approveBulk(Map<String, Object> request) {
        Map<String, Object> body = request != null ? request : Map.of();
        String sourceDocId = strOrNull(body.get("sourceDocumentId"));
        boolean approveAllDrafts = Boolean.TRUE.equals(body.get("approveAllDrafts"));
        List<String> questionIds = body.get("questionIds") instanceof List<?> rawList
                ? rawList.stream().filter(Objects::nonNull).map(Object::toString).toList()
                : List.of();

        List<QuestionBankItem> targets;
        if (!questionIds.isEmpty()) {
            targets = questionRepository.findByQuestionIdIn(questionIds);
        } else if (sourceDocId != null) {
            targets = questionRepository.findBySourceDocumentIdOrderByCreatedAtAsc(sourceDocId);
        } else if (approveAllDrafts) {
            targets = questionRepository.findByStatusOrderByCreatedAtDesc(QuestionStatus.DRAFT);
        } else {
            throw new IllegalArgumentException("Specify questionIds, sourceDocumentId, or approveAllDrafts=true");
        }

        String actor = SecurityUtils.getCurrentUser().map(u -> u.getUsername()).orElse("management");
        List<QuestionBankItemResponse> approved = new ArrayList<>();
        for (QuestionBankItem item : targets) {
            if (item.getStatus() == QuestionStatus.DRAFT) {
                item.setStatus(QuestionStatus.APPROVED);
                item.setApprovedBy(actor);
                approved.add(mapItem(questionRepository.save(item)));
            }
        }
        return Map.of(
                "approvedCount", approved.size(),
                "questions", approved
        );
    }

    @Transactional
    @SuppressWarnings("unchecked")
    public Map<String, Object> enrichMissingAnswers(Map<String, Object> request) {
        Map<String, Object> body = request != null ? request : Map.of();
        String sourceDocId = strOrNull(body.get("sourceDocumentId"));
        Integer batchRaw = intOrNull(body.get("batchSize"));
        int batchSize = (batchRaw != null && batchRaw > 0) ? Math.min(batchRaw, 15) : 10;
        List<String> questionIds = body.get("questionIds") instanceof List<?> rawList
                ? rawList.stream().filter(Objects::nonNull).map(Object::toString).toList()
                : List.of();

        List<QuestionBankItem> candidates;
        if (!questionIds.isEmpty()) {
            candidates = questionRepository.findByQuestionIdIn(questionIds);
        } else if (sourceDocId != null) {
            candidates = questionRepository.findBySourceDocumentIdOrderByCreatedAtAsc(sourceDocId);
        } else {
            candidates = questionRepository.findAllByOrderByCreatedAtDesc();
        }

        List<QuestionBankItem> missing = candidates.stream()
                .filter(i -> i.getStatus() != QuestionStatus.ARCHIVED)
                .filter(i -> i.getExpectedAnswer() == null || i.getExpectedAnswer().isBlank())
                .toList();

        if (missing.isEmpty()) {
            Map<String, Object> emptyRes = new LinkedHashMap<>();
            emptyRes.put("enrichedCount", 0);
            emptyRes.put("remainingMissingCount", 0);
            emptyRes.put("selectedPath", "NONE");
            emptyRes.put("questions", List.of());
            return emptyRes;
        }

        List<QuestionBankItem> batch = missing.subList(0, Math.min(batchSize, missing.size()));
        var cloudAvail = cloudService.getAvailability();

        List<Map<String, Object>> promptItems = new ArrayList<>();
        Map<String, QuestionBankItem> batchMap = new LinkedHashMap<>();
        for (QuestionBankItem item : batch) {
            batchMap.put(item.getQuestionId(), item);
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("questionId", item.getQuestionId());
            entry.put("subject", item.getSubject());
            entry.put("topic", item.getTopic());
            entry.put("difficulty", item.getDifficulty() != null ? item.getDifficulty().name() : "MEDIUM");
            entry.put("questionText", item.getQuestionText());
            promptItems.add(entry);
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("task", "ENRICH_ANSWERS");
        payload.put("items", promptItems);
        payload.put("requestedPath", "CLOUD_API");
        payload.put("strictRequestedPath", "CLOUD_API");
        payload.put("cloudConfigured", cloudAvail.configured());
        payload.put("sourceType", sourceDocId != null ? "PDF_IMPORT" : "EXISTING_BANK");

        AIOrchestrationResult orch = aiOrchestrationService.orchestrateAIRequest(
                "MGMT-QGEN",
                WorkloadType.QUESTION_GENERATION,
                Complexity.MEDIUM,
                Priority.MEDIUM,
                payload
        );

        Map<String, Object> execOut = orch.getExecutionOutput() instanceof Map<?, ?> m
                ? (Map<String, Object>) m
                : Map.of();

        List<Map<String, Object>> answerList = execOut.get("answers") instanceof List<?> rawAns
                ? (List<Map<String, Object>>) rawAns
                : List.of();

        List<QuestionBankItemResponse> updated = new ArrayList<>();
        for (int i = 0; i < answerList.size(); i++) {
            Map<String, Object> ansMap = answerList.get(i);
            String qId = strOrNull(ansMap.get("questionId"));
            QuestionBankItem target = qId != null ? batchMap.get(qId) : null;
            if (target == null && answerList.size() == batch.size()) {
                target = batch.get(i);
            }
            if (target == null) continue;

            String expAns = strOrNull(ansMap.get("expectedAnswer"));
            if (expAns == null) continue;
            target.setExpectedAnswer(truncate(expAns, 4096));

            String rubric = strOrNull(ansMap.get("evaluationRubric"));
            if (rubric != null && (target.getEvaluationRubric() == null || target.getEvaluationRubric().isBlank())) {
                target.setEvaluationRubric(truncate(rubric, 2048));
            }
            updated.add(mapItem(questionRepository.save(target)));
        }

        int remaining = Math.max(0, missing.size() - updated.size());
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("enrichedCount", updated.size());
        res.put("remainingMissingCount", remaining);
        res.put("requestId", orch.getAiRequest().getRequestId());
        res.put("selectedPath", orch.getRoutingDecision().getSelectedPath().name());
        res.put("provider", strOrNull(execOut.get("provider")));
        res.put("model", strOrNull(execOut.get("model")));
        res.put("routingLatencyMs", orch.getRoutingLatencyMs());
        res.put("aiInferenceLatencyMs", orch.getAiInferenceLatencyMs());
        res.put("questions", updated);
        return res;
    }

    List<ParsedPdfQuestion> parseQuestionsDeterministically(String rawText, int maxImport) {
        String normalized = rawText.replace("\r\n", "\n").replace('\r', '\n');
        String[] lines = normalized.split("\n");

        // Pre-scan repeated running headers/footers (e.g., "SYSTEM DESIGN • 100-QUESTION PRACTICE BANK")
        Map<String, Integer> lineCounts = new HashMap<>();
        int zeroPaddedOrPrefixedStandalone = 0;
        for (String rawLine : lines) {
            String trimmed = rawLine.trim();
            if (!trimmed.isEmpty() && trimmed.length() <= 90) {
                lineCounts.merge(trimmed, 1, Integer::sum);
            }
            if (trimmed.matches("^(?:0\\d{1,2}|\\d{3}|Q(?:uestion)?\\s*[.#:-]?\\s*\\d{1,3}[).:\\-]?)$")) {
                zeroPaddedOrPrefixedStandalone++;
            }
        }
        boolean hasStandaloneMarkers = zeroPaddedOrPrefixedStandalone >= 3;

        List<ParsedPdfQuestion> out = new ArrayList<>();
        StringBuilder currentQ = null;
        StringBuilder currentA = null;
        boolean inAnswer = false;
        boolean awaitingQuestionAfterStandaloneNum = false;
        String activeTopic = null;
        QuestionDifficulty activeDifficulty = null;
        String currentQTopic = null;
        QuestionDifficulty currentQDiff = null;

        for (int i = 0; i < lines.length; i++) {
            String line = lines[i].trim();
            if (line.isEmpty() || PAGE_NOISE_PATTERN.matcher(line).matches()) {
                if (inAnswer && line.isEmpty() && currentQ != null) {
                    inAnswer = false;
                }
                continue;
            }
            if (lineCounts.getOrDefault(line, 0) >= 3 && line.length() <= 90 && !line.endsWith("?")) {
                continue;
            }

            // Detect level headers like "Beginner Level — 30 Questions", "Intermediate Level — 40 Questions"
            Matcher levelMatch = LEVEL_BANNER_PATTERN.matcher(line);
            if (levelMatch.matches() && line.length() <= 70 && !line.endsWith("?")) {
                String lvl = levelMatch.group(1).toUpperCase(Locale.ROOT);
                activeDifficulty = switch (lvl) {
                    case "BEGINNER", "EASY" -> QuestionDifficulty.EASY;
                    case "ADVANCED", "HARD" -> QuestionDifficulty.HARD;
                    default -> QuestionDifficulty.MEDIUM;
                };
                if (currentQ != null) {
                    String qClean = cleanParsedLine(currentQ.toString());
                    if (qClean.length() >= 8) {
                        out.add(new ParsedPdfQuestion(qClean, currentA != null ? cleanParsedLine(currentA.toString()) : null, currentQTopic, currentQDiff));
                        if (out.size() >= maxImport) return out;
                    }
                    currentQ = null;
                    currentA = null;
                    inAnswer = false;
                }
                awaitingQuestionAfterStandaloneNum = false;
                continue;
            }

            // Standalone question marker on its own line (e.g. "001", "002", ..., "100", "Q1:", "1.")
            Matcher standaloneMatch = STANDALONE_Q_NUMBER_PATTERN.matcher(line);
            if (standaloneMatch.matches()) {
                boolean strongMarker = line.startsWith("0") || line.length() == 3
                        || line.toUpperCase(Locale.ROOT).startsWith("Q")
                        || line.endsWith(".") || line.endsWith(")") || line.endsWith(":");
                if (strongMarker || hasStandaloneMarkers) {
                    if (currentQ != null) {
                        String qClean = cleanParsedLine(currentQ.toString());
                        if (qClean.length() >= 8) {
                            out.add(new ParsedPdfQuestion(qClean, currentA != null ? cleanParsedLine(currentA.toString()) : null, currentQTopic, currentQDiff));
                            if (out.size() >= maxImport) return out;
                        }
                        currentQ = null;
                        currentA = null;
                        inAnswer = false;
                    }
                    awaitingQuestionAfterStandaloneNum = true;
                    continue;
                }
            }

            if (awaitingQuestionAfterStandaloneNum) {
                awaitingQuestionAfterStandaloneNum = false;
                currentQ = new StringBuilder(line);
                currentA = null;
                inAnswer = false;
                currentQTopic = activeTopic;
                currentQDiff = activeDifficulty;
                continue;
            }

            Matcher qMatch = NUMBERED_Q_PATTERN.matcher(line);
            if (qMatch.matches()) {
                if (currentQ != null) {
                    String qClean = cleanParsedLine(currentQ.toString());
                    if (qClean.length() >= 8) {
                        out.add(new ParsedPdfQuestion(qClean, currentA != null ? cleanParsedLine(currentA.toString()) : null, currentQTopic, currentQDiff));
                        if (out.size() >= maxImport) {
                            return out;
                        }
                    }
                }
                currentQ = new StringBuilder(qMatch.group(1).trim());
                currentA = null;
                inAnswer = false;
                currentQTopic = activeTopic;
                currentQDiff = activeDifficulty;
                continue;
            }

            Matcher aMatch = ANSWER_PREFIX_PATTERN.matcher(line);
            if (aMatch.matches() && currentQ != null) {
                inAnswer = true;
                if (currentA == null) {
                    currentA = new StringBuilder(aMatch.group(1).trim());
                } else {
                    currentA.append(' ').append(aMatch.group(1).trim());
                }
                continue;
            }

            // Detect short TitleCase category subheadings (e.g. "Foundations", "Databases", "Capacity & Scaling")
            if (isShortSectionHeading(line)) {
                if (currentQ != null && !inAnswer) {
                    String qClean = cleanParsedLine(currentQ.toString());
                    boolean completeQ = qClean.endsWith("?") || qClean.endsWith(".");
                    if (completeQ) {
                        if (qClean.length() >= 8) {
                            out.add(new ParsedPdfQuestion(qClean, currentA != null ? cleanParsedLine(currentA.toString()) : null, currentQTopic, currentQDiff));
                            if (out.size() >= maxImport) return out;
                        }
                        currentQ = null;
                        currentA = null;
                        activeTopic = line;
                        continue;
                    }
                } else if (currentQ == null) {
                    activeTopic = line;
                    continue;
                }
            }

            if (currentQ != null) {
                if (inAnswer && currentA != null) {
                    currentA.append(' ').append(line);
                } else if (currentQ.length() < 450 && !line.matches("^(?:Unit|Module|Chapter|Section)\\s+\\d+.*$")) {
                    currentQ.append(' ').append(line);
                }
            }
        }

        if (currentQ != null && out.size() < maxImport) {
            String qClean = cleanParsedLine(currentQ.toString());
            if (qClean.length() >= 8) {
                out.add(new ParsedPdfQuestion(qClean, currentA != null ? cleanParsedLine(currentA.toString()) : null, currentQTopic, currentQDiff));
            }
        }

        // Fallback for unnumbered PDFs containing bullet or plain '?' questions (including 2-line wrapped questions)
        if (out.isEmpty()) {
            String prevLine = null;
            for (int i = 0; i < lines.length; i++) {
                String line = lines[i].replaceFirst("^[•\\-*]+\\s*", "").trim();
                if (line.isEmpty() || PAGE_NOISE_PATTERN.matcher(line).matches()) {
                    prevLine = null;
                    continue;
                }
                if (line.endsWith("?") && !PAGE_NOISE_PATTERN.matcher(line).matches()) {
                    String candidate = line;
                    if (prevLine != null && prevLine.length() >= 8 && prevLine.length() <= 140
                            && !prevLine.endsWith("?") && !prevLine.endsWith(".")
                            && !ANSWER_PREFIX_PATTERN.matcher(prevLine).matches()) {
                        candidate = prevLine + " " + line;
                    }
                    if (candidate.length() >= 12) {
                        String ans = null;
                        if (i + 1 < lines.length) {
                            Matcher am = ANSWER_PREFIX_PATTERN.matcher(lines[i + 1].trim());
                            if (am.matches()) {
                                ans = cleanParsedLine(am.group(1));
                                i++;
                            }
                        }
                        out.add(new ParsedPdfQuestion(cleanParsedLine(candidate), ans, activeTopic, activeDifficulty));
                        prevLine = null;
                        if (out.size() >= maxImport) break;
                        continue;
                    }
                }
                prevLine = line;
            }
        }

        return out;
    }

    private static boolean isShortSectionHeading(String line) {
        if (line.length() < 3 || line.length() > 45) return false;
        if (line.endsWith("?") || line.endsWith(".") || line.endsWith(",") || line.endsWith(":")) return false;
        if (line.startsWith("•") || line.startsWith("-") || Character.isLowerCase(line.charAt(0))) return false;
        String[] words = line.split("\\s+");
        return words.length >= 1 && words.length <= 4;
    }

    private static String cleanParsedLine(String raw) {
        return raw.replaceAll("\\s+", " ").trim();
    }

    private static String normalizeQuestionKey(String text) {
        return text.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
    }

    record ParsedPdfQuestion(String questionText, String answerText, String sectionTopic, QuestionDifficulty difficulty) {
    }

    private String resolveSourceMaterial(GenerateQuestionsRequest req, String sourceType) {
        if ("PDF_DOCUMENT".equals(sourceType)) {
            if (req.getSourceDocumentId() == null || req.getSourceDocumentId().isBlank()) {
                throw new IllegalArgumentException("sourceDocumentId is required when sourceType is PDF_DOCUMENT");
            }
            QuestionBankDocument doc = documentRepository.findByDocId(req.getSourceDocumentId().trim())
                    .orElseThrow(() -> new ResourceNotFoundException("Uploaded PDF not found: " + req.getSourceDocumentId()));
            if (doc.getStatus() == DocumentStatus.FAILED || doc.getExtractedText() == null || doc.getExtractedText().isBlank()) {
                throw new InvalidSessionStateException(
                        "PDF document " + doc.getDocId() + " has no extracted text: "
                                + (doc.getErrorMessage() != null ? doc.getErrorMessage() : doc.getStatus())
                );
            }
            return doc.getExtractedText();
        }
        if ("EXISTING_BANK".equals(sourceType)) {
            List<QuestionBankItem> items;
            if (req.getSourceQuestionIds() != null && !req.getSourceQuestionIds().isEmpty()) {
                items = questionRepository.findByQuestionIdIn(req.getSourceQuestionIds());
            } else {
                items = questionRepository.findAllByOrderByCreatedAtDesc().stream()
                        .filter(i -> i.getSubject().equalsIgnoreCase(req.getSubject().trim()))
                        .limit(8)
                        .toList();
            }
            if (items.isEmpty()) {
                throw new IllegalArgumentException("No existing question-bank items matched as source material");
            }
            StringBuilder sb = new StringBuilder();
            for (QuestionBankItem q : items) {
                sb.append("Q: ").append(q.getQuestionText()).append("\n");
                if (q.getExpectedAnswer() != null && !q.getExpectedAnswer().isBlank()) {
                    sb.append("A: ").append(q.getExpectedAnswer()).append("\n");
                }
                sb.append("\n");
            }
            return sb.toString();
        }
        return null;
    }

    private QuestionBankDocumentResponse mapDocument(QuestionBankDocument d) {
        QuestionBankDocumentResponse r = new QuestionBankDocumentResponse();
        r.setDocId(d.getDocId());
        r.setOriginalFilename(d.getOriginalFilename());
        r.setFileSizeBytes(d.getFileSizeBytes());
        r.setSha256(d.getSha256());
        r.setSubject(d.getSubject());
        r.setStatus(d.getStatus());
        r.setExtractionMethod(d.getExtractionMethod());
        r.setPageCount(d.getPageCount());
        r.setScannedPdf(d.isScannedPdf());
        r.setExtractedText(d.getExtractedText());
        if (d.getExtractedText() != null) {
            r.setCharCount(d.getExtractedText().length());
            r.setExtractedTextPreview(d.getExtractedText().length() > 500
                    ? d.getExtractedText().substring(0, 500) + "..."
                    : d.getExtractedText());
        } else {
            r.setCharCount(0);
        }
        r.setErrorMessage(d.getErrorMessage());
        r.setUploadedBy(d.getUploadedBy());
        r.setCreatedAt(d.getCreatedAt());
        return r;
    }

    private QuestionBankItemResponse mapItem(QuestionBankItem item) {
        QuestionBankItemResponse r = new QuestionBankItemResponse();
        r.setQuestionId(item.getQuestionId());
        r.setSubject(item.getSubject());
        r.setTopic(item.getTopic());
        r.setDifficulty(item.getDifficulty());
        r.setQuestionFormat(item.getQuestionFormat());
        r.setQuestionText(item.getQuestionText());
        r.setExpectedAnswer(item.getExpectedAnswer());
        r.setMaxMarks(item.getMaxMarks());
        r.setEvaluationRubric(item.getEvaluationRubric());
        r.setStatus(item.getStatus());
        r.setSourceType(item.getSourceType());
        r.setSourceDocumentId(item.getSourceDocumentId());
        r.setGenerationPath(item.getGenerationPath());
        r.setCreatedBy(item.getCreatedBy());
        r.setApprovedBy(item.getApprovedBy());
        r.setCreatedAt(item.getCreatedAt());
        r.setUpdatedAt(item.getUpdatedAt());
        return r;
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    private static String strOrNull(Object o) {
        if (o == null) return null;
        String s = String.valueOf(o).trim();
        return s.isEmpty() ? null : s;
    }

    private static Integer intOrNull(Object o) {
        if (o instanceof Number n) return n.intValue();
        try {
            return o != null ? Integer.parseInt(String.valueOf(o)) : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static double doubleOrDefault(Object o, double def) {
        if (o instanceof Number n) return n.doubleValue();
        try {
            return o != null ? Double.parseDouble(String.valueOf(o)) : def;
        } catch (NumberFormatException e) {
            return def;
        }
    }

    private static String truncate(String val, int max) {
        if (val == null) return null;
        return val.length() <= max ? val : val.substring(0, max);
    }
}
