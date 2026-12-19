package com.airouteviva.adapter;

import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.WorkloadType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
public class OfflineFallbackAdapter implements ExecutionAdapter {

    private static final Logger log = LoggerFactory.getLogger(OfflineFallbackAdapter.class);
    private static final List<String> DEFAULT_FILLERS = List.of(
            "um", "uh", "uhm", "er", "erm", "hmm", "ah", "like", "you know", "actually", "basically", "i mean", "sort of", "kind of"
    );

    @Override
    public boolean supports(ExecutionPath path) {
        return path == ExecutionPath.OFFLINE_FALLBACK;
    }

    @Override
    public Object execute(WorkloadType workloadType, Object payload) {
        log.warn("Executing via OFFLINE_FALLBACK adapter: workload={} - Emergency rule-based fallback activated", workloadType);
        if (workloadType == WorkloadType.COMMUNICATION_ANALYSIS && payload instanceof Map<?, ?> map) {
            return buildCommunicationFallback(map);
        }
        return Map.of(
                "status", "COMPLETED_OFFLINE_FALLBACK",
                "source", "OFFLINE_FALLBACK",
                "fallback", true,
                "workload", workloadType,
                "confidence", 0.65,
                "summary", "Emergency heuristic evaluated to ensure exam continuity under constrained offline conditions"
        );
    }

    private Map<String, Object> buildCommunicationFallback(Map<?, ?> payload) {
        String transcript = payload.get("transcript") != null ? String.valueOf(payload.get("transcript")) : "";
        long durationMs = 0L;
        Object durObj = payload.get("speakingDurationMs") != null ? payload.get("speakingDurationMs") : payload.get("durationMs");
        if (durObj instanceof Number n) {
            durationMs = Math.max(0L, n.longValue());
        }
        int wordCount = transcript.isBlank() ? 0 : transcript.trim().split("\\s+").length;
        double wpm = durationMs > 0 ? Math.round((wordCount / (durationMs / 60000.0)) * 100.0) / 100.0 : 0.0;
        String lower = transcript.toLowerCase(Locale.ROOT);
        int fillerCount = 0;
        for (String phrase : DEFAULT_FILLERS) {
            Matcher m = Pattern.compile("(?<!\\w)" + Pattern.quote(phrase) + "(?!\\w)").matcher(lower);
            while (m.find()) {
                fillerCount++;
            }
        }
        int pauseCount = payload.get("pauseCount") instanceof Number pn ? Math.max(0, pn.intValue()) : 0;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", "COMPLETED_OFFLINE_FALLBACK");
        out.put("source", "OFFLINE_FALLBACK");
        out.put("fallback", true);
        out.put("speakingDurationMs", durationMs);
        out.put("wordCount", wordCount);
        out.put("wordsPerMinute", wpm);
        out.put("fillerWordCount", fillerCount);
        out.put("pauseCount", pauseCount);
        return out;
    }
}
