package com.airouteviva.adapter;

import com.airouteviva.client.python.PythonAIClient;
import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.WorkloadType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class HigherCapabilityLocalAdapter implements ExecutionAdapter {

    private static final Logger log = LoggerFactory.getLogger(HigherCapabilityLocalAdapter.class);

    private final PythonAIClient pythonClient;
    private final String visionUrl;
    private final String speechUrl;
    private final String evalUrl;
    private final String commUrl;
    private final String followupUrl;

    public HigherCapabilityLocalAdapter(
            PythonAIClient pythonClient,
            @Value("${app.python-ai.vision-url:http://localhost:8001/vision}") String visionUrl,
            @Value("${app.python-ai.speech-url:http://localhost:8001/speech}") String speechUrl,
            @Value("${app.python-ai.evaluation-url:http://localhost:8001/answer}") String evalUrl,
            @Value("${app.python-ai.communication-url:http://localhost:8001/communication}") String commUrl,
            @Value("${app.python-ai.followup-url:http://localhost:8001/followup}") String followupUrl
    ) {
        this.pythonClient = pythonClient;
        this.visionUrl = visionUrl;
        this.speechUrl = speechUrl;
        this.evalUrl = evalUrl;
        this.commUrl = commUrl;
        this.followupUrl = followupUrl;
    }

    @Override
    public boolean supports(ExecutionPath path) {
        return path == ExecutionPath.HIGHER_CAPABILITY_LOCAL;
    }

    @Override
    public Object execute(WorkloadType workloadType, Object payload) {
        log.info("Executing via HIGHER_CAPABILITY_LOCAL adapter: workload={}", workloadType);
        return LocalPythonAdapterSupport.execute(
                pythonClient,
                ExecutionPath.HIGHER_CAPABILITY_LOCAL,
                workloadType,
                payload,
                visionUrl,
                speechUrl,
                evalUrl,
                commUrl,
                followupUrl
        );
    }
}
