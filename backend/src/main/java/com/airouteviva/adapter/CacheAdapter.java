package com.airouteviva.adapter;

import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.WorkloadType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;

@Component
public class CacheAdapter implements ExecutionAdapter {

    private static final Logger log = LoggerFactory.getLogger(CacheAdapter.class);

    @Override
    public boolean supports(ExecutionPath path) {
        return path == ExecutionPath.CACHE;
    }

    @Override
    public Object execute(WorkloadType workloadType, Object payload) {
        log.info("Executing via CACHE adapter: workload={}", workloadType);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", "COMPLETED_CACHE_HIT");
        result.put("workload", workloadType);
        result.put("cached", true);
        result.put("latencyMs", 1.5);
        result.put("summary", "Retrieved directly from Go in-process deterministic LRU cache");
        if (payload instanceof Map<?, ?> map && map.get("cachedOutput") != null) {
            Object cachedOutput = map.get("cachedOutput");
            result.put("cachedOutput", cachedOutput);
            if (cachedOutput instanceof Map<?, ?> inner) {
                inner.forEach((k, v) -> {
                    if (k != null && v != null) {
                        result.putIfAbsent(String.valueOf(k), v);
                    }
                });
            }
        }
        return result;
    }
}
