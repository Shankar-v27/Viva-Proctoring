package com.airouteviva.adapter;

import com.airouteviva.client.python.PythonAIClient;
import com.airouteviva.client.python.dto.AnswerEvaluationRequest;
import com.airouteviva.client.python.dto.SpeechTranscriptionRequest;
import com.airouteviva.client.python.dto.VisionAnalysisRequest;
import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.WorkloadType;

import java.util.HashMap;
import java.util.Map;

/**
 * Shared payload extraction and Python AI client dispatch helper for local execution adapters.
 */
final class LocalPythonAdapterSupport {

    private LocalPythonAdapterSupport() {
    }

    static Object execute(
            PythonAIClient pythonClient,
            ExecutionPath executionPath,
            WorkloadType workloadType,
            Object payload,
            String visionUrl,
            String speechUrl,
            String evalUrl,
            String commUrl,
            String followupUrl
    ) {
        Map<String, Object> data = toMap(payload);
        boolean isHighCap = executionPath == ExecutionPath.HIGHER_CAPABILITY_LOCAL;

        return switch (workloadType) {
            case IDENTITY_VERIFICATION, FACE_DETECTION, MULTIPLE_FACE_DETECTION, STUDENT_ABSENCE_DETECTION, OBJECT_DETECTION -> {
                String imageBase64 = firstNonBlank(data, "imageBase64", "evidenceBase64");
                String candidateId = firstNonBlank(data, "candidateId", "studentId");
                if (candidateId == null) {
                    candidateId = "candidate";
                }
                String referenceImageBase64 = firstNonBlank(data, "referenceImageBase64");
                String resolvedWorkload = workloadType == WorkloadType.STUDENT_ABSENCE_DETECTION
                        ? WorkloadType.FACE_DETECTION.name()
                        : workloadType.name();
                VisionAnalysisRequest req = new VisionAnalysisRequest(
                        resolvedWorkload,
                        imageBase64,
                        candidateId,
                        referenceImageBase64,
                        executionPath.name()
                );
                yield pythonClient.analyzeVision(visionUrl, req);
            }
            case SPEECH_TO_TEXT -> {
                String audioBase64 = firstNonBlank(data, "audioBase64");
                Long durationMs = toLong(data.get("durationMs"), toLong(data.get("audioDurationMs"), null));
                String language = firstNonBlank(data, "language");
                SpeechTranscriptionRequest req = new SpeechTranscriptionRequest(
                        audioBase64,
                        durationMs,
                        language != null ? language : "en",
                        executionPath.name()
                );
                yield pythonClient.transcribeSpeech(speechUrl, req);
            }
            case ANSWER_EVALUATION -> {
                String questionText = firstNonBlank(data, "questionText", "question");
                String studentAnswer = firstNonBlank(data, "studentAnswer", "answer");
                String referenceAnswer = firstNonBlank(data, "referenceAnswer");
                String complexity = firstNonBlank(data, "complexity");
                if (complexity == null) {
                    complexity = isHighCap ? "HIGH" : "LOW";
                }
                AnswerEvaluationRequest req = new AnswerEvaluationRequest(
                        questionText != null ? questionText : (isHighCap ? "Complex Question" : "Standard Question"),
                        studentAnswer != null ? studentAnswer : (isHighCap ? "In-depth response" : "Student response"),
                        complexity,
                        referenceAnswer,
                        executionPath.name()
                );
                yield pythonClient.evaluateAnswer(evalUrl, req);
            }
            case COMMUNICATION_ANALYSIS -> {
                Map<String, Object> commReq = new HashMap<>(data);
                commReq.put("workload", workloadType.name());
                commReq.put("executionPath", executionPath.name());
                if (!commReq.containsKey("speakingDurationMs")) {
                    Long dur = toLong(data.get("durationMs"), toLong(data.get("audioDurationMs"), null));
                    if (dur != null) {
                        commReq.put("speakingDurationMs", dur);
                    }
                }
                yield pythonClient.analyzeCommunication(commUrl, commReq);
            }
            case FOLLOW_UP_GENERATION -> {
                Map<String, Object> followupReq = new HashMap<>(data);
                followupReq.put("workload", workloadType.name());
                followupReq.put("executionPath", executionPath.name());
                followupReq.putIfAbsent("depth", isHighCap ? "DEEP" : "STANDARD");
                yield pythonClient.generateFollowUp(followupUrl, followupReq);
            }
            case QUESTION_GENERATION -> throw new IllegalStateException(
                    "QUESTION_GENERATION must execute via LocalModelAdapter or CloudQuestionGenerationAdapter"
            );
        };
    }

    static Map<String, Object> toMap(Object payload) {
        Map<String, Object> map = new HashMap<>();
        if (payload instanceof Map<?, ?> raw) {
            for (Map.Entry<?, ?> entry : raw.entrySet()) {
                if (entry.getKey() != null && entry.getValue() != null) {
                    map.put(String.valueOf(entry.getKey()), entry.getValue());
                }
            }
        }
        return map;
    }

    static String firstNonBlank(Map<String, Object> data, String... keys) {
        for (String key : keys) {
            Object val = data.get(key);
            if (val != null) {
                String str = String.valueOf(val).trim();
                if (!str.isEmpty()) {
                    return str;
                }
            }
        }
        return null;
    }

    static Long toLong(Object val, Long fallback) {
        if (val instanceof Number n) {
            return n.longValue();
        }
        if (val != null) {
            try {
                return Long.parseLong(String.valueOf(val).trim());
            } catch (NumberFormatException ignored) {
                return fallback;
            }
        }
        return fallback;
    }
}
