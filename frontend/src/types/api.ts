export type ExecutionPath =
  | 'LIGHTWEIGHT_LOCAL'
  | 'HIGHER_CAPABILITY_LOCAL'
  | 'LOCAL_MODEL'
  | 'CLOUD_API'
  | 'CACHE'
  | 'SIMULATED_CLOUD'
  | 'OFFLINE_FALLBACK';

export type WorkloadType =
  | 'IDENTITY_VERIFICATION'
  | 'FACE_DETECTION'
  | 'MULTIPLE_FACE_DETECTION'
  | 'STUDENT_ABSENCE_DETECTION'
  | 'OBJECT_DETECTION'
  | 'SPEECH_TO_TEXT'
  | 'ANSWER_EVALUATION'
  | 'COMMUNICATION_ANALYSIS'
  | 'FOLLOW_UP_GENERATION'
  | 'QUESTION_GENERATION';

export type QuestionDifficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type QuestionStatus = 'DRAFT' | 'APPROVED' | 'ARCHIVED';
export type DocumentStatus = 'UPLOADED' | 'EXTRACTED' | 'OCR_EXTRACTED' | 'FAILED';

export interface QuestionBankDocumentResponse {
  docId: string;
  originalFilename: string;
  fileSizeBytes: number;
  sha256: string;
  subject?: string | null;
  status: DocumentStatus;
  extractionMethod?: string | null;
  pageCount?: number | null;
  scannedPdf: boolean;
  extractedTextPreview?: string | null;
  extractedText?: string | null;
  charCount?: number;
  errorMessage?: string | null;
  uploadedBy?: string | null;
  createdAt: string;
}

export interface QuestionBankItemResponse {
  questionId: string;
  subject: string;
  topic: string;
  difficulty: QuestionDifficulty;
  questionFormat: string;
  questionText: string;
  expectedAnswer?: string | null;
  maxMarks: number;
  evaluationRubric?: string | null;
  status: QuestionStatus;
  sourceType: string;
  sourceDocumentId?: string | null;
  generationPath?: string | null;
  createdBy?: string | null;
  approvedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateQuestionBankItemRequest {
  subject: string;
  topic: string;
  difficulty: QuestionDifficulty;
  questionFormat: string;
  questionText: string;
  expectedAnswer?: string;
  maxMarks: number;
  evaluationRubric?: string;
  sourceDocumentId?: string;
}

export interface GenerateQuestionsRequest {
  subject: string;
  topic: string;
  difficulty: QuestionDifficulty;
  count: number;
  questionFormat: string;
  marksPerQuestion: number;
  evaluationRubric?: string;
  sourceType: 'TOPIC' | 'PDF_DOCUMENT' | 'EXISTING_BANK';
  sourceDocumentId?: string;
  sourceQuestionIds?: string[];
  executionMode: 'CLOUD_API' | 'LOCAL_MODEL';
}

export interface QuestionGenerationResponse {
  requestId: string;
  selectedPath: string;
  reasoning: string;
  provider?: string | null;
  model?: string | null;
  routingLatencyMs?: number | null;
  aiInferenceLatencyMs?: number | null;
  estimatedCost?: number | null;
  questions: QuestionBankItemResponse[];
}

export interface QuestionBankAIStatus {
  cloud: {
    configured: boolean;
    provider: string;
    model: string;
    reason: string;
  };
  ollama: {
    available: boolean;
    reachable: boolean;
    installedModels: string[];
    selectedModel?: string | null;
    error?: string | null;
  };
  goRouter: Record<string, unknown>;
}

export interface DirectPdfImportResult {
  docId: string;
  filename: string;
  detectedCount: number;
  importedCount: number;
  skippedDuplicates: number;
  autoApproved: boolean;
  questions: QuestionBankItemResponse[];
}

export interface BulkApproveResult {
  approvedCount: number;
  questions: QuestionBankItemResponse[];
}

export interface EnrichAnswersResult {
  enrichedCount: number;
  remainingMissingCount: number;
  requestId?: string;
  selectedPath: string;
  provider?: string | null;
  model?: string | null;
  routingLatencyMs?: number | null;
  aiInferenceLatencyMs?: number | null;
  questions: QuestionBankItemResponse[];
}

export interface AudioTranscribePreviewResponse {
  transcript: string;
  confidence: number;
  durationMs: number;
  language: string;
  model?: string | null;
  device?: string | null;
  routingPath?: string | null;
  status: string;
}

export type Complexity = 'LOW' | 'MEDIUM' | 'HIGH';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH';
export type SessionStatus = 'CREATED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export type ProctoringEventType =
  | 'IDENTITY_VERIFIED'
  | 'IDENTITY_FAILED'
  | 'FACE_ABSENT'
  | 'FACE_OCCLUDED'
  | 'LOOKING_AWAY'
  | 'MULTIPLE_FACE'
  | 'UNAUTHORIZED_OBJECT'
  | 'TAB_SWITCH'
  | 'FULLSCREEN_EXIT'
  | 'NORMAL';

export type EventSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export type WebSocketEventType =
  | 'RESOURCE_UPDATE'
  | 'AI_REQUEST_CREATED'
  | 'ROUTING_DECISION'
  | 'AI_REQUEST_STARTED'
  | 'AI_REQUEST_COMPLETED'
  | 'PROCTORING_EVENT'
  | 'TRANSCRIPT_UPDATE'
  | 'ANSWER_EVALUATION'
  | 'CACHE_HIT'
  | 'FALLBACK_ACTIVATED'
  | 'VIVA_COMPLETED';

export interface ApiErrorResponse {
  timestamp?: string;
  status: number;
  error: string;
  message: string;
  path?: string;
}

export type Role = 'ADMIN' | 'TEACHER' | 'STUDENT';

export interface UserProfile {
  userId: string;
  username: string;
  email?: string | null;
  fullName: string;
  role: Role;
  studentId?: string | null;
  active: boolean;
  createdAt?: string;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  tokenType: string;
  expiresAt: string;
  user: UserProfile;
}

export interface CreateUserRequest {
  username: string;
  email?: string;
  fullName: string;
  password: string;
  role: 'ADMIN' | 'TEACHER';
}

export interface StudentResponse {
  studentId: string;
  name: string;
  email?: string | null;
  department?: string | null;
  active?: boolean;
  enrollmentPhotoUploaded?: boolean;
  createdAt: string;
}

export interface CreateStudentRequest {
  studentId: string;
  name: string;
  email?: string;
  department?: string;
  password?: string;
}

export interface UpdateStudentRequest {
  name?: string;
  email?: string;
  department?: string;
  active?: boolean;
}

export interface CreateQuestionRequest {
  questionId?: string;
  questionText: string;
  orderNumber: number;
  questionType?: string;
  referenceAnswer?: string;
}

export interface CreateSessionRequest {
  sessionId?: string;
  studentId: string;
  topic: string;
  questions?: CreateQuestionRequest[];
  questionBankIds?: string[];
  sourceDocumentId?: string;
  randomizeFromBank?: boolean;
  timeLimitMinutes?: number;
  maxQuestions?: number;
  maxFollowups?: number;
  proctoringRequired?: boolean;
}

export interface VivaQuestionResponse {
  questionId: string;
  sessionId: string;
  questionText: string;
  orderNumber: number;
  questionType: string;
  referenceAnswer?: string;
  createdAt: string;
}

export interface VivaSessionResponse {
  sessionId: string;
  studentId: string;
  topic: string;
  status: SessionStatus;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  timeLimitMinutes?: number | null;
  maxQuestions?: number | null;
  maxFollowups?: number | null;
  proctoringRequired?: boolean | null;
  questions: VivaQuestionResponse[];
}

export interface SubmitAnswerRequest {
  answerId?: string;
  questionId: string;
  transcript?: string;
  durationMs?: number;
  audioBase64?: string;
  referenceAnswer?: string;
  language?: string;
}

export type IncidentResolutionStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED';

export interface CommunicationContinuity {
  measurementBasis?: string;
  activeSpeechMs?: number | null;
  longestPauseMs?: number | null;
  continuityRatio?: number;
  segmentCount?: number;
}

export interface CommunicationGrammarIndicators {
  measurementBasis?: string;
  sentenceCount?: number;
  avgWordsPerSentence?: number;
  repeatedWordCount?: number;
  shortFragmentCount?: number;
  capitalizedSentenceRatio?: number;
  note?: string;
}

export interface CommunicationMetricsPayload {
  speakingDurationMs?: number;
  wordCount?: number;
  wordsPerMinute?: number;
  fillerWordCount?: number;
  pauseCount?: number;
  fillerWordsMatched?: Record<string, number>;
  configuredFillerWords?: string[];
  speakingContinuity?: CommunicationContinuity;
  grammarIndicators?: CommunicationGrammarIndicators;
  measurementDisclaimer?: string;
  processingTimeMs?: number;
  model?: string;
  device?: string;
  status?: string;
  memoryIntensive?: boolean;
  [key: string]: unknown;
}

export interface VivaAnswerResponse {
  answerId: string;
  questionId: string;
  transcript: string;
  durationMs: number | null;
  submittedAt: string;
  semanticScore?: number;
  evaluation?: string;
  feedback?: string;
  evaluationRoutingPath?: ExecutionPath | string;
  communicationMetrics?: CommunicationMetricsPayload;
}

export interface GenerateFollowUpRequest {
  questionId?: string;
  questionText?: string;
  studentAnswer?: string;
  topic?: string;
  depth?: string;
}

export interface FollowUpQuestionResponse {
  questionId: string;
  sessionId: string;
  questionText: string;
  orderNumber: number;
  questionType: string;
  createdAt: string;
  source?: string;
  routingPath?: ExecutionPath | string;
  model?: string;
  device?: string;
  fallbackReason?: string;
  processingTimeMs?: number;
}

export interface VisionAnalysisPayload {
  verified?: boolean;
  faceCount?: number;
  detectedObjects?: string[];
  confidence?: number;
  status?: string;
  facesDetected?: number;
  multipleFaces?: boolean;
  facePresent?: boolean;
  faceOccluded?: boolean;
  lookingAway?: boolean;
  occlusionReason?: string | null;
  gazeDirection?: string | null;
  headYawDeg?: number | null;
  headPitchDeg?: number | null;
  method?: string;
  reason?: string;
  processingTimeMs?: number;
  model?: string;
  device?: string;
  [key: string]: unknown;
}

export interface ProctoringEventRequest {
  sessionId: string;
  eventType: ProctoringEventType;
  severity?: EventSeverity;
  description?: string;
  evidenceBase64?: string;
  referenceImageBase64?: string;
  candidateId?: string;
  fileName?: string;
  fileType?: string;
}

export interface ProctoringEventResponse {
  eventId: string | null;
  sessionId: string;
  eventType: ProctoringEventType;
  severity: EventSeverity;
  description: string;
  timestamp: string;
  evidenceId?: string | null;
  evidenceUrl?: string | null;
  clipEvidenceId?: string | null;
  clipEvidenceUrl?: string | null;
  visionAnalysis?: VisionAnalysisPayload | Record<string, unknown>;
  routingPath?: ExecutionPath | string;
  resolutionStatus?: IncidentResolutionStatus;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
}

export interface LiveSessionTelemetryPayload {
  telemetry: true;
  sessionId: string;
  studentId?: string;
  cameraStatus?: string;
  micStatus?: string;
  recording?: boolean;
  identityVerified?: boolean;
  currentQuestionIndex?: number;
  totalQuestions?: number;
  currentQuestionId?: string | null;
  updatedAt?: string;
}

export interface GoResourceState {
  cpuUsage: number;
  ramUsage: number;
  ramTotalMb?: number;
  ramAvailableMb: number;
  gpuAvailable: boolean;
  gpuUsage?: number;
  gpuMemoryMb?: number;
  networkStatus: string;
  latencyMs: number;
  bandwidthKbps?: number;
  cpuPressure?: string;
  ramPressure?: string;
  isSimulated?: boolean;
  timestamp?: string;
}

export interface ResourceSnapshot {
  id: number;
  requestId: string;
  cpuUsage: number;
  ramUsage: number;
  ramAvailableMb: number;
  gpuAvailable: boolean;
  gpuUsage?: number | null;
  networkStatus: string;
  networkLatencyMs: number;
  bandwidthMbps?: number | null;
  timestamp: string;
}

export interface GoScoreBreakdown {
  totalScore?: number;
  latencyScore?: number;
  resourceScore?: number;
  capabilityScore?: number;
  costScore?: number;
  [key: string]: unknown;
}

export interface GoExecutionResult {
  requestId?: string;
  selectedPath?: string;
  executionMs?: number;
  success?: boolean;
  cached?: boolean;
  output?: Record<string, unknown>;
  errorMessage?: string;
  [key: string]: unknown;
}

export interface GoRouteResponse {
  requestId: string;
  selectedPath: ExecutionPath;
  reasoning: string;
  reasonCode?: string;
  privacyRestricted?: boolean;
  fallbackUsed?: boolean;
  providerOrModel?: string;
  routingLatencyMs?: number;
  latencyMs: number;
  estimatedCost: number;
  resourceState?: GoResourceState;
  scores?: Record<string, number>;
  scoreDetails?: Record<string, GoScoreBreakdown>;
  feasiblePaths?: string[];
  infeasiblePaths?: Record<string, string>;
  cacheHit: boolean;
  executionResult?: GoExecutionResult;
  timestamp: string;
}

export interface GoMetricsResponse {
  totalRequests: number;
  localRequests: number;
  cloudQuestionGenRequests?: number;
  cacheHits: number;
  fallbackRequests: number;
  simulatedCloudRequests: number;
  failedRequests: number;
  privacyBlockedCloudCount?: number;
  averageRoutingLatencyMs?: number;
  averageLatency: number;
  peakCPU: number;
  peakRAM: number;
  resourceAdaptationEvents: number;
  averageEstimatedCost: number;
  totalEstimatedCost: number;
  quotaRemaining?: number;
  quotaLimit?: number;
  quotaUsed?: number;
}

export interface GoRoutingHistoryResponse {
  total: number;
  history: GoRouteResponse[];
}

export interface GoBenchmarkCompareResponse {
  workloadType: string;
  complexity: string;
  priority: string;
  simulatedCondition: string;
  aiRouteSelectedPath: ExecutionPath | string;
  aiRouteLatencyMs: number;
  aiRouteCost: number;
  aiRouteSuccess: boolean;
  aiRouteReasoning: string;
  baselineFixedPath: string;
  baselineLatencyMs: number;
  baselineCost: number;
  baselineSuccess: boolean;
  baselineFailureReason?: string;
  latencyDeltaMs: number;
  costDelta: number;
  adaptationObserved: boolean;
  analysis: string;
}

export interface SessionRoutingRecordResponse {
  requestId: string;
  workloadType: WorkloadType | string;
  complexity: Complexity | string;
  priority: Priority | string;
  selectedPath: ExecutionPath;
  reasoning: string;
  reasonCode?: string;
  privacyRestricted?: boolean;
  fallbackUsed?: boolean;
  providerOrModel?: string;
  routingLatencyMs?: number;
  latencyMs: number;
  estimatedCost: number;
  cacheHit: boolean | null;
  cpuUsage: number | null;
  ramUsage: number | null;
  networkStatus: string | null;
  timestamp: string;
}

export interface AIRequestEntity {
  id: number;
  requestId: string;
  sessionId: string;
  workloadType: WorkloadType;
  complexity: Complexity;
  priority: Priority;
  status: string;
  createdAt: string;
  completedAt?: string | null;
}

export interface RoutingDecisionEntity {
  id: number;
  requestId: string;
  selectedPath: ExecutionPath;
  reasoning: string;
  latencyMs: number;
  estimatedCost: number;
  cacheHit: boolean | null;
  timestamp: string;
}

export interface AIOrchestrationResult {
  aiRequest: AIRequestEntity;
  routingDecision: RoutingDecisionEntity;
  resourceSnapshot?: ResourceSnapshot | null;
  executionOutput: Record<string, unknown>;
  goRouteResponse?: GoRouteResponse;
  routingLatencyMs?: number | null;
  queueWaitMs?: number | null;
  aiInferenceLatencyMs?: number | null;
  totalLatencyMs?: number | null;
  predictedLatencyMs?: number | null;
  adaptiveInfluenced?: boolean | null;
  admissionStatus?: string | null;
}

export interface CreateAIWorkloadRequest {
  sessionId: string;
  workloadType: WorkloadType;
  complexity?: Complexity;
  priority?: Priority;
  payload?: Record<string, unknown>;
}

export interface DecisionTimelineEntry {
  requestId: string;
  workloadType: string;
  complexity: string;
  priority: string;
  selectedPath: ExecutionPath;
  reasoning: string;
  latencyMs: number;
  estimatedCost: number;
  cacheHit: boolean | null;
  cpuUsage: number | null;
  ramUsage: number | null;
  networkStatus: string | null;
  timestamp: string;
}

export interface VivaReportResponse {
  reportId: string;
  sessionId: string;
  generatedAt: string;
  vivaResults: {
    student: StudentResponse;
    topic: string;
    sessionStatus: string;
    startedAt: string | null;
    endedAt: string | null;
    overallScore: number;
    evaluatorSummary: string;
    questionCount: number;
    answeredCount: number;
    answers: VivaAnswerResponse[];
    proctoringEvents: ProctoringEventResponse[];
    communicationMetrics?: CommunicationMetricsPayload | null;
  };
  aiRoutingResults: {
    totalAIRequests: number;
    localExecutions: number;
    cacheHits: number;
    fallbackExecutions: number;
    simulatedCloudExecutions: number;
    averageLatencyMs: number;
    totalEstimatedCost: number;
    peakCPU: number;
    peakRAM: number;
    proctoringEventCount: number;
    timeline: DecisionTimelineEntry[];
  };
}

export interface VivaWebSocketEvent {
  eventType: WebSocketEventType;
  timestamp: string;
  sessionId: string | null;
  requestId: string | null;
  payload: unknown;
}

export interface PythonServiceInfo {
  service: string;
  device?: string;
  services?: string[];
  models?: Record<string, unknown>;
  offlineMode?: boolean;
  status?: string;
}

export type AdaptiveMaturity =
  | 'COLD_START'
  | 'INSUFFICIENT_SAMPLES'
  | 'WARM'
  | 'MATURE';

export interface AdaptivePerformanceProfile {
  key: string;
  workload_type: string;
  selected_path: ExecutionPath;
  model_identifier: string;
  sample_count: number;
  success_count: number;
  failure_count: number;
  recent_failure_count: number;
  base_latency_ms: number;
  ewma_latency_ms: number;
  blended_latency_ms: number;
  p50_latency_ms: number;
  p95_latency_ms: number;
  last_predicted_latency_ms: number;
  observed_success_rate: number;
  base_memory_mb: number;
  ewma_memory_delta_mb: number;
  estimated_memory_mb: number;
  memory_sample_count: number;
  blend_weight: number;
  maturity: AdaptiveMaturity;
  influenced_decisions: number;
  simulated_sample_count: number;
  last_failure_category?: string;
  last_updated: string;
}

export interface AdaptiveProfilesSnapshot {
  enabled: boolean;
  total_feedback_events: number;
  duplicate_events: number;
  rejected_events: number;
  profile_count: number;
  ewma_alpha: number;
  min_samples_for_blend: number;
  mature_sample_count: number;
  persistence_path?: string;
  last_persisted_at?: string;
  profiles: AdaptivePerformanceProfile[];
}

export type SchedulerPriorityTier = 'CRITICAL' | 'HIGH' | 'NORMAL' | 'LOW' | 'BACKGROUND';

export interface SchedulerSessionMetrics {
  session_reference: string;
  active: number;
  queued: number;
  admitted: number;
  completed: number;
  rejected: number;
  deferred: number;
}

export interface AdmissionStatusSnapshot {
  enabled: boolean;
  active_executions: number;
  max_global_concurrency: number;
  max_per_session: number;
  queue_depth: number;
  max_queue_depth: number;
  managed_ram_budget_mb: number;
  safety_reserve_ram_mb: number;
  usable_managed_ram_mb: number;
  real_available_ram_mb: number;
  reserved_ram_mb: number;
  remaining_allocatable_mb: number;
  cpu_usage_pct: number;
  gpu_available: boolean;
  is_simulated_hardware: boolean;
  queued_by_priority: Record<SchedulerPriorityTier, number>;
  active_by_priority: Record<SchedulerPriorityTier, number>;
  sessions: SchedulerSessionMetrics[];
  total_admitted: number;
  total_immediate_admits: number;
  total_queued_admits: number;
  total_deferred: number;
  total_rejected: number;
  total_expired: number;
  total_released: number;
  total_reaped_leases: number;
  avg_queue_wait_ms: number;
  p50_queue_wait_ms: number;
  p95_queue_wait_ms: number;
  fairness_ratio: number;
  priority_aging_events: number;
  timestamp: string;
}
