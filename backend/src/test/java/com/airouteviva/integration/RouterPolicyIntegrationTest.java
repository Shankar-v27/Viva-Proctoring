package com.airouteviva.integration;

import com.airouteviva.client.GoRouterClient;
import com.airouteviva.client.dto.GoResourceState;
import com.airouteviva.client.dto.GoRouteRequest;
import com.airouteviva.client.dto.GoRouteResponse;
import com.airouteviva.entity.RoutingDecision;
import com.airouteviva.entity.enums.Complexity;
import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.Priority;
import com.airouteviva.entity.enums.WorkloadType;
import com.airouteviva.repository.RoutingDecisionRepository;
import com.airouteviva.service.AIOrchestrationService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.context.ActiveProfiles;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@SpringBootTest
@ActiveProfiles("test")
class RouterPolicyIntegrationTest {

    @Autowired
    private AIOrchestrationService aiOrchestrationService;

    @Autowired
    private RoutingDecisionRepository routingDecisionRepository;

    @MockBean
    private GoRouterClient goRouterClient;

    @Test
    void springBootEnforcesPrivacyPolicyIfCloudSelectedForNonQuestionGenWorkload() {
        GoResourceState rs = new GoResourceState();
        rs.setCpuUsage(20.0);
        rs.setRamUsage(40.0);
        rs.setRamAvailableMb(4000L);
        rs.setGpuAvailable(false);
        rs.setNetworkStatus("GOOD");
        rs.setLatencyMs(12.0);

        GoRouteResponse breachResp = new GoRouteResponse();
        breachResp.setRequestId("REQ-BREACH");
        breachResp.setSelectedPath("CLOUD_API");
        breachResp.setReasoning("Hypothetical cloud override");
        breachResp.setResourceState(rs);

        when(goRouterClient.routeRequest(any(GoRouteRequest.class))).thenReturn(breachResp);

        assertThrows(AccessDeniedException.class, () ->
                aiOrchestrationService.orchestrateAIRequest(
                        "SES-PRIV-1",
                        WorkloadType.FOLLOW_UP_GENERATION,
                        Complexity.HIGH,
                        Priority.HIGH,
                        Map.of("question", "What is a mutex?")
                )
        );
    }

    @Test
    void routingDecisionPersistsReasonCodePrivacyAndModelMetadata() {
        GoResourceState rs = new GoResourceState();
        rs.setCpuUsage(25.0);
        rs.setRamUsage(50.0);
        rs.setRamAvailableMb(3800L);
        rs.setGpuAvailable(false);
        rs.setNetworkStatus("GOOD");
        rs.setLatencyMs(14.0);

        GoRouteResponse localResp = new GoRouteResponse();
        localResp.setRequestId("REQ-AUDIT-1");
        localResp.setSelectedPath("HIGHER_CAPABILITY_LOCAL");
        localResp.setReasoning("Selected HIGHER_CAPABILITY_LOCAL under local privacy policy");
        localResp.setReasonCode("PRIVACY_POLICY_LOCAL_ONLY");
        localResp.setPrivacyRestricted(true);
        localResp.setFallbackUsed(false);
        localResp.setProviderOrModel("ollama-local");
        localResp.setRoutingLatencyMs(0.45);
        localResp.setLatencyMs(15.0);
        localResp.setEstimatedCost(0.0);
        localResp.setInfeasiblePaths(Map.of("CLOUD_API", "Privacy policy: prohibited"));
        localResp.setResourceState(rs);

        when(goRouterClient.routeRequest(any(GoRouteRequest.class))).thenReturn(localResp);

        var result = aiOrchestrationService.orchestrateAIRequest(
                "SES-AUDIT-1",
                WorkloadType.FOLLOW_UP_GENERATION,
                Complexity.MEDIUM,
                Priority.MEDIUM,
                Map.of("question", "Explain paging.", "studentAnswer", "Paging divides memory into fixed-size frames.")
        );

        RoutingDecision saved = routingDecisionRepository.findByRequestId(result.getAiRequest().getRequestId()).orElseThrow();
        assertEquals(ExecutionPath.HIGHER_CAPABILITY_LOCAL, saved.getSelectedPath());
        assertEquals("PRIVACY_POLICY_LOCAL_ONLY", saved.getReasonCode());
        assertTrue(saved.isPrivacyRestricted());
        assertFalse(saved.isFallbackUsed());
        assertEquals("ollama-local", saved.getProviderOrModel());
        assertNotNull(saved.getRejectedAlternativesJson());
        assertTrue(saved.getRejectedAlternativesJson().contains("CLOUD_API"));
    }
}
