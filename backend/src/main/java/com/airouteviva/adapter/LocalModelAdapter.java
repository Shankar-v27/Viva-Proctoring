package com.airouteviva.adapter;

import com.airouteviva.client.python.PythonAIClient;
import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.WorkloadType;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Map;

/**
 * Local Ollama / Local LLM execution adapter for QUESTION_GENERATION and local LLM tasks.
 */
@Component
public class LocalModelAdapter implements ExecutionAdapter {

    private final PythonAIClient pythonClient;
    private final String visionUrl;
    private final String speechUrl;
    private final String evalUrl;
    private final String commUrl;
    private final String followupUrl;
    private final String questionsUrl;

    public LocalModelAdapter(
            PythonAIClient pythonClient,
            @Value("${app.python-ai.vision-url:http://localhost:8001/vision}") String visionUrl,
            @Value("${app.python-ai.speech-url:http://localhost:8001/speech}") String speechUrl,
            @Value("${app.python-ai.evaluation-url:http://localhost:8001/answer}") String evalUrl,
            @Value("${app.python-ai.communication-url:http://localhost:8001/communication}") String commUrl,
            @Value("${app.python-ai.followup-url:http://localhost:8001/followup}") String followupUrl,
            @Value("${app.python-ai.questions-url:http://localhost:8001/questions}") String questionsUrl
    ) {
        this.pythonClient = pythonClient;
        this.visionUrl = visionUrl;
        this.speechUrl = speechUrl;
        this.evalUrl = evalUrl;
        this.commUrl = commUrl;
        this.followupUrl = followupUrl;
        this.questionsUrl = questionsUrl;
    }

    @Override
    public boolean supports(ExecutionPath path) {
        return path == ExecutionPath.LOCAL_MODEL;
    }

    @Override
    public Object execute(WorkloadType workloadType, Object payload) {
        if (workloadType == WorkloadType.QUESTION_GENERATION) {
            Map<String, Object> data = LocalPythonAdapterSupport.toMap(payload);
            return pythonClient.generateQuestionsLocal(questionsUrl, data);
        }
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
