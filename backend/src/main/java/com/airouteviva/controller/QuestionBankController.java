package com.airouteviva.controller;

import com.airouteviva.dto.request.CreateQuestionBankItemRequest;
import com.airouteviva.dto.request.GenerateQuestionsRequest;
import com.airouteviva.dto.response.QuestionBankDocumentResponse;
import com.airouteviva.dto.response.QuestionBankItemResponse;
import com.airouteviva.dto.response.QuestionGenerationResponse;
import com.airouteviva.entity.enums.QuestionDifficulty;
import com.airouteviva.entity.enums.QuestionStatus;
import com.airouteviva.service.QuestionBankService;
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
@RequestMapping("/api/question-bank")
@Tag(name = "Question Bank & PDF Generation", description = "Management-only manual question bank, PDF upload/extraction, and Cloud/Local question generation")
@CrossOrigin(origins = "*")
public class QuestionBankController {

    private final QuestionBankService questionBankService;

    public QuestionBankController(QuestionBankService questionBankService) {
        this.questionBankService = questionBankService;
    }

    @GetMapping("/pdfs")
    @Operation(summary = "List uploaded question-bank PDFs")
    public ResponseEntity<List<QuestionBankDocumentResponse>> listDocuments() {
        return ResponseEntity.ok(questionBankService.listDocuments());
    }

    @PostMapping(value = "/pdfs", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Upload PDF and extract text locally")
    public ResponseEntity<QuestionBankDocumentResponse> uploadPdf(
            @RequestPart("file") MultipartFile file,
            @RequestParam(value = "subject", required = false) String subject
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(questionBankService.uploadAndExtractPdf(file, subject));
    }

    @GetMapping("/pdfs/{docId}")
    @Operation(summary = "Get uploaded PDF metadata and extracted text preview")
    public ResponseEntity<QuestionBankDocumentResponse> getDocument(@PathVariable String docId) {
        return ResponseEntity.ok(questionBankService.getDocument(docId));
    }

    @GetMapping("/questions")
    @Operation(summary = "List/filter question bank items")
    public ResponseEntity<List<QuestionBankItemResponse>> listQuestions(
            @RequestParam(required = false) String subject,
            @RequestParam(required = false) String topic,
            @RequestParam(required = false) QuestionDifficulty difficulty,
            @RequestParam(required = false) QuestionStatus status,
            @RequestParam(required = false) String sourceDocumentId,
            @RequestParam(required = false) String q
    ) {
        return ResponseEntity.ok(questionBankService.listQuestions(subject, topic, difficulty, status, sourceDocumentId, q));
    }

    @PostMapping("/questions")
    @Operation(summary = "Create manual question-bank item as DRAFT")
    public ResponseEntity<QuestionBankItemResponse> createQuestion(@Valid @RequestBody CreateQuestionBankItemRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(questionBankService.createManualQuestion(request));
    }

    @PutMapping("/questions/{questionId}")
    @Operation(summary = "Update question-bank item")
    public ResponseEntity<QuestionBankItemResponse> updateQuestion(
            @PathVariable String questionId,
            @Valid @RequestBody CreateQuestionBankItemRequest request
    ) {
        return ResponseEntity.ok(questionBankService.updateQuestion(questionId, request));
    }

    @PostMapping("/questions/{questionId}/approve")
    @Operation(summary = "Approve question for Viva sessions")
    public ResponseEntity<QuestionBankItemResponse> approveQuestion(@PathVariable String questionId) {
        return ResponseEntity.ok(questionBankService.approveQuestion(questionId));
    }

    @PostMapping("/questions/{questionId}/archive")
    @Operation(summary = "Archive question")
    public ResponseEntity<QuestionBankItemResponse> archiveQuestion(@PathVariable String questionId) {
        return ResponseEntity.ok(questionBankService.archiveQuestion(questionId));
    }

    @DeleteMapping("/questions/{questionId}")
    @Operation(summary = "Delete DRAFT question")
    public ResponseEntity<Void> deleteDraftQuestion(@PathVariable String questionId) {
        questionBankService.deleteDraftQuestion(questionId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/ai-status")
    @Operation(summary = "Check Cloud API and local Ollama availability")
    public ResponseEntity<Map<String, Object>> getAIStatus() {
        return ResponseEntity.ok(questionBankService.getAIStatus());
    }

    @PostMapping("/generate")
    @Operation(summary = "Generate DRAFT questions via Go Router (CLOUD_API or LOCAL_MODEL)")
    public ResponseEntity<QuestionGenerationResponse> generateQuestions(@Valid @RequestBody GenerateQuestionsRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(questionBankService.generateQuestions(request));
    }

    @PostMapping("/pdfs/{docId}/import")
    @Operation(summary = "Directly import existing questions from an extracted PDF without LLM/API")
    public ResponseEntity<Map<String, Object>> importQuestionsFromPdf(
            @PathVariable String docId,
            @RequestBody(required = false) Map<String, Object> options
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(questionBankService.importQuestionsFromPdf(docId, options));
    }

    @PostMapping("/questions/approve-bulk")
    @Operation(summary = "Bulk approve DRAFT question-bank items")
    public ResponseEntity<Map<String, Object>> approveBulk(@RequestBody(required = false) Map<String, Object> request) {
        return ResponseEntity.ok(questionBankService.approveBulk(request));
    }

    @PostMapping("/enrich-answers")
    @Operation(summary = "Generate missing reference answers and rubrics in batches via Go Router -> Groq CLOUD_API")
    public ResponseEntity<Map<String, Object>> enrichMissingAnswers(@RequestBody(required = false) Map<String, Object> request) {
        return ResponseEntity.ok(questionBankService.enrichMissingAnswers(request));
    }
}
