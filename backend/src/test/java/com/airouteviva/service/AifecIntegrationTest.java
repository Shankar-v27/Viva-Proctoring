package com.airouteviva.service;

import com.airouteviva.adapter.CloudQuestionGenerationAdapter;
import com.airouteviva.adapter.ExecutionDispatcher;
import com.airouteviva.adapter.SimulatedCloudAdapter;
import com.airouteviva.client.GoRouterClient;
import com.airouteviva.client.dto.*;
import com.airouteviva.dto.response.AIOrchestrationResult;
import com.airouteviva.entity.AIRequest;
import com.airouteviva.entity.RoutingDecision;
import com.airouteviva.entity.enums.Complexity;
import com.airouteviva.entity.enums.ExecutionPath;
import com.airouteviva.entity.enums.Priority;
import com.airouteviva.entity.enums.WorkloadType;
import com.airouteviva.repository.AIRequestRepository;
import com.airouteviva.repository.ResourceSnapshotRepository;
import com.airouteviva.repository.RoutingDecisionRepository;
import com.airouteviva.websocket.VivaEventPublisher;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class AifecIntegrationTest {

    @Test
    void orchestrationAcquiresLeaseBeforeExecutionSendsFeedbackAndReleases() {
        List<String> callOrder = new ArrayList<>();
        GoRouterClient goClient = mock(GoRouterClient.class);
        ExecutionDispatcher dispatcher = mock(ExecutionDispatcher.class);
        AIRequestRepository reqRepo = mock(AIRequestRepository.class);
        RoutingDecisionRepository decRepo = mock(RoutingDecisionRepository.class);
        ResourceSnapshotRepository snapRepo = mock(ResourceSnapshotRepository.class);
        VivaEventPublisher publisher = mock(VivaEventPublisher.class);

        when(reqRepo.save(any(AIRequest.class))).thenAnswer(inv -> inv.getArgument(0));
        when(decRepo.save(any(RoutingDecision.class))).thenAnswer(inv -> inv.getArgument(0));

        GoRouteResponse routeResp = new GoRouteResponse();
        routeResp.setSelectedPath("LIGHTWEIGHT_LOCAL");
        routeResp.setProviderOrModel("faster-whisper");
        routeResp.setPredictedLatencyMs(120.0);
        routeResp.setPredictedMemoryMb(768.0);
        routeResp.setAdaptiveInfluenced(true);
        routeResp.setCacheHit(false);
        when(goClient.routeRequest(any())).thenReturn(routeResp);

        GoAdmissionAcquireResponse acqResp = new GoAdmissionAcquireResponse();
        acqResp.setStatus("ADMITTED");
        acqResp.setLeaseId("LEASE-TEST-1");
        acqResp.setQueueWaitMs(18.5);
        when(goClient.acquireAdmission(any())).thenAnswer(inv -> {
            callOrder.add("ACQUIRE");
            return acqResp;
        });
        when(dispatcher.dispatch(eq(ExecutionPath.LIGHTWEIGHT_LOCAL), eq(WorkloadType.SPEECH_TO_TEXT), any()))
                .thenAnswer(inv -> {
                    callOrder.add("EXECUTE");
                    return Map.of("transcript", "hello world");
                });
        doAnswer(inv -> {
            callOrder.add("FEEDBACK");
            return null;
        }).when(goClient).sendExecutionFeedback(any());
        doAnswer(inv -> {
            callOrder.add("RELEASE");
            return null;
        }).when(goClient).releaseAdmission(any());

        AIOrchestrationService service = new AIOrchestrationService(
                goClient, dispatcher, reqRepo, decRepo, snapRepo, publisher, new ObjectMapper(),
                true, true, true, 15000L
        );

        AIOrchestrationResult res = service.orchestrateAIRequest(
                "VIVA-STUDENT-SECRET-ID", WorkloadType.SPEECH_TO_TEXT, Complexity.MEDIUM, Priority.HIGH, Map.of("audio", "x")
        );

        assertEquals(List.of("ACQUIRE", "EXECUTE", "FEEDBACK", "RELEASE"), callOrder);
        assertEquals(18.5, res.getQueueWaitMs());
        assertTrue(res.getAdaptiveInfluenced());
        assertEquals("ADMITTED", res.getAdmissionStatus());

        ArgumentCaptor<GoExecutionFeedbackRequest> fbCaptor = ArgumentCaptor.forClass(GoExecutionFeedbackRequest.class);
        verify(goClient).sendExecutionFeedback(fbCaptor.capture());
        GoExecutionFeedbackRequest fb = fbCaptor.getValue();
        assertEquals("LIGHTWEIGHT_LOCAL", fb.getSelectedPath());
        assertEquals("SPEECH_TO_TEXT", fb.getWorkloadType());
        assertTrue(fb.isExecutionSuccess());
        // Session reference must be opaque (never raw session ID)
        assertNotEquals("VIVA-STUDENT-SECRET-ID", fb.getSessionReference());
        assertTrue(fb.getSessionReference().startsWith("SES-"));
    }

    @Test
    void failedExecutionStillReleasesLeaseAndPropagatesOriginalException() {
        GoRouterClient goClient = mock(GoRouterClient.class);
        ExecutionDispatcher dispatcher = mock(ExecutionDispatcher.class);
        AIRequestRepository reqRepo = mock(AIRequestRepository.class);
        RoutingDecisionRepository decRepo = mock(RoutingDecisionRepository.class);
        ResourceSnapshotRepository snapRepo = mock(ResourceSnapshotRepository.class);
        VivaEventPublisher publisher = mock(VivaEventPublisher.class);

        when(reqRepo.save(any(AIRequest.class))).thenAnswer(inv -> inv.getArgument(0));
        when(decRepo.save(any(RoutingDecision.class))).thenAnswer(inv -> inv.getArgument(0));

        GoRouteResponse routeResp = new GoRouteResponse();
        routeResp.setSelectedPath("HIGHER_CAPABILITY_LOCAL");
        routeResp.setCacheHit(false);
        when(goClient.routeRequest(any())).thenReturn(routeResp);

        GoAdmissionAcquireResponse acq = new GoAdmissionAcquireResponse();
        acq.setStatus("ADMITTED");
        acq.setLeaseId("LEASE-FAIL-1");
        when(goClient.acquireAdmission(any())).thenReturn(acq);

        RuntimeException boom = new IllegalStateException("local model crashed");
        when(dispatcher.dispatch(any(), any(), any())).thenThrow(boom);
        doThrow(new RuntimeException("feedback network error")).when(goClient).sendExecutionFeedback(any());

        AIOrchestrationService service = new AIOrchestrationService(
                goClient, dispatcher, reqRepo, decRepo, snapRepo, publisher, new ObjectMapper(),
                true, true, true, 15000L
        );

        IllegalStateException thrown = assertThrows(IllegalStateException.class, () ->
                service.orchestrateAIRequest("S-1", WorkloadType.ANSWER_EVALUATION, Complexity.HIGH, Priority.HIGH, Map.of())
        );
        assertSame(boom, thrown);
        verify(goClient).releaseAdmission(argThat(r -> "LEASE-FAIL-1".equals(r.getLeaseId()) && !r.isExecutionSuccess()));
    }

    @Test
    void cacheHitSkipsAdmissionLeaseAndFeedback() {
        GoRouterClient goClient = mock(GoRouterClient.class);
        ExecutionDispatcher dispatcher = mock(ExecutionDispatcher.class);
        AIRequestRepository reqRepo = mock(AIRequestRepository.class);
        RoutingDecisionRepository decRepo = mock(RoutingDecisionRepository.class);
        ResourceSnapshotRepository snapRepo = mock(ResourceSnapshotRepository.class);
        VivaEventPublisher publisher = mock(VivaEventPublisher.class);

        when(reqRepo.save(any(AIRequest.class))).thenAnswer(inv -> inv.getArgument(0));
        when(decRepo.save(any(RoutingDecision.class))).thenAnswer(inv -> inv.getArgument(0));

        GoRouteResponse routeResp = new GoRouteResponse();
        routeResp.setSelectedPath("CACHE");
        routeResp.setCacheHit(true);
        GoExecutionResult cachedExec = new GoExecutionResult();
        cachedExec.setOutput(Map.of("score", 90));
        routeResp.setExecutionResult(cachedExec);
        when(goClient.routeRequest(any())).thenReturn(routeResp);
        when(dispatcher.dispatch(eq(ExecutionPath.CACHE), any(), any())).thenReturn(Map.of("score", 90));

        AIOrchestrationService service = new AIOrchestrationService(
                goClient, dispatcher, reqRepo, decRepo, snapRepo, publisher, new ObjectMapper(),
                true, true, true, 15000L
        );

        AIOrchestrationResult res = service.orchestrateAIRequest(
                "S-CACHE", WorkloadType.ANSWER_EVALUATION, Complexity.HIGH, Priority.HIGH, Map.of("q", "1")
        );
        assertEquals("CACHE_BYPASS", res.getAdmissionStatus());
        verify(goClient, never()).acquireAdmission(any());
        verify(goClient, never()).releaseAdmission(any());
        verify(goClient, never()).sendExecutionFeedback(any());
    }

    @Test
    void strictOfflineModeBlocksCloudServicesAndAdaptersEvenWithApiKeyPresent() {
        CloudQuestionGenerationService cloudSvc = new CloudQuestionGenerationService(
                new ObjectMapper(), "gemini", "fake-key-for-test", "gemini-2.0-flash", "", "", true
        );
        assertFalse(cloudSvc.getAvailability().configured());
        assertEquals("DISABLED_OFFLINE", cloudSvc.getAvailability().provider());

        ResponseStatusException ex1 = assertThrows(ResponseStatusException.class,
                () -> cloudSvc.generateQuestions(Map.of("topic", "OS")));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, ex1.getStatusCode());

        CloudQuestionGenerationAdapter cloudAdapter = new CloudQuestionGenerationAdapter(cloudSvc);
        assertThrows(ResponseStatusException.class,
                () -> cloudAdapter.execute(WorkloadType.QUESTION_GENERATION, Map.of("topic", "OS")));

        SimulatedCloudAdapter simAdapter = new SimulatedCloudAdapter(true);
        assertThrows(ResponseStatusException.class,
                () -> simAdapter.execute(WorkloadType.QUESTION_GENERATION, Map.of("topic", "OS")));
    }

    @Test
    void orchestrationBlocksCloudPathReturnedByRouterWhenStrictOfflineEnabled() {
        GoRouterClient goClient = mock(GoRouterClient.class);
        ExecutionDispatcher dispatcher = mock(ExecutionDispatcher.class);
        AIRequestRepository reqRepo = mock(AIRequestRepository.class);
        RoutingDecisionRepository decRepo = mock(RoutingDecisionRepository.class);
        ResourceSnapshotRepository snapRepo = mock(ResourceSnapshotRepository.class);
        VivaEventPublisher publisher = mock(VivaEventPublisher.class);

        when(reqRepo.save(any(AIRequest.class))).thenAnswer(inv -> inv.getArgument(0));
        GoRouteResponse cloudResp = new GoRouteResponse();
        cloudResp.setSelectedPath("CLOUD_API");
        when(goClient.routeRequest(any())).thenReturn(cloudResp);

        AIOrchestrationService service = new AIOrchestrationService(
                goClient, dispatcher, reqRepo, decRepo, snapRepo, publisher, new ObjectMapper(),
                true, true, true, 15000L
        );

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () ->
                service.orchestrateAIRequest("S-OFF", WorkloadType.QUESTION_GENERATION, Complexity.HIGH, Priority.MEDIUM, Map.of())
        );
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, ex.getStatusCode());
        verify(dispatcher, never()).dispatch(any(), any(), any());
    }
}
