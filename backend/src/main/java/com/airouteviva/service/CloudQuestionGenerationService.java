package com.airouteviva.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Approved external free-tier Cloud LLM service used EXCLUSIVELY for management-side QUESTION_GENERATION.
 * Student records, answers, transcripts, enrollment photos, and original PDFs are never transmitted.
 */
@Service
public class CloudQuestionGenerationService {

    private static final Logger log = LoggerFactory.getLogger(CloudQuestionGenerationService.class);

    public record CloudAvailability(boolean configured, String provider, String model, String reason) {}

    private final ObjectMapper objectMapper;
    private final RestClient restClient;
    private final String configuredProvider;
    private final String geminiApiKey;
    private final String geminiModel;
    private final String groqApiKey;
    private final String groqModel;
    private final boolean strictOfflineMode;

    public CloudQuestionGenerationService(
            ObjectMapper objectMapper,
            @Value("${app.cloud-llm.provider:auto}") String configuredProvider,
            @Value("${app.cloud-llm.gemini-api-key:}") String geminiApiKey,
            @Value("${app.cloud-llm.gemini-model:gemini-2.0-flash}") String geminiModel,
            @Value("${app.cloud-llm.groq-api-key:}") String groqApiKey,
            @Value("${app.cloud-llm.groq-model:openai/gpt-oss-20b}") String groqModel,
            @Value("${app.strict-offline-mode:true}") boolean strictOfflineMode
    ) {
        this.objectMapper = objectMapper;
        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(Duration.ofSeconds(10));
        rf.setReadTimeout(Duration.ofSeconds(45));
        this.restClient = RestClient.builder().requestFactory(rf).build();
        this.configuredProvider = configuredProvider != null ? configuredProvider.trim().toLowerCase(Locale.ROOT) : "auto";
        this.geminiApiKey = geminiApiKey != null ? geminiApiKey.trim() : "";
        this.geminiModel = geminiModel != null && !geminiModel.isBlank() ? geminiModel.trim() : "gemini-2.0-flash";
        this.groqApiKey = groqApiKey != null ? groqApiKey.trim() : "";
        this.groqModel = groqModel != null && !groqModel.isBlank() ? groqModel.trim() : "openai/gpt-oss-20b";
        this.strictOfflineMode = strictOfflineMode;
    }

    public boolean isStrictOfflineMode() {
        return strictOfflineMode;
    }

    public CloudAvailability getAvailability() {
        if (strictOfflineMode) {
            return new CloudAvailability(
                    false,
                    "DISABLED_OFFLINE",
                    null,
                    "Strict offline mode enabled: external cloud APIs are unconditionally disabled"
            );
        }
        boolean hasGemini = !geminiApiKey.isEmpty();
        boolean hasGroq = !groqApiKey.isEmpty();

        if ("gemini".equals(configuredProvider)) {
            return hasGemini
                    ? new CloudAvailability(true, "GEMINI_FREE_TIER", geminiModel, "Configured via GEMINI_API_KEY")
                    : new CloudAvailability(false, "GEMINI_FREE_TIER", geminiModel, "GEMINI_API_KEY is not configured");
        }
        if ("groq".equals(configuredProvider)) {
            return hasGroq
                    ? new CloudAvailability(true, "GROQ_FREE_TIER", groqModel, "Configured via GROQ_API_KEY")
                    : new CloudAvailability(false, "GROQ_FREE_TIER", groqModel, "GROQ_API_KEY is not configured");
        }
        if (hasGemini) {
            return new CloudAvailability(true, "GEMINI_FREE_TIER", geminiModel, "Configured via GEMINI_API_KEY");
        }
        if (hasGroq) {
            return new CloudAvailability(true, "GROQ_FREE_TIER", groqModel, "Configured via GROQ_API_KEY");
        }
        return new CloudAvailability(
                false,
                "NONE",
                null,
                "No approved free-tier cloud API key configured (set GEMINI_API_KEY or GROQ_API_KEY)"
        );
    }

    public Map<String, Object> generateQuestions(Map<String, Object> payload) {
        if (strictOfflineMode) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "Strict offline mode enabled: external cloud API execution is disabled"
            );
        }
        CloudAvailability availability = getAvailability();
        if (!availability.configured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, availability.reason());
        }

        if ("ENRICH_ANSWERS".equalsIgnoreCase(str(payload.get("task"), ""))) {
            return enrichReferenceAnswers(payload, availability);
        }

        String subject = str(payload.get("subject"), "Computer Science");
        String topic = str(payload.get("topic"), "Core Concepts");
        String difficulty = str(payload.get("difficulty"), "MEDIUM");
        int count = intVal(payload.get("count"), 3);
        int boundedCount = Math.max(1, Math.min(15, count));
        String format = str(payload.get("questionFormat"), "CONCEPTUAL");
        double marks = doubleVal(payload.get("marksPerQuestion"), 10.0);
        String rubric = str(payload.get("evaluationRubric"),
                "Award marks for accurate definitions, technical depth, and clear examples.");
        String sourceText = payload.get("sourceText") != null ? String.valueOf(payload.get("sourceText")).trim() : "";
        String boundedSource = sourceText.length() > 7500 ? sourceText.substring(0, 7500) : sourceText;

        String prompt = buildPrompt(subject, topic, difficulty, boundedCount, format, marks, rubric, boundedSource);

        long t0 = System.nanoTime();
        String rawJson;
        if ("GEMINI_FREE_TIER".equals(availability.provider())) {
            rawJson = callGemini(prompt);
        } else {
            rawJson = callGroq(prompt);
        }
        double elapsedMs = Math.round(((System.nanoTime() - t0) / 1_000_000.0) * 100.0) / 100.0;

        List<Map<String, Object>> validatedQuestions = parseAndValidateQuestions(
                rawJson, difficulty, format, marks, rubric, boundedCount
        );
        if (validatedQuestions.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Cloud provider " + availability.provider() + " returned no valid question objects"
            );
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", "SUCCESS");
        result.put("provider", availability.provider());
        result.put("executionPath", "CLOUD_API");
        result.put("model", availability.model());
        result.put("questions", validatedQuestions);
        result.put("processingTimeMs", elapsedMs);
        return result;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> enrichReferenceAnswers(Map<String, Object> payload, CloudAvailability availability) {
        Object rawItems = payload.get("items");
        if (!(rawItems instanceof List<?> list) || list.isEmpty()) {
            throw new IllegalArgumentException("items list is required for reference answer enrichment");
        }
        List<Map<String, Object>> boundedItems = new ArrayList<>();
        for (Object o : list) {
            if (o instanceof Map<?, ?> m) {
                Map<String, Object> clean = new LinkedHashMap<>();
                clean.put("questionId", str(m.get("questionId"), ""));
                clean.put("subject", str(m.get("subject"), "Computer Science"));
                clean.put("topic", str(m.get("topic"), "Core Concepts"));
                clean.put("difficulty", str(m.get("difficulty"), "MEDIUM"));
                clean.put("questionText", str(m.get("questionText"), ""));
                if (!clean.get("questionId").toString().isEmpty() && !clean.get("questionText").toString().isEmpty()) {
                    boundedItems.add(clean);
                }
            }
            if (boundedItems.size() >= 15) break;
        }
        if (boundedItems.isEmpty()) {
            throw new IllegalArgumentException("No valid question items supplied for enrichment");
        }

        StringBuilder sb = new StringBuilder();
        sb.append("You are an expert university viva examiner.\n")
                .append("For each viva question below, provide a concise, technically accurate 2-4 sentence reference answer ")
                .append("(expectedAnswer) and a brief scoring rubric (evaluationRubric).\n")
                .append("Return ONLY valid JSON matching: ")
                .append("{\"answers\":[{\"questionId\":\"...\",\"expectedAnswer\":\"...\",\"evaluationRubric\":\"...\"}]}\n\n")
                .append("Questions:\n");
        for (Map<String, Object> item : boundedItems) {
            sb.append("- questionId: ").append(item.get("questionId"))
                    .append(" | subject: ").append(item.get("subject"))
                    .append(" | topic: ").append(item.get("topic"))
                    .append(" | difficulty: ").append(item.get("difficulty"))
                    .append(" | question: ").append(item.get("questionText"))
                    .append("\n");
        }

        long t0 = System.nanoTime();
        String rawJson = "GEMINI_FREE_TIER".equals(availability.provider())
                ? callGemini(sb.toString())
                : callGroq(sb.toString());
        double elapsedMs = Math.round(((System.nanoTime() - t0) / 1_000_000.0) * 100.0) / 100.0;

        List<Map<String, Object>> parsedAnswers = parseAndValidateEnrichedAnswers(rawJson);
        if (parsedAnswers.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Cloud provider " + availability.provider() + " returned no valid reference answers"
            );
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", "SUCCESS");
        result.put("provider", availability.provider());
        result.put("executionPath", "CLOUD_API");
        result.put("model", availability.model());
        result.put("answers", parsedAnswers);
        result.put("processingTimeMs", elapsedMs);
        return result;
    }

    private List<Map<String, Object>> parseAndValidateEnrichedAnswers(String rawJson) {
        String cleaned = rawJson.trim();
        if (cleaned.startsWith("```")) {
            cleaned = cleaned.replaceAll("^```(?:json)?\\s*", "").replaceAll("\\s*```$", "");
        }
        try {
            JsonNode node = objectMapper.readTree(cleaned);
            JsonNode arr = node.isArray() ? node : node.path("answers");
            if (!arr.isArray()) {
                arr = node.path("questions");
            }
            if (!arr.isArray()) {
                return List.of();
            }
            List<Map<String, Object>> rawList = objectMapper.convertValue(arr, new TypeReference<>() {});
            List<Map<String, Object>> valid = new ArrayList<>();
            for (Map<String, Object> item : rawList) {
                String qId = str(item.get("questionId"), "");
                String expAns = str(item.get("expectedAnswer"), str(item.get("answer"), ""));
                if (expAns.isBlank()) continue;
                Map<String, Object> clean = new LinkedHashMap<>();
                clean.put("questionId", qId);
                clean.put("expectedAnswer", expAns);
                String rubric = str(item.get("evaluationRubric"), "");
                if (!rubric.isBlank()) {
                    clean.put("evaluationRubric", rubric);
                }
                valid.add(clean);
            }
            return valid;
        } catch (JsonProcessingException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Cloud provider returned malformed JSON");
        }
    }

    private String callGemini(String prompt) {
        String url = "https://generativelanguage.googleapis.com/v1beta/models/"
                + geminiModel + ":generateContent?key=" + geminiApiKey;

        Map<String, Object> body = Map.of(
                "contents", List.of(Map.of("parts", List.of(Map.of("text", prompt)))),
                "generationConfig", Map.of(
                        "temperature", 0.25,
                        "responseMimeType", "application/json"
                )
        );
        try {
            String raw = restClient.post()
                    .uri(url)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(String.class);
            JsonNode root = objectMapper.readTree(raw);
            JsonNode textNode = root.path("candidates").path(0).path("content").path("parts").path(0).path("text");
            if (textNode.isMissingNode() || textNode.asText().isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Gemini returned an empty response");
            }
            return textNode.asText();
        } catch (RestClientResponseException ex) {
            log.warn("Gemini API call failed ({}): {}", ex.getStatusCode().value(), ex.getResponseBodyAsString());
            if (ex.getStatusCode().value() == 429) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Gemini free-tier quota/rate limit reached");
            }
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Gemini API error (" + ex.getStatusCode().value() + ")");
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Gemini API unreachable: " + ex.getMessage());
        }
    }

    private String callGroq(String prompt) {
        String url = "https://api.groq.com/openai/v1/chat/completions";
        Map<String, Object> body = Map.of(
                "model", groqModel,
                "temperature", 0.25,
                "response_format", Map.of("type", "json_object"),
                "messages", List.of(
                        Map.of("role", "system", "content", "Return strictly valid JSON matching the requested schema."),
                        Map.of("role", "user", "content", prompt)
                )
        );
        try {
            String raw = restClient.post()
                    .uri(url)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + groqApiKey)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(String.class);
            JsonNode root = objectMapper.readTree(raw);
            JsonNode content = root.path("choices").path(0).path("message").path("content");
            if (content.isMissingNode() || content.asText().isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Groq returned an empty response");
            }
            return content.asText();
        } catch (RestClientResponseException ex) {
            log.warn("Groq API call failed ({}): {}", ex.getStatusCode().value(), ex.getResponseBodyAsString());
            if (ex.getStatusCode().value() == 429) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Groq free-tier quota/rate limit reached");
            }
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Groq API error (" + ex.getStatusCode().value() + ")");
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Groq API unreachable: " + ex.getMessage());
        }
    }

    private String buildPrompt(
            String subject,
            String topic,
            String difficulty,
            int count,
            String format,
            double marks,
            String rubric,
            String sourceText
    ) {
        StringBuilder sb = new StringBuilder();
        sb.append("Generate exactly ").append(count).append(" ").append(difficulty)
                .append(" university oral viva questions.\n")
                .append("Subject: ").append(subject).append("\n")
                .append("Topic: ").append(topic).append("\n")
                .append("Format: ").append(format).append("\n")
                .append("Marks per question: ").append(marks).append("\n")
                .append("Rubric guidance: ").append(rubric).append("\n");
        if (!sourceText.isEmpty()) {
            sb.append("Use ONLY the following sanitized topic material:\n")
                    .append("<<<SOURCE_MATERIAL>>>\n").append(sourceText).append("\n<<<END_SOURCE_MATERIAL>>>\n");
        }
        sb.append("Return ONLY JSON with schema: ")
                .append("{\"questions\":[{\"questionText\":\"...\",\"expectedAnswer\":\"...\",\"evaluationRubric\":\"...\",\"difficulty\":\"")
                .append(difficulty).append("\",\"questionFormat\":\"").append(format)
                .append("\",\"maxMarks\":").append(marks).append("}]}");
        return sb.toString();
    }

    private List<Map<String, Object>> parseAndValidateQuestions(
            String rawJson,
            String difficulty,
            String format,
            double marks,
            String defaultRubric,
            int limit
    ) {
        String cleaned = rawJson.trim();
        if (cleaned.startsWith("```")) {
            cleaned = cleaned.replaceAll("^```(?:json)?\\s*", "").replaceAll("\\s*```$", "");
        }
        try {
            JsonNode node = objectMapper.readTree(cleaned);
            JsonNode arr = node.isArray() ? node : node.path("questions");
            if (!arr.isArray()) {
                return List.of();
            }
            List<Map<String, Object>> rawList = objectMapper.convertValue(arr, new TypeReference<>() {});
            List<Map<String, Object>> valid = new ArrayList<>();
            for (Map<String, Object> item : rawList) {
                if (valid.size() >= limit) break;
                String qText = str(item.get("questionText"), str(item.get("question"), ""));
                String expAns = str(item.get("expectedAnswer"), str(item.get("answer"), ""));
                if (qText.isBlank() || expAns.isBlank()) continue;
                Map<String, Object> clean = new LinkedHashMap<>();
                clean.put("questionText", qText);
                clean.put("expectedAnswer", expAns);
                clean.put("evaluationRubric", str(item.get("evaluationRubric"), defaultRubric));
                clean.put("difficulty", difficulty);
                clean.put("questionFormat", format);
                clean.put("maxMarks", doubleVal(item.get("maxMarks"), marks));
                valid.add(clean);
            }
            return valid;
        } catch (JsonProcessingException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Cloud provider returned malformed JSON");
        }
    }

    private static String str(Object val, String fallback) {
        if (val == null) return fallback;
        String s = String.valueOf(val).trim();
        return s.isEmpty() ? fallback : s;
    }

    private static int intVal(Object val, int fallback) {
        if (val instanceof Number n) return n.intValue();
        try {
            return val != null ? Integer.parseInt(String.valueOf(val).trim()) : fallback;
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static double doubleVal(Object val, double fallback) {
        if (val instanceof Number n) return n.doubleValue();
        try {
            return val != null ? Double.parseDouble(String.valueOf(val).trim()) : fallback;
        } catch (NumberFormatException e) {
            return fallback;
        }
    }
}
