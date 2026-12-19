import { describe, expect, it, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { ToastProvider } from '@/hooks/useToast';
import { ThemeProvider } from '@/hooks/useTheme';
import { AuthProvider } from '@/lib/auth/AuthContext';
import { AUTH_TOKEN_STORAGE_KEY, AUTH_USER_STORAGE_KEY } from '@/lib/api/client';
import { PathBadge } from '@/components/routing/PathBadge';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { LiveExamPage } from '@/features/examination/LiveExamPage';
import { MonitoringPage } from '@/features/monitoring/MonitoringPage';
import { RoutingPage } from '@/features/routing/RoutingPage';
import { ManagementShell } from '@/layouts/ManagementShell';
import { SessionsPage } from '@/features/sessions/SessionsPage';
import { AppRoutes } from '@/routes/AppRoutes';
import * as endpoints from '@/lib/api/endpoints';
import * as wsProvider from '@/lib/websocket/VivaSocketProvider';
import { extractErrorMessage } from '@/lib/api/client';
import { AxiosError, AxiosHeaders } from 'axios';

const mockReconnect = vi.fn();

vi.mock('@/lib/websocket/VivaSocketProvider', async () => {
  const actual = await vi.importActual<typeof wsProvider>('@/lib/websocket/VivaSocketProvider');
  return {
    ...actual,
    useVivaSocket: () => ({
      status: 'CONNECTED' as const,
      events: [
        {
          eventType: 'ROUTING_DECISION' as const,
          timestamp: '2026-12-17T12:00:00Z',
          sessionId: 'SES-TEST-01',
          requestId: 'REQ-100',
          payload: { selectedPath: 'LIGHTWEIGHT_LOCAL' },
        },
      ],
      latestResourceUpdate: null,
      lastError: null,
      reconnect: mockReconnect,
      clearEvents: vi.fn(),
      subscribeToSession: () => () => {},
    }),
  };
});

function renderWithProviders(ui: React.ReactNode, initialPath = '/') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <MotionConfig reducedMotion="always">
      <ThemeProvider>
        <QueryClientProvider client={qc}>
          <ToastProvider>
            <AuthProvider>
              <MemoryRouter initialEntries={[initialPath]}>{ui}</MemoryRouter>
            </AuthProvider>
          </ToastProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}

function seedManagementAuth() {
  const user = {
    userId: 'USR-TEACHER-01',
    username: 'teacher',
    fullName: 'Faculty Examiner',
    role: 'TEACHER' as const,
    active: true,
  };
  window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, 'test-jwt');
  window.localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(user));
  vi.spyOn(endpoints, 'getCurrentUser').mockResolvedValue(user);
}

function seedStudentAuth() {
  const user = {
    userId: 'USR-STU-101',
    username: 'STU-101',
    fullName: 'Aarav Sharma',
    role: 'STUDENT' as const,
    studentId: 'STU-101',
    active: true,
  };
  window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, 'test-student-jwt');
  window.localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(user));
  vi.spyOn(endpoints, 'getCurrentUser').mockResolvedValue(user);
}

describe('AI-ROUTE VIVA Frontend Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('renders all five routing path badges accurately', () => {
    render(
      <div>
        <PathBadge path="HIGHER_CAPABILITY_LOCAL" />
        <PathBadge path="LIGHTWEIGHT_LOCAL" />
        <PathBadge path="CACHE" />
        <PathBadge path="SIMULATED_CLOUD" />
        <PathBadge path="OFFLINE_FALLBACK" />
      </div>
    );
    expect(screen.getByText('Higher Capability Local')).toBeInTheDocument();
    expect(screen.getByText('Lightweight Local')).toBeInTheDocument();
    expect(screen.getByText('LRU Cache Hit')).toBeInTheDocument();
    expect(screen.getByText('Simulated Cloud')).toBeInTheDocument();
    expect(screen.getByText('Offline Fallback')).toBeInTheDocument();
  });

  it('normalizes Spring Boot Axios error payloads without fabricating success', () => {
    const headers = new AxiosHeaders();
    const axErr = new AxiosError(
      'Service Unavailable',
      'ERR_BAD_RESPONSE',
      { headers },
      {},
      {
        status: 503,
        statusText: 'Service Unavailable',
        headers,
        config: { headers },
        data: { status: 503, error: 'SERVICE_UNAVAILABLE', message: 'ONNX model unavailable' },
      }
    );
    const parsed = extractErrorMessage(axErr);
    expect(parsed.status).toBe(503);
    expect(parsed.code).toBe('SERVICE_UNAVAILABLE');
    expect(parsed.message).toBe('ONNX model unavailable');
  });

  it('renders ManagementShell sidebar navigation and routes between views cleanly', async () => {
    seedManagementAuth();
    vi.spyOn(endpoints, 'checkSpringBootHealth').mockResolvedValue(true);
    vi.spyOn(endpoints, 'getStudents').mockResolvedValue([]);
    vi.spyOn(endpoints, 'getAllSessions').mockResolvedValue([]);
    vi.spyOn(endpoints, 'getCurrentResources').mockResolvedValue({
      cpuUsage: 18,
      ramUsage: 42,
      ramAvailableMb: 4200,
      gpuAvailable: false,
      networkStatus: 'GOOD',
      latencyMs: 12,
    });
    vi.spyOn(endpoints, 'getLiveRoutingMetrics').mockResolvedValue({
      totalRequests: 0,
      localRequests: 0,
      cacheHits: 0,
      fallbackRequests: 0,
      simulatedCloudRequests: 0,
      failedRequests: 0,
      averageLatency: 0,
      peakCPU: 18,
      peakRAM: 42,
      resourceAdaptationEvents: 0,
      averageEstimatedCost: 0,
      totalEstimatedCost: 0,
    });
    vi.spyOn(endpoints, 'fetchPythonInfo').mockResolvedValue({ service: 'AI-ROUTE VIVA', device: 'cpu' });
    vi.spyOn(endpoints, 'getLiveRoutingHistory').mockResolvedValue({ total: 0, history: [] });

    renderWithProviders(
      <Routes>
        <Route path="/management" element={<ManagementShell />}>
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="sessions" element={<SessionsPage />} />
        </Route>
      </Routes>,
      '/management/dashboard'
    );

    await waitFor(() => {
      expect(screen.getByText('Infrastructure Command Center')).toBeInTheDocument();
    });
    expect(screen.getAllByText('AI Router').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Analytics')).not.toBeInTheDocument();
    expect(screen.queryByText('Settings')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Viva Sessions'));
    await waitFor(() => {
      expect(screen.getByText('New Session')).toBeInTheDocument();
    });
  });

  it('redirects unauthenticated management access to management login and prevents student access to management portal', async () => {
    renderWithProviders(<AppRoutes />, '/management/dashboard');
    await waitFor(() => {
      expect(screen.getByText('Management Portal Login')).toBeInTheDocument();
    });

    window.localStorage.clear();
    seedStudentAuth();
    vi.spyOn(endpoints, 'getMySessions').mockResolvedValue([]);

    renderWithProviders(<AppRoutes />, '/management/students');
    await waitFor(() => {
      expect(screen.getByText(/Welcome, Aarav Sharma/i)).toBeInTheDocument();
    });
  });

  it('displays honest unavailable state on Dashboard when Spring Boot is offline', async () => {
    seedManagementAuth();
    vi.spyOn(endpoints, 'checkSpringBootHealth').mockResolvedValue(false);
    vi.spyOn(endpoints, 'getStudents').mockRejectedValue(new Error('Network Error'));
    vi.spyOn(endpoints, 'getAllSessions').mockRejectedValue(new Error('Network Error'));
    vi.spyOn(endpoints, 'getCurrentResources').mockRejectedValue(new Error('Go offline'));
    vi.spyOn(endpoints, 'getLiveRoutingMetrics').mockRejectedValue(new Error('Go offline'));
    vi.spyOn(endpoints, 'fetchPythonInfo').mockResolvedValue(null);
    vi.spyOn(endpoints, 'getLiveRoutingHistory').mockRejectedValue(new Error('Go offline'));

    renderWithProviders(<DashboardPage />);

    await waitFor(() => {
      expect(screen.getByText(/Spring Boot Control Plane \(:8080\) unreachable/i)).toBeInTheDocument();
    });
    expect(screen.getByText('ROUTING_DECISION')).toBeInTheDocument();
  });

  it('handles camera permission denial, requires per-session verification, and hides scores during active exam', async () => {
    vi.spyOn(endpoints, 'getSession').mockResolvedValue({
      sessionId: 'SES-LIVE-1',
      studentId: 'STU-1',
      topic: 'Operating Systems',
      status: 'ACTIVE',
      startedAt: new Date().toISOString(),
      endedAt: null,
      createdAt: new Date().toISOString(),
      proctoringRequired: true,
      questions: [
        {
          questionId: 'Q-1',
          sessionId: 'SES-LIVE-1',
          questionText: 'What is thrashing in virtual memory?',
          orderNumber: 1,
          questionType: 'THEORY',
          createdAt: new Date().toISOString(),
        },
      ],
    });
    vi.spyOn(endpoints, 'getSessionAnswers').mockResolvedValue([]);
    vi.spyOn(endpoints, 'sendLiveProctoringTelemetry').mockResolvedValue({});
    const submitSpy = vi.spyOn(endpoints, 'submitTextAnswer').mockResolvedValue({
      answerId: 'ANS-1',
      questionId: 'Q-1',
      transcript: 'Excessive paging activity.',
      durationMs: 2500,
      submittedAt: new Date().toISOString(),
      semanticScore: 84.5,
      evaluation: 'CORRECT',
      evaluationRoutingPath: 'HIGHER_CAPABILITY_LOCAL',
    });

    const getUserMediaMock = vi.fn().mockRejectedValueOnce(new Error('Permission denied by browser'));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: getUserMediaMock,
      },
    });

    renderWithProviders(
      <Routes>
        <Route path="/exam/:sessionId" element={<LiveExamPage />} />
      </Routes>,
      '/exam/SES-LIVE-1'
    );

    await waitFor(() => {
      expect(screen.getByText('What is thrashing in virtual memory?')).toBeInTheDocument();
      expect(screen.getByText('Pre-Exam Instructions & Device Verification')).toBeInTheDocument();
    });

    // Camera denial is shown clearly and Submit remains locked before device + identity verification
    fireEvent.click(screen.getByText('Enable Camera'));
    await waitFor(() => {
      expect(screen.getAllByText('Permission denied by browser').length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByText('Submit Answer')).toBeDisabled();

    // Grant mic & camera checks on retry (mock non-proctored second session for clean text submission check)
    getUserMediaMock.mockResolvedValue({
      getVideoTracks: () => [],
      getTracks: () => [{ stop: vi.fn() }],
    });
    fireEvent.click(screen.getByText('Enable Camera'));
    await waitFor(() => {
      expect(screen.getByText('Camera Ready ✓')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Test Microphone'));
    await waitFor(() => {
      expect(screen.getByText('Microphone Ready ✓')).toBeInTheDocument();
    });

    // Re-render a fresh non-proctored session where camera + mic checks unlock answering cleanly
    cleanup();
    submitSpy.mockResolvedValue({
      answerId: 'ANS-2',
      questionId: 'Q-2',
      transcript: 'Excessive paging activity.',
      durationMs: 2500,
      submittedAt: new Date().toISOString(),
      semanticScore: 84.5,
      evaluation: 'CORRECT',
      evaluationRoutingPath: 'HIGHER_CAPABILITY_LOCAL',
    });
    vi.spyOn(endpoints, 'getSession').mockResolvedValue({
      sessionId: 'SES-LIVE-2',
      studentId: 'STU-1',
      topic: 'Operating Systems',
      status: 'ACTIVE',
      startedAt: new Date().toISOString(),
      endedAt: null,
      createdAt: new Date().toISOString(),
      proctoringRequired: false,
      questions: [
        {
          questionId: 'Q-2',
          sessionId: 'SES-LIVE-2',
          questionText: 'What is a mutex?',
          orderNumber: 1,
          questionType: 'THEORY',
          createdAt: new Date().toISOString(),
        },
      ],
    });
    renderWithProviders(
      <Routes>
        <Route path="/exam/:sessionId" element={<LiveExamPage />} />
      </Routes>,
      '/exam/SES-LIVE-2'
    );
    await waitFor(() => {
      expect(screen.getByText('What is a mutex?')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Enable Camera'));
    await waitFor(() => {
      expect(screen.getByText('Camera Ready ✓')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Test Microphone'));
    await waitFor(() => {
      expect(screen.getByText('Protected')).toBeInTheDocument();
      expect(screen.queryByText('Pre-Exam Instructions & Device Verification')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Written Answer'));
    const textarea = screen.getByPlaceholderText('Type candidate viva response...');
    fireEvent.change(textarea, { target: { value: 'Excessive paging activity.' } });
    fireEvent.click(screen.getByText('Submit Answer'));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'SES-LIVE-2',
        expect.objectContaining({ questionId: 'Q-2', transcript: 'Excessive paging activity.' })
      );
      expect(screen.getByText(/Answer Submitted \(Q-2\)/i)).toBeInTheDocument();
      expect(screen.getByText('Answered & Locked')).toBeInTheDocument();
      expect(screen.getByText('Submitted & Locked')).toBeDisabled();
      expect(screen.queryByText(/Score: 84\.5/i)).not.toBeInTheDocument();
    });
  });

  it('visualizes actual Go Router decision pipeline in RoutingPage', async () => {
    vi.spyOn(endpoints, 'getCurrentResources').mockResolvedValue({
      cpuUsage: 22.5,
      ramUsage: 48.0,
      ramAvailableMb: 4100,
      gpuAvailable: false,
      networkStatus: 'GOOD',
      latencyMs: 14,
    });
    vi.spyOn(endpoints, 'getLiveRoutingHistory').mockResolvedValue({
      total: 1,
      history: [
        {
          requestId: 'REQ-RT-9',
          selectedPath: 'LIGHTWEIGHT_LOCAL',
          reasoning: 'Host selected LIGHTWEIGHT_LOCAL under RAM constraint',
          latencyMs: 65,
          estimatedCost: 0,
          feasiblePaths: ['LIGHTWEIGHT_LOCAL', 'OFFLINE_FALLBACK'],
          infeasiblePaths: { HIGHER_CAPABILITY_LOCAL: 'RAM < 2048 MB' },
          scores: { LIGHTWEIGHT_LOCAL: 0.91 },
          cacheHit: false,
          timestamp: new Date().toISOString(),
        },
      ],
    });

    renderWithProviders(<RoutingPage />);

    await waitFor(() => {
      expect(screen.getAllByText('Host selected LIGHTWEIGHT_LOCAL under RAM constraint').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('RAM < 2048 MB')).toBeInTheDocument();
      expect(screen.getByText('Score: 0.910')).toBeInTheDocument();
    });
  });

  it('traces full Viva session routing journey with plain-English explanations in RoutingPage', async () => {
    seedManagementAuth();
    vi.spyOn(endpoints, 'getAllSessions').mockResolvedValue([
      {
        sessionId: 'SES-JOURNEY-1',
        studentId: 'STU-101',
        topic: 'Operating Systems',
        status: 'ACTIVE',
        startedAt: new Date().toISOString(),
        endedAt: null,
        createdAt: new Date().toISOString(),
        questions: [],
      },
    ]);
    vi.spyOn(endpoints, 'getSessionRoutingTimeline').mockResolvedValue([
      {
        requestId: 'REQ-J1',
        workloadType: 'FACE_DETECTION',
        complexity: 'LOW',
        priority: 'HIGH',
        selectedPath: 'LIGHTWEIGHT_LOCAL',
        reasoning: 'Student vision task routed locally',
        privacyRestricted: true,
        latencyMs: 32,
        estimatedCost: 0,
        cacheHit: false,
        cpuUsage: 20,
        ramUsage: 45,
        networkStatus: 'GOOD',
        timestamp: new Date().toISOString(),
      },
      {
        requestId: 'REQ-J2',
        workloadType: 'ANSWER_EVALUATION',
        complexity: 'HIGH',
        priority: 'HIGH',
        selectedPath: 'CACHE',
        reasoning: 'Exact cache match from Go LRU cache',
        cacheHit: true,
        latencyMs: 1,
        estimatedCost: 0,
        cpuUsage: 20,
        ramUsage: 45,
        networkStatus: 'GOOD',
        timestamp: new Date().toISOString(),
      },
    ]);

    renderWithProviders(<RoutingPage />);

    await waitFor(() => {
      expect(screen.getByText(/Complete Routing Timeline · SES-JOURNEY-1/i)).toBeInTheDocument();
      expect(screen.getByText('Face Presence Check')).toBeInTheDocument();
      expect(screen.getAllByText('Semantic Answer Grading').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/LRU Cache/i).length).toBeGreaterThanOrEqual(1);
    });
  });

  it('confirms and deletes a viva session and removes it from registry', async () => {
    seedManagementAuth();
    window.localStorage.setItem('airoute_viva_known_sessions_v1', JSON.stringify(['SES-DEL-UI-1']));

    const delSession = {
      sessionId: 'SES-DEL-UI-1',
      studentId: 'STU-DEL-UI',
      topic: 'Computer Networks',
      status: 'CREATED' as const,
      startedAt: null,
      endedAt: null,
      createdAt: new Date().toISOString(),
      questions: [
        {
          questionId: 'Q-DEL-1',
          sessionId: 'SES-DEL-UI-1',
          questionText: 'Explain TCP congestion control.',
          orderNumber: 1,
          questionType: 'STANDARD',
          createdAt: new Date().toISOString(),
        },
      ],
    };
    vi.spyOn(endpoints, 'getAllSessions').mockResolvedValue([delSession]);
    vi.spyOn(endpoints, 'getSession').mockResolvedValue(delSession);
    const deleteSpy = vi.spyOn(endpoints, 'deleteSession').mockResolvedValue(undefined);

    renderWithProviders(<SessionsPage />);

    await waitFor(() => {
      expect(screen.getByText('SES-DEL-UI-1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Delete SES-DEL-UI-1' }));

    await waitFor(() => {
      expect(screen.getByText('Delete Viva Session')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Delete Session' }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('SES-DEL-UI-1');
    });

    expect(JSON.parse(window.localStorage.getItem('airoute_viva_known_sessions_v1') || '[]')).toEqual([]);
  });

  it('displays incident resolution actions and resolves flagged proctoring event in MonitoringPage', async () => {
    seedManagementAuth();
    vi.spyOn(endpoints, 'getAllSessions').mockResolvedValue([
      {
        sessionId: 'SES-MON-1',
        studentId: 'STU-101',
        topic: 'DBMS',
        status: 'ACTIVE',
        startedAt: new Date().toISOString(),
        endedAt: null,
        createdAt: new Date().toISOString(),
        questions: [],
      },
    ]);
    vi.spyOn(endpoints, 'getSessionProctoringEvents').mockResolvedValue([
      {
        eventId: 'EVT-901',
        sessionId: 'SES-MON-1',
        eventType: 'UNAUTHORIZED_OBJECT',
        severity: 'CRITICAL',
        description: 'Cell phone spotted',
        timestamp: new Date().toISOString(),
        evidenceId: 'EVD-IMG-1',
        clipEvidenceId: 'EVD-CLIP-1',
        resolutionStatus: 'OPEN',
      },
    ]);
    const resolveSpy = vi.spyOn(endpoints, 'resolveProctoringIncident').mockResolvedValue({
      eventId: 'EVT-901',
      sessionId: 'SES-MON-1',
      eventType: 'UNAUTHORIZED_OBJECT',
      severity: 'CRITICAL',
      description: 'Cell phone spotted',
      timestamp: new Date().toISOString(),
      resolutionStatus: 'RESOLVED',
      resolvedBy: 'teacher',
    });

    renderWithProviders(<MonitoringPage />);

    await waitFor(() => {
      expect(screen.getByText('Cell phone spotted')).toBeInTheDocument();
      expect(screen.getByText('OPEN')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Clip' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }));

    await waitFor(() => {
      expect(resolveSpy).toHaveBeenCalledWith('EVT-901', { status: 'RESOLVED' });
    });
  });
});
