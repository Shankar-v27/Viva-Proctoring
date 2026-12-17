export type ExecutionPath =
  | 'LIGHTWEIGHT_LOCAL'
  | 'HIGHER_CAPABILITY_LOCAL'
  | 'CACHE'
  | 'SIMULATED_CLOUD'
  | 'OFFLINE_FALLBACK';

export type WorkloadType =
  | 'IDENTITY_VERIFICATION'
  | 'FACE_DETECTION'
  | 'MULTIPLE_FACE_DETECTION'
  | 'OBJECT_DETECTION'
  | 'SPEECH_TO_TEXT'
  | 'ANSWER_EVALUATION'
  | 'COMMUNICATION_ANALYSIS'
  | 'FOLLOW_UP_GENERATION';

export type Complexity = 'LOW' | 'MEDIUM' | 'HIGH';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH';
export type SessionStatus = 'CREATED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export type ProctoringEventType =
  | 'IDENTITY_VERIFIED'
  | 'IDENTITY_FAILED'
  | 'FACE_ABSENT'
  | 'MULTIPLE_FACE'
  | 'UNAUTHORIZED_OBJECT'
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

export interface StudentResponse {
  studentId: string;
  name: string;
  createdAt: string;
}

export interface CreateStudentRequest {
  studentId: string;
  name: string;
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

export interface CommunicationMetricsPayload {
  speakingDurationMs?: number;
  wordCount?: number;
  wordsPerMinute?: number;
  fillerWordCount?: number;
  pauseCount?: number;
  fillerWordsMatched?: Record<string, number>;
  configuredFillerWords?: string[];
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
  eventId: string;
  sessionId: string;
  eventType: ProctoringEventType;
  severity: EventSeverity;
  description: string;
  timestamp: string;
  evidenceId?: string | null;
  evidenceUrl?: string | null;
  visionAnalysis?: VisionAnalysisPayload | Record<string, unknown>;
  routingPath?: ExecutionPath | string;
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
  executed?: boolean;
  output?: Record<string, unknown>;
  executionLatencyMs?: number;
  status?: string;
  [key: string]: unknown;
}

export interface GoRouteResponse {
  requestId: string;
  selectedPath: ExecutionPath;
  reasoning: string;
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
  cacheHits: number;
  fallbackRequests: number;
  simulatedCloudRequests: number;
  failedRequests: number;
  averageLatency: number;
  peakCPU: number;
  peakRAM: number;
  resourceAdaptationEvents: number;
  averageEstimatedCost: number;
  totalEstimatedCost: number;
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
  aiInferenceLatencyMs?: number | null;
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
