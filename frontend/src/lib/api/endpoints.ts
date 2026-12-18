import axios from 'axios';
import { apiClient, PYTHON_INFO_URL } from './client';
import type {
  AIOrchestrationResult,
  AIRequestEntity,
  CreateAIWorkloadRequest,
  CreateSessionRequest,
  CreateStudentRequest,
  FollowUpQuestionResponse,
  GenerateFollowUpRequest,
  GoBenchmarkCompareResponse,
  GoMetricsResponse,
  GoResourceState,
  GoRoutingHistoryResponse,
  ProctoringEventRequest,
  ProctoringEventResponse,
  ProctoringEventType,
  PythonServiceInfo,
  ResourceSnapshot,
  SessionRoutingRecordResponse,
  StudentResponse,
  SubmitAnswerRequest,
  VivaAnswerResponse,
  VivaQuestionResponse,
  VivaReportResponse,
  VivaSessionResponse,
  EventSeverity,
} from '@/types/api';

// Health probes (read-only)
export async function checkSpringBootHealth(): Promise<boolean> {
  try {
    const res = await apiClient.get('/v3/api-docs', { timeout: 3500 });
    return res.status === 200;
  } catch {
    return false;
  }
}

export async function fetchPythonInfo(): Promise<PythonServiceInfo | null> {
  try {
    const res = await axios.get<PythonServiceInfo>(`${PYTHON_INFO_URL}/info`, { timeout: 3500 });
    return res.data;
  } catch {
    return null;
  }
}

export async function checkPythonHealth(): Promise<boolean> {
  try {
    const res = await axios.get(`${PYTHON_INFO_URL}/health`, { timeout: 3000 });
    return res.status === 200;
  } catch {
    return false;
  }
}

// Students
export async function getStudents(): Promise<StudentResponse[]> {
  const { data } = await apiClient.get<StudentResponse[]>('/api/students');
  return data;
}

export async function getStudent(studentId: string): Promise<StudentResponse> {
  const { data } = await apiClient.get<StudentResponse>(`/api/students/${encodeURIComponent(studentId)}`);
  return data;
}

export async function createStudent(payload: CreateStudentRequest): Promise<StudentResponse> {
  const { data } = await apiClient.post<StudentResponse>('/api/students', payload);
  return data;
}

// Viva Sessions
export async function createSession(payload: CreateSessionRequest): Promise<VivaSessionResponse> {
  const { data } = await apiClient.post<VivaSessionResponse>('/api/viva/sessions', payload);
  return data;
}

export async function getSession(sessionId: string): Promise<VivaSessionResponse> {
  const { data } = await apiClient.get<VivaSessionResponse>(`/api/viva/sessions/${encodeURIComponent(sessionId)}`);
  return data;
}

export async function startSession(sessionId: string): Promise<VivaSessionResponse> {
  const { data } = await apiClient.post<VivaSessionResponse>(`/api/viva/sessions/${encodeURIComponent(sessionId)}/start`);
  return data;
}

export async function completeSession(sessionId: string): Promise<VivaSessionResponse> {
  const { data } = await apiClient.post<VivaSessionResponse>(`/api/viva/sessions/${encodeURIComponent(sessionId)}/complete`);
  return data;
}

export async function deleteSession(sessionId: string): Promise<void> {
  await apiClient.delete(`/api/viva/sessions/${encodeURIComponent(sessionId)}`);
}

export async function getSessionQuestions(sessionId: string): Promise<VivaQuestionResponse[]> {
  const { data } = await apiClient.get<VivaQuestionResponse[]>(`/api/viva/sessions/${encodeURIComponent(sessionId)}/questions`);
  return data;
}

export async function getSessionAnswers(sessionId: string): Promise<VivaAnswerResponse[]> {
  const { data } = await apiClient.get<VivaAnswerResponse[]>(`/api/viva/sessions/${encodeURIComponent(sessionId)}/answers`);
  return data;
}

export async function submitTextAnswer(sessionId: string, payload: SubmitAnswerRequest): Promise<VivaAnswerResponse> {
  const { data } = await apiClient.post<VivaAnswerResponse>(
    `/api/viva/sessions/${encodeURIComponent(sessionId)}/answers`,
    payload
  );
  return data;
}

export async function submitAudioAnswer(
  sessionId: string,
  params: {
    questionId: string;
    audio: Blob;
    filename?: string;
    language?: string;
    referenceAnswer?: string;
  }
): Promise<VivaAnswerResponse> {
  const form = new FormData();
  form.append('questionId', params.questionId);
  form.append('audio', params.audio, params.filename || 'answer.webm');
  if (params.language) form.append('language', params.language);
  if (params.referenceAnswer) form.append('referenceAnswer', params.referenceAnswer);

  const { data } = await apiClient.post<VivaAnswerResponse>(
    `/api/viva/sessions/${encodeURIComponent(sessionId)}/answers/audio`,
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } }
  );
  return data;
}

export async function generateFollowUp(
  sessionId: string,
  payload?: GenerateFollowUpRequest
): Promise<FollowUpQuestionResponse> {
  const { data } = await apiClient.post<FollowUpQuestionResponse>(
    `/api/viva/sessions/${encodeURIComponent(sessionId)}/followup`,
    payload || {}
  );
  return data;
}

// Proctoring & Evidence
export async function recordProctoringEvent(payload: ProctoringEventRequest): Promise<ProctoringEventResponse> {
  const { data } = await apiClient.post<ProctoringEventResponse>('/api/proctoring/events', payload);
  return data;
}

export async function analyzeProctoringImage(params: {
  sessionId: string;
  eventType: ProctoringEventType;
  image: Blob;
  filename?: string;
  referenceImage?: Blob;
  severity?: EventSeverity;
  description?: string;
}): Promise<ProctoringEventResponse> {
  const form = new FormData();
  form.append('sessionId', params.sessionId);
  form.append('eventType', params.eventType);
  form.append('image', params.image, params.filename || 'frame.jpg');
  if (params.referenceImage) {
    form.append('referenceImage', params.referenceImage, 'reference.jpg');
  }
  if (params.severity) form.append('severity', params.severity);
  if (params.description) form.append('description', params.description);

  const { data } = await apiClient.post<ProctoringEventResponse>('/api/proctoring/analyze', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function getSessionProctoringEvents(sessionId: string): Promise<ProctoringEventResponse[]> {
  const { data } = await apiClient.get<ProctoringEventResponse[]>(`/api/proctoring/${encodeURIComponent(sessionId)}`);
  return data;
}

export function getEvidenceDownloadUrl(evidenceId: string): string {
  return `${apiClient.defaults.baseURL || ''}/api/proctoring/evidence/${encodeURIComponent(evidenceId)}`;
}

// AI Requests & Routing Intelligence
export async function submitAIWorkload(payload: CreateAIWorkloadRequest): Promise<AIOrchestrationResult> {
  const { data } = await apiClient.post<AIOrchestrationResult>('/api/ai/requests', payload);
  return data;
}

export async function getAIRequestStatus(requestId: string): Promise<AIRequestEntity> {
  const { data } = await apiClient.get<AIRequestEntity>(`/api/ai/requests/${encodeURIComponent(requestId)}`);
  return data;
}

export async function getCurrentResources(): Promise<GoResourceState> {
  const { data } = await apiClient.get<GoResourceState>('/api/resources/current');
  return data;
}

export async function getSessionResourceSnapshots(sessionId: string): Promise<ResourceSnapshot[]> {
  const { data } = await apiClient.get<ResourceSnapshot[]>(`/api/resources/${encodeURIComponent(sessionId)}`);
  return data;
}

export async function getSessionRoutingTimeline(sessionId: string): Promise<SessionRoutingRecordResponse[]> {
  const { data } = await apiClient.get<SessionRoutingRecordResponse[]>(`/api/routing/${encodeURIComponent(sessionId)}`);
  return data;
}

export async function getLiveRoutingMetrics(): Promise<GoMetricsResponse> {
  const { data } = await apiClient.get<GoMetricsResponse>('/api/routing/live/metrics');
  return data;
}

export async function getLiveRoutingHistory(limit = 100, workload?: string): Promise<GoRoutingHistoryResponse> {
  const { data } = await apiClient.get<GoRoutingHistoryResponse>('/api/routing/live/history', {
    params: { limit, ...(workload ? { workload } : {}) },
  });
  return data;
}

export async function compareBenchmark(
  fixedPath = 'HIGHER_CAPABILITY_LOCAL',
  requestBody?: Record<string, unknown>
): Promise<GoBenchmarkCompareResponse> {
  const { data } = await apiClient.post<GoBenchmarkCompareResponse>(
    '/api/benchmark/compare',
    requestBody || null,
    { params: { fixedPath } }
  );
  return data;
}

export async function simulateGoCondition(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data } = await apiClient.post<Record<string, unknown>>('/api/benchmark/simulate', payload);
  return data;
}

// Consolidated Reports
export async function getSessionReport(sessionId: string): Promise<VivaReportResponse> {
  const { data } = await apiClient.get<VivaReportResponse>(`/api/reports/${encodeURIComponent(sessionId)}`);
  return data;
}
