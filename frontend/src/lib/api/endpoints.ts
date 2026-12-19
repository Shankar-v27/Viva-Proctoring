import axios from 'axios';
import { apiClient, PYTHON_INFO_URL } from './client';
import type {
  AIOrchestrationResult,
  AIRequestEntity,
  AuthResponse,
  CreateAIWorkloadRequest,
  CreateQuestionBankItemRequest,
  CreateSessionRequest,
  CreateStudentRequest,
  CreateUserRequest,
  FollowUpQuestionResponse,
  GenerateFollowUpRequest,
  GenerateQuestionsRequest,
  GoBenchmarkCompareResponse,
  GoMetricsResponse,
  GoResourceState,
  GoRoutingHistoryResponse,
  IncidentResolutionStatus,
  LoginRequest,
  ProctoringEventRequest,
  ProctoringEventResponse,
  ProctoringEventType,
  PythonServiceInfo,
  QuestionBankAIStatus,
  QuestionBankDocumentResponse,
  QuestionBankItemResponse,
  QuestionDifficulty,
  QuestionGenerationResponse,
  QuestionStatus,
  ResourceSnapshot,
  SessionRoutingRecordResponse,
  StudentResponse,
  SubmitAnswerRequest,
  UpdateStudentRequest,
  UserProfile,
  VivaAnswerResponse,
  VivaQuestionResponse,
  VivaReportResponse,
  VivaSessionResponse,
  EventSeverity,
} from '@/types/api';

// Health probes (read-only)
export async function checkSpringBootHealth(): Promise<boolean> {
  try {
    const res = await apiClient.get('/api/health', { timeout: 3500 });
    return res.status === 200;
  } catch {
    return false;
  }
}

// Authentication & Users
export async function loginManagement(payload: LoginRequest): Promise<AuthResponse> {
  const { data } = await apiClient.post<AuthResponse>('/api/auth/management/login', payload);
  return data;
}

export async function loginStudent(payload: LoginRequest): Promise<AuthResponse> {
  const { data } = await apiClient.post<AuthResponse>('/api/auth/student/login', payload);
  return data;
}

export async function getCurrentUser(): Promise<UserProfile> {
  const { data } = await apiClient.get<UserProfile>('/api/auth/me');
  return data;
}

export async function logoutUser(): Promise<void> {
  try {
    await apiClient.post('/api/auth/logout');
  } catch {
    // stateless logout
  }
}

export async function adminListUsers(): Promise<UserProfile[]> {
  const { data } = await apiClient.get<UserProfile[]>('/api/admin/users');
  return data;
}

export async function adminCreateUser(payload: CreateUserRequest): Promise<UserProfile> {
  const { data } = await apiClient.post<UserProfile>('/api/admin/users', payload);
  return data;
}

export async function adminUpdateUserStatus(userId: string, active: boolean): Promise<UserProfile> {
  const { data } = await apiClient.patch<UserProfile>(`/api/admin/users/${encodeURIComponent(userId)}/status`, { active });
  return data;
}

export async function fetchPythonInfo(): Promise<PythonServiceInfo | null> {
  try {
    const res = await axios.get<PythonServiceInfo>(`${PYTHON_INFO_URL}/info`, { timeout: 5000 });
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
export async function getStudents(query?: string): Promise<StudentResponse[]> {
  const { data } = await apiClient.get<StudentResponse[]>('/api/students', {
    params: query ? { q: query } : undefined,
  });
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

export async function updateStudent(studentId: string, payload: UpdateStudentRequest): Promise<StudentResponse> {
  const { data } = await apiClient.patch<StudentResponse>(`/api/students/${encodeURIComponent(studentId)}`, payload);
  return data;
}

export async function bulkCreateStudentsCsv(file: File): Promise<{
  createdCount: number;
  skippedCount: number;
  created: StudentResponse[];
  skipped: string[];
}> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await apiClient.post('/api/students/bulk', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function uploadStudentPhoto(studentId: string, photo: File | Blob): Promise<StudentResponse> {
  const form = new FormData();
  form.append('photo', photo, photo instanceof File ? photo.name : `${studentId}.jpg`);
  const { data } = await apiClient.post<StudentResponse>(
    `/api/students/${encodeURIComponent(studentId)}/photo`,
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } }
  );
  return data;
}

// Viva Sessions
export async function getAllSessions(): Promise<VivaSessionResponse[]> {
  const { data } = await apiClient.get<VivaSessionResponse[]>('/api/viva/sessions');
  return data;
}

export async function getMySessions(): Promise<VivaSessionResponse[]> {
  const { data } = await apiClient.get<VivaSessionResponse[]>('/api/viva/sessions/my');
  return data;
}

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

export async function transcribeSessionAudioPreview(
  sessionId: string,
  params: {
    questionId?: string;
    audio: Blob;
    filename?: string;
    language?: string;
    durationMs?: number;
  }
): Promise<import('@/types/api').AudioTranscribePreviewResponse> {
  const form = new FormData();
  if (params.questionId) form.append('questionId', params.questionId);
  form.append('audio', params.audio, params.filename || 'answer.webm');
  if (params.language) form.append('language', params.language);
  if (params.durationMs != null && params.durationMs > 0) {
    form.append('durationMs', String(Math.round(params.durationMs)));
  }

  const { data } = await apiClient.post<import('@/types/api').AudioTranscribePreviewResponse>(
    `/api/viva/sessions/${encodeURIComponent(sessionId)}/transcribe`,
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } }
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
    durationMs?: number;
  }
): Promise<VivaAnswerResponse> {
  const form = new FormData();
  form.append('questionId', params.questionId);
  form.append('audio', params.audio, params.filename || 'answer.webm');
  if (params.language) form.append('language', params.language);
  if (params.referenceAnswer) form.append('referenceAnswer', params.referenceAnswer);
  if (params.durationMs != null && params.durationMs > 0) {
    form.append('durationMs', String(Math.round(params.durationMs)));
  }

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
  persistNormal?: boolean;
  recordIncident?: boolean;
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
  if (params.persistNormal !== undefined) form.append('persistNormal', String(params.persistNormal));
  if (params.recordIncident !== undefined) form.append('recordIncident', String(params.recordIncident));

  const { data } = await apiClient.post<ProctoringEventResponse>('/api/proctoring/analyze', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function getSessionProctoringEvents(sessionId: string): Promise<ProctoringEventResponse[]> {
  const { data } = await apiClient.get<ProctoringEventResponse[]>(`/api/proctoring/${encodeURIComponent(sessionId)}`);
  return data;
}

export async function attachIncidentVideoClip(
  eventId: string,
  clip: Blob,
  filename = 'incident-clip.webm'
): Promise<ProctoringEventResponse> {
  const form = new FormData();
  form.append('clip', clip, filename);
  const { data } = await apiClient.post<ProctoringEventResponse>(
    `/api/proctoring/events/${encodeURIComponent(eventId)}/clip`,
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } }
  );
  return data;
}

export async function resolveProctoringIncident(
  eventId: string,
  payload: { status: IncidentResolutionStatus; resolutionNote?: string }
): Promise<ProctoringEventResponse> {
  const { data } = await apiClient.patch<ProctoringEventResponse>(
    `/api/proctoring/events/${encodeURIComponent(eventId)}/resolve`,
    payload
  );
  return data;
}

export async function sendLiveProctoringTelemetry(
  sessionId: string,
  payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const { data } = await apiClient.post<Record<string, unknown>>(
    `/api/proctoring/${encodeURIComponent(sessionId)}/telemetry`,
    payload
  );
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

// Question Bank & PDF Generation
export async function listQuestionBankPdfs(): Promise<QuestionBankDocumentResponse[]> {
  const { data } = await apiClient.get<QuestionBankDocumentResponse[]>('/api/question-bank/pdfs');
  return data;
}

export async function uploadQuestionBankPdf(file: File, subject?: string): Promise<QuestionBankDocumentResponse> {
  const form = new FormData();
  form.append('file', file);
  if (subject) form.append('subject', subject);
  const { data } = await apiClient.post<QuestionBankDocumentResponse>('/api/question-bank/pdfs', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function listQuestionBankItems(params?: {
  subject?: string;
  topic?: string;
  difficulty?: QuestionDifficulty;
  status?: QuestionStatus;
  sourceDocumentId?: string;
  q?: string;
}): Promise<QuestionBankItemResponse[]> {
  const { data } = await apiClient.get<QuestionBankItemResponse[]>('/api/question-bank/questions', { params });
  return data;
}

export async function createQuestionBankItem(
  payload: CreateQuestionBankItemRequest
): Promise<QuestionBankItemResponse> {
  const { data } = await apiClient.post<QuestionBankItemResponse>('/api/question-bank/questions', payload);
  return data;
}

export async function updateQuestionBankItem(
  questionId: string,
  payload: CreateQuestionBankItemRequest
): Promise<QuestionBankItemResponse> {
  const { data } = await apiClient.put<QuestionBankItemResponse>(
    `/api/question-bank/questions/${encodeURIComponent(questionId)}`,
    payload
  );
  return data;
}

export async function approveQuestionBankItem(questionId: string): Promise<QuestionBankItemResponse> {
  const { data } = await apiClient.post<QuestionBankItemResponse>(
    `/api/question-bank/questions/${encodeURIComponent(questionId)}/approve`
  );
  return data;
}

export async function archiveQuestionBankItem(questionId: string): Promise<QuestionBankItemResponse> {
  const { data } = await apiClient.post<QuestionBankItemResponse>(
    `/api/question-bank/questions/${encodeURIComponent(questionId)}/archive`
  );
  return data;
}

export async function deleteQuestionBankDraft(questionId: string): Promise<void> {
  await apiClient.delete(`/api/question-bank/questions/${encodeURIComponent(questionId)}`);
}

export async function getQuestionBankAIStatus(): Promise<QuestionBankAIStatus> {
  const { data } = await apiClient.get<QuestionBankAIStatus>('/api/question-bank/ai-status');
  return data;
}

export async function generateQuestionBankItems(
  payload: GenerateQuestionsRequest
): Promise<QuestionGenerationResponse> {
  const { data } = await apiClient.post<QuestionGenerationResponse>('/api/question-bank/generate', payload);
  return data;
}

export async function importQuestionsFromPdf(
  docId: string,
  options?: {
    subject?: string;
    topic?: string;
    difficulty?: QuestionDifficulty;
    questionFormat?: string;
    marksPerQuestion?: number;
    autoApprove?: boolean;
    maxImport?: number;
  }
): Promise<import('@/types/api').DirectPdfImportResult> {
  const { data } = await apiClient.post<import('@/types/api').DirectPdfImportResult>(
    `/api/question-bank/pdfs/${encodeURIComponent(docId)}/import`,
    options ?? {}
  );
  return data;
}

export async function approveQuestionBankBulk(options: {
  questionIds?: string[];
  sourceDocumentId?: string;
  approveAllDrafts?: boolean;
}): Promise<import('@/types/api').BulkApproveResult> {
  const { data } = await apiClient.post<import('@/types/api').BulkApproveResult>(
    '/api/question-bank/questions/approve-bulk',
    options
  );
  return data;
}

export async function enrichMissingReferenceAnswers(options?: {
  questionIds?: string[];
  sourceDocumentId?: string;
  batchSize?: number;
}): Promise<import('@/types/api').EnrichAnswersResult> {
  const { data } = await apiClient.post<import('@/types/api').EnrichAnswersResult>(
    '/api/question-bank/enrich-answers',
    options ?? {}
  );
  return data;
}

export async function getAdaptiveProfiles(): Promise<import('@/types/api').AdaptiveProfilesSnapshot> {
  const { data } = await apiClient.get<import('@/types/api').AdaptiveProfilesSnapshot>(
    '/api/routing/adaptive/profiles'
  );
  return data;
}

export async function getAdmissionStatus(): Promise<import('@/types/api').AdmissionStatusSnapshot> {
  const { data } = await apiClient.get<import('@/types/api').AdmissionStatusSnapshot>(
    '/api/routing/admission/status'
  );
  return data;
}
