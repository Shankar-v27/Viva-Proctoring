package com.airouteviva.adapter;

import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.WorkloadType;
import com.airouteviva.service.CloudQuestionGenerationService;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Component;

import java.util.Map;

/**
 * Real external free-tier Cloud API execution adapter.
 * Strictly restricted to management-side QUESTION_GENERATION workloads.
 */
@Component
public class CloudQuestionGenerationAdapter implements ExecutionAdapter {

    private final CloudQuestionGenerationService cloudService;

    public CloudQuestionGenerationAdapter(CloudQuestionGenerationService cloudService) {
        this.cloudService = cloudService;
    }

    @Override
    public boolean supports(ExecutionPath path) {
        return path == ExecutionPath.CLOUD_API;
    }

    @Override
    public Object execute(WorkloadType workloadType, Object payload) {
        if (cloudService.isStrictOfflineMode()) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,
                    "Strict offline mode enabled: CLOUD_API execution is disabled"
            );
        }
        if (workloadType != WorkloadType.QUESTION_GENERATION) {
            throw new AccessDeniedException(
                    "Hard privacy policy violation: CLOUD_API is prohibited for workload " + workloadType
            );
        }
        Map<String, Object> data = LocalPythonAdapterSupport.toMap(payload);
        return cloudService.generateQuestions(data);
    }
}
