import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Cpu,
  DatabaseZap,
  Filter,
  GitBranch,
  Layers,
  Lock,
  Play,
  ShieldAlert,
  Sliders,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  compareBenchmark,
  getAdaptiveProfiles,
  getAdmissionStatus,
  getCurrentResources,
  getLiveRoutingHistory,
  getLiveRoutingMetrics,
  getQuestionBankAIStatus,
  getSessionRoutingTimeline,
  simulateGoCondition,
  submitAIWorkload,
} from '@/lib/api/endpoints';
import { AdaptiveIntelligencePanel, FairSchedulerPanel } from './AifecTelemetryPanels';
import { useKnownSessions } from '@/hooks/useKnownSessions';
import { useToast } from '@/hooks/useToast';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { extractErrorMessage } from '@/lib/api/client';
import { Badge, EmptyState, Panel, SectionHeader, StatusDot } from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { cn, formatMs, formatTimestamp } from '@/utils/cn';
import type {
  AIOrchestrationResult,
  Complexity,
  ExecutionPath,
  GoBenchmarkCompareResponse,
  GoRouteResponse,
  Priority,
  SessionRoutingRecordResponse,
  WorkloadType,
} from '@/types/api';

const ALL_PATHS: Array<{ id: ExecutionPath; title: string; desc: string; whenUsed: string }> = [
  {
    id: 'CACHE',
    title: 'Go LRU Cache',
    desc: '0 ms compute · Exact key match',
    whenUsed: 'Used when the identical request was already answered before.',
  },
  {
    id: 'CLOUD_API',
    title: 'Cloud API (Offline Guard)',
    desc: 'Blocked when STRICT_OFFLINE_MODE=true',
    whenUsed: 'Preserved for PS1 contract compatibility; unconditionally disabled in strict offline mode.',
  },
  {
    id: 'HIGHER_CAPABILITY_LOCAL',
    title: 'Higher Cap Local',
    desc: '>= 2048 MB RAM · Full fidelity',
    whenUsed: 'Best local AI accuracy when host has enough free RAM & moderate CPU.',
  },
  {
    id: 'LIGHTWEIGHT_LOCAL',
    title: 'Lightweight Local',
    desc: '>= 512 MB RAM · Quantized CPU',
    whenUsed: 'Fast local AI when RAM is tight or task is simple (e.g. face/object scan).',
  },
  {
    id: 'LOCAL_MODEL',
    title: 'Local AI Libraries',
    desc: 'In-process CV / Whisper / NLP',
    whenUsed: 'Runs Python AI libraries directly on the local college machine.',
  },
  {
    id: 'OFFLINE_FALLBACK',
    title: 'Offline Fallback',
    desc: 'Safe deterministic survival path',
    whenUsed: 'Activates only if network/AI service fails or RAM/CPU hits critical limits.',
  },
];

type StreamFilter = 'ALL' | 'LOCAL' | 'CACHE' | 'CLOUD_API' | 'OFFLINE_FALLBACK';

interface UnifiedRoutingStep {
  requestId: string;
  workloadType: string;
  complexity?: string;
  priority?: string;
  selectedPath: ExecutionPath;
  reasoning: string;
  reasonCode?: string;
  privacyRestricted?: boolean;
  fallbackUsed?: boolean;
  providerOrModel?: string;
  routingLatencyMs?: number;
  latencyMs: number;
  estimatedCost: number;
  cacheHit: boolean;
  cpuUsage?: number | null;
  ramUsage?: number | null;
  ramAvailableMb?: number | null;
  networkStatus?: string | null;
  scores?: Record<string, number>;
  feasiblePaths?: string[];
  infeasiblePaths?: Record<string, string>;
  timestamp: string;
}

const WORKLOAD_LABELS: Record<string, { label: string; summary: string; localOnly: boolean }> = {
  IDENTITY_VERIFICATION: {
    label: 'Identity Verification',
    summary: 'Matches live webcam face against student enrollment photo',
    localOnly: true,
  },
  FACE_DETECTION: {
    label: 'Face Presence Check',
    summary: 'Verifies candidate face is visible in frame',
    localOnly: true,
  },
  MULTIPLE_FACE_DETECTION: {
    label: 'Multiple-Face Detection',
    summary: 'Checks that no extra person is present on camera',
    localOnly: true,
  },
  OBJECT_DETECTION: {
    label: 'Unauthorized Object Scan',
    summary: 'Detects phones, books, or extra devices in frame',
    localOnly: true,
  },
  SPEECH_TO_TEXT: {
    label: 'Speech-to-Text (Whisper)',
    summary: 'Transcribes student spoken viva audio locally',
    localOnly: true,
  },
  ANSWER_EVALUATION: {
    label: 'Semantic Answer Grading',
    summary: 'Compares student answer against expected reference answer & rubric',
    localOnly: true,
  },
  COMMUNICATION_ANALYSIS: {
    label: 'Communication & Fluency',
    summary: 'Measures speaking speed (WPM), pauses, and filler words',
    localOnly: true,
  },
  FOLLOW_UP_GENERATION: {
    label: 'Follow-Up Question',
    summary: 'Generates next viva probing question from student transcript',
    localOnly: true,
  },
  QUESTION_GENERATION: {
    label: 'Question Bank Generation',
    summary: 'Creates draft questions or reference answers for teachers',
    localOnly: false,
  },
};

function getWorkloadMeta(workloadType?: string) {
  if (!workloadType) {
    return {
      label: 'AI Workload',
      summary: 'Processed through Go Router feasibility & scoring pipeline',
      localOnly: false,
    };
  }
  return (
    WORKLOAD_LABELS[workloadType] ?? {
      label: workloadType.replace(/_/g, ' '),
      summary: 'Processed through Go Router feasibility & scoring pipeline',
      localOnly: workloadType !== 'QUESTION_GENERATION',
    }
  );
}

function buildPlainStory(step: UnifiedRoutingStep): string {
  const meta = getWorkloadMeta(step.workloadType);
  if (step.cacheHit || step.selectedPath === 'CACHE') {
    return `Go Router found an exact previous match in its LRU Cache for "${meta.label}", returning the result immediately with 0 ms AI compute.`;
  }
  if (step.fallbackUsed || step.selectedPath === 'OFFLINE_FALLBACK') {
    return `Normal AI execution paths were unavailable or constrained, so Go Router safely switched "${meta.label}" to Offline Fallback so the Viva continues uninterrupted.`;
  }
  if (step.selectedPath === 'CLOUD_API') {
    return `Because "${meta.label}" is a Management-only task (no student data), Go Router verified network + Groq quota and routed it to Cloud API (Groq).`;
  }
  if (step.privacyRestricted || meta.localOnly) {
    return `Because "${meta.label}" involves student data, Go Router blocked external Cloud APIs for privacy and chose ${step.selectedPath} based on current CPU/RAM availability.`;
  }
  return `Go Router evaluated live host CPU/RAM and selected ${step.selectedPath} as the best-scoring feasible path.`;
}

function mapLiveRecord(r: GoRouteResponse): UnifiedRoutingStep {
  return {
    requestId: r.requestId,
    workloadType: 'LIVE_ROUTED_REQUEST',
    selectedPath: r.selectedPath,
    reasoning: r.reasoning,
    reasonCode: r.reasonCode,
    privacyRestricted: r.privacyRestricted,
    fallbackUsed: r.fallbackUsed,
    providerOrModel: r.providerOrModel,
    routingLatencyMs: r.routingLatencyMs,
    latencyMs: r.latencyMs,
    estimatedCost: r.estimatedCost,
    cacheHit: r.cacheHit,
    cpuUsage: r.resourceState?.cpuUsage ?? null,
    ramUsage: r.resourceState?.ramUsage ?? null,
    ramAvailableMb: r.resourceState?.ramAvailableMb ?? null,
    networkStatus: r.resourceState?.networkStatus ?? null,
    scores: r.scores,
    feasiblePaths: r.feasiblePaths,
    infeasiblePaths: r.infeasiblePaths,
    timestamp: r.timestamp,
  };
}

function mapSessionRecord(
  s: SessionRoutingRecordResponse,
  liveMatch?: GoRouteResponse
): UnifiedRoutingStep {
  return {
    requestId: s.requestId,
    workloadType: String(s.workloadType),
    complexity: String(s.complexity),
    priority: String(s.priority),
    selectedPath: s.selectedPath,
    reasoning: s.reasoning,
    reasonCode: s.reasonCode ?? liveMatch?.reasonCode,
    privacyRestricted: s.privacyRestricted ?? liveMatch?.privacyRestricted,
    fallbackUsed: s.fallbackUsed ?? liveMatch?.fallbackUsed,
    providerOrModel: s.providerOrModel ?? liveMatch?.providerOrModel,
    routingLatencyMs: s.routingLatencyMs ?? liveMatch?.routingLatencyMs,
    latencyMs: s.latencyMs,
    estimatedCost: s.estimatedCost,
    cacheHit: Boolean(s.cacheHit),
    cpuUsage: s.cpuUsage,
    ramUsage: s.ramUsage,
    ramAvailableMb: liveMatch?.resourceState?.ramAvailableMb ?? null,
    networkStatus: s.networkStatus,
    scores: liveMatch?.scores,
    feasiblePaths: liveMatch?.feasiblePaths,
    infeasiblePaths: liveMatch?.infeasiblePaths,
    timestamp: s.timestamp,
  };
}

export const RoutingPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { sessions } = useKnownSessions();
  const { events: wsEvents, status: wsStatus } = useVivaSocket();

  const [hasUserPickedScope, setHasUserPickedScope] = useState(false);
  // Default to the active session if any, else the latest session, else ALL live requests
  const [selectedScope, setSelectedScope] = useState<string>(() => {
    const active = sessions.find((s) => s.status === 'ACTIVE');
    return active?.sessionId ?? sessions[0]?.sessionId ?? 'ALL_LIVE';
  });
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [streamFilter, setStreamFilter] = useState<StreamFilter>('ALL');
  const [showSimulator, setShowSimulator] = useState(false);
  const urlTab = (searchParams.get('tab') || 'PIPELINE').toUpperCase();
  const dashboardTab: 'PIPELINE' | 'ADAPTIVE' | 'SCHEDULER' =
    urlTab === 'ADAPTIVE' ? 'ADAPTIVE' : urlTab === 'SCHEDULER' ? 'SCHEDULER' : 'PIPELINE';
  const setDashboardTab = (next: 'PIPELINE' | 'ADAPTIVE' | 'SCHEDULER') => {
    if (next === 'PIPELINE') {
      searchParams.delete('tab');
      setSearchParams(searchParams, { replace: true });
    } else {
      setSearchParams({ tab: next }, { replace: true });
    }
  };

  // Simulator / manual workload state (preserved inside collapsible drawer)
  const [workloadType, setWorkloadType] = useState<WorkloadType>('ANSWER_EVALUATION');
  const [complexity, setComplexity] = useState<Complexity>('HIGH');
  const [priority, setPriority] = useState<Priority>('HIGH');
  const [simSessionId, setSimSessionId] = useState<string>(sessions[0]?.sessionId ?? '');
  const [questionText, setQuestionText] = useState('What is virtual memory paging?');
  const [studentAnswer, setStudentAnswer] = useState(
    'Paging maps fixed-size virtual pages into physical RAM frames using page tables.'
  );
  const [lastOrch, setLastOrch] = useState<AIOrchestrationResult | null>(null);
  const [benchmark, setBenchmark] = useState<GoBenchmarkCompareResponse | null>(null);

  // Auto-select an active Viva session on initial load unless user manually changed scope
  useEffect(() => {
    if (!hasUserPickedScope && selectedScope === 'ALL_LIVE' && sessions.length > 0 && !selectedRequestId) {
      const active = sessions.find((s) => s.status === 'ACTIVE');
      if (active) setSelectedScope(active.sessionId);
    }
  }, [hasUserPickedScope, sessions, selectedScope, selectedRequestId]);

  const resourcesQuery = useQuery({
    queryKey: ['resources', 'current'],
    queryFn: getCurrentResources,
    refetchInterval: 4000,
    retry: false,
  });

  const historyQuery = useQuery({
    queryKey: ['routing', 'live', 'history', 80],
    queryFn: () => getLiveRoutingHistory(80),
    refetchInterval: 4000,
    retry: false,
  });

  const metricsQuery = useQuery({
    queryKey: ['routing', 'live', 'metrics'],
    queryFn: getLiveRoutingMetrics,
    refetchInterval: 4000,
    retry: false,
  });

  const adaptiveQuery = useQuery({
    queryKey: ['routing', 'adaptive', 'profiles'],
    queryFn: getAdaptiveProfiles,
    refetchInterval: 4000,
    retry: false,
  });

  const admissionQuery = useQuery({
    queryKey: ['routing', 'admission', 'status'],
    queryFn: getAdmissionStatus,
    refetchInterval: 3000,
    retry: false,
  });

  const aiStatusQuery = useQuery({
    queryKey: ['question-bank', 'ai-status'],
    queryFn: getQuestionBankAIStatus,
    refetchInterval: 15000,
    retry: false,
  });

  const sessionTimelineQuery = useQuery({
    queryKey: ['routing', 'session', selectedScope],
    queryFn: () => getSessionRoutingTimeline(selectedScope),
    enabled: selectedScope !== 'ALL_LIVE',
    refetchInterval: 4000,
    retry: false,
  });

  useEffect(() => {
    const latest = wsEvents[0];
    if (!latest) return;
    if (
      latest.eventType === 'ROUTING_DECISION' ||
      latest.eventType === 'CACHE_HIT' ||
      latest.eventType === 'FALLBACK_ACTIVATED' ||
      latest.eventType === 'AI_REQUEST_COMPLETED' ||
      latest.eventType === 'RESOURCE_UPDATE'
    ) {
      queryClient.invalidateQueries({ queryKey: ['routing', 'live'] });
      if (selectedScope !== 'ALL_LIVE') {
        queryClient.invalidateQueries({ queryKey: ['routing', 'session', selectedScope] });
      }
      queryClient.invalidateQueries({ queryKey: ['resources', 'current'] });
    }
  }, [wsEvents, queryClient, selectedScope]);

  const executeMut = useMutation({
    mutationFn: () => {
      const sid = simSessionId || (selectedScope !== 'ALL_LIVE' && selectedScope !== 'MGMT-QGEN' ? selectedScope : sessions[0]?.sessionId);
      if (!sid) throw new Error('Create or attach a Viva session first so requests persist cleanly');
      const payload: Record<string, unknown> =
        workloadType === 'QUESTION_GENERATION'
          ? {
              subject: 'Computer Science',
              topic: questionText,
              difficulty: 'MEDIUM',
              count: 2,
              questionFormat: 'CONCEPTUAL',
              maxMarks: 10,
              sourceText: studentAnswer,
              requestedPath: 'CLOUD_API',
            }
          : workloadType === 'ANSWER_EVALUATION'
          ? { questionText, studentAnswer, referenceAnswer: studentAnswer }
          : workloadType === 'COMMUNICATION_ANALYSIS'
          ? { transcript: studentAnswer, speakingDurationMs: 4200 }
          : workloadType === 'FOLLOW_UP_GENERATION'
          ? { question: questionText, studentAnswer, topic: 'Operating Systems' }
          : {};

      return submitAIWorkload({
        sessionId: sid,
        workloadType,
        complexity,
        priority,
        payload,
      });
    },
    onSuccess: (res) => {
      setLastOrch(res);
      setSelectedRequestId(res.aiRequest.requestId);
      queryClient.invalidateQueries({ queryKey: ['routing', 'live'] });
      if (selectedScope !== 'ALL_LIVE') {
        queryClient.invalidateQueries({ queryKey: ['routing', 'session', selectedScope] });
      }
      pushToast({
        title: `Routed to ${res.routingDecision.selectedPath}`,
        description: `Route: ${formatMs(res.routingLatencyMs)} · AI: ${formatMs(res.aiInferenceLatencyMs)}`,
        variant: 'info',
      });
    },
    onError: (e) => {
      pushToast({ title: 'Routing execution failed', description: extractErrorMessage(e).message, variant: 'error' });
    },
  });

  const simulateMut = useMutation({
    mutationFn: (mode: string) => simulateGoCondition({ mode }),
    onSuccess: (_res, mode) => {
      queryClient.invalidateQueries({ queryKey: ['resources', 'current'] });
      pushToast({ title: 'Go Router condition updated', description: `Active simulation mode: ${mode}`, variant: 'info' });
    },
    onError: (e) => pushToast({ title: 'Simulation error', description: extractErrorMessage(e).message, variant: 'error' }),
  });

  const benchmarkMut = useMutation({
    mutationFn: () =>
      compareBenchmark('HIGHER_CAPABILITY_LOCAL', {
        requestId: `BENCH-UI-${Date.now()}`,
        workloadType,
        complexity,
        priority,
      }),
    onSuccess: (res) => setBenchmark(res),
    onError: (e) => pushToast({ title: 'Benchmark failed', description: extractErrorMessage(e).message, variant: 'error' }),
  });

  // Merge live Go scores/rejection reasons into session records when matching requestId exists
  const liveById = useMemo(() => {
    const map = new Map<string, GoRouteResponse>();
    (historyQuery.data?.history ?? []).forEach((h) => map.set(h.requestId, h));
    return map;
  }, [historyQuery.data?.history]);

  const journeySteps: UnifiedRoutingStep[] = useMemo(() => {
    if (selectedScope !== 'ALL_LIVE' && sessionTimelineQuery.data && sessionTimelineQuery.data.length > 0) {
      // Chronological order for reading the whole Viva session journey, newest highlighted by default
      return sessionTimelineQuery.data.map((item) => mapSessionRecord(item, liveById.get(item.requestId)));
    }
    if (selectedScope === 'ALL_LIVE') {
      return (historyQuery.data?.history ?? []).map(mapLiveRecord);
    }
    // If selected session has 0 persisted records yet, return empty list cleanly
    return [];
  }, [selectedScope, sessionTimelineQuery.data, historyQuery.data?.history, liveById]);

  // If no session records exist AND user hasn't picked a session with records, fall back to live history when viewing ALL_LIVE
  const filteredSteps = useMemo(() => {
    if (streamFilter === 'ALL') return journeySteps;
    if (streamFilter === 'LOCAL') {
      return journeySteps.filter(
        (i) =>
          i.selectedPath === 'LOCAL_MODEL' ||
          i.selectedPath === 'HIGHER_CAPABILITY_LOCAL' ||
          i.selectedPath === 'LIGHTWEIGHT_LOCAL'
      );
    }
    return journeySteps.filter((i) => i.selectedPath === streamFilter);
  }, [journeySteps, streamFilter]);

  // Pick the step currently inspected in the Visual Journey Diagram
  const activeStep: UnifiedRoutingStep | undefined = useMemo(() => {
    if (selectedRequestId) {
      const match = journeySteps.find((s) => s.requestId === selectedRequestId);
      if (match) return match;
    }
    if (lastOrch?.goRouteResponse) {
      return mapLiveRecord(lastOrch.goRouteResponse);
    }
    if (selectedScope !== 'ALL_LIVE' && journeySteps.length > 0) {
      return journeySteps[journeySteps.length - 1];
    }
    return journeySteps[0];
  }, [selectedRequestId, journeySteps, lastOrch, selectedScope]);

  // Session-level summary counters (so a visitor immediately sees the session's path breakdown)
  const scopeCounts = useMemo(() => {
    const counts = { total: journeySteps.length, local: 0, cache: 0, cloud: 0, fallback: 0, privacy: 0 };
    journeySteps.forEach((s) => {
      if (s.selectedPath === 'CACHE') counts.cache += 1;
      else if (s.selectedPath === 'CLOUD_API') counts.cloud += 1;
      else if (s.selectedPath === 'OFFLINE_FALLBACK') counts.fallback += 1;
      else counts.local += 1;
      if (s.privacyRestricted || getWorkloadMeta(s.workloadType).localOnly) counts.privacy += 1;
    });
    return counts;
  }, [journeySteps]);

  const activeWorkloadMeta = getWorkloadMeta(
    lastOrch && lastOrch.aiRequest.requestId === activeStep?.requestId
      ? lastOrch.aiRequest.workloadType
      : activeStep?.workloadType
  );

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      {/* Header + Viva Session Selector */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Viva Session AI Routing Journey</h1>
          <p className="text-xs text-muted mt-1">
            Follow every AI request in a Viva session step-by-step — adaptive performance calibration, fair multi-session scheduling, and privacy-first local routing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={wsStatus === 'CONNECTED' ? 'emerald' : 'amber'}>
            <StatusDot state={wsStatus === 'CONNECTED' ? 'online' : 'offline'} pulse={wsStatus === 'CONNECTED'} />
            Live: {wsStatus}
          </Badge>

          {dashboardTab === 'PIPELINE' && (
            <button
              type="button"
              onClick={() => setShowSimulator((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface hover:bg-elevated px-3 py-2 text-xs font-medium text-ink transition-colors"
            >
              <Wrench className="w-3.5 h-3.5 text-brand" />
              Demo & Simulator
              {showSimulator ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* AIFEC Tab Bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
        {(
          [
            { id: 'PIPELINE', label: 'Router Pipeline' },
            { id: 'ADAPTIVE', label: 'Adaptive Intelligence' },
            { id: 'SCHEDULER', label: 'Fair Scheduler' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setDashboardTab(tab.id)}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border',
              dashboardTab === tab.id
                ? 'border-brand bg-brand-soft text-brand'
                : 'border-border bg-surface text-muted hover:text-ink hover:bg-elevated'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {dashboardTab === 'ADAPTIVE' && (
        <AdaptiveIntelligencePanel
          data={adaptiveQuery.data}
          isLoading={adaptiveQuery.isLoading}
          isError={adaptiveQuery.isError}
        />
      )}

      {dashboardTab === 'SCHEDULER' && (
        <FairSchedulerPanel
          data={admissionQuery.data}
          isLoading={admissionQuery.isLoading}
          isError={admissionQuery.isError}
        />
      )}

      {dashboardTab === 'PIPELINE' && (
      <div className="space-y-5">

      {/* Session Scope Selector + Summary Strip */}
      <Panel className="p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg border border-brand-border bg-brand-soft flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4 text-brand" />
            </div>
            <div>
              <p className="text-xs font-semibold text-ink">Select Viva Session or System Feed</p>
              <p className="text-[11px] text-muted">
                Inspect every Vision, Speech, Answer Grading & Follow-Up request for one Viva, or view all live requests
              </p>
            </div>
          </div>

          <select
            aria-label="Select Viva session routing scope"
            value={selectedScope}
            onChange={(e) => {
              setHasUserPickedScope(true);
              setSelectedScope(e.target.value);
              setSelectedRequestId(null);
            }}
            className="w-full md:w-80 rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-ink"
          >
            <option value="ALL_LIVE">All Live Router Requests (Viva + Question Bank)</option>
            <option value="MGMT-QGEN">MGMT-QGEN — Question Bank Generation (Groq / Local)</option>
            {sessions.map((s) => (
              <option key={s.sessionId} value={s.sessionId}>
                {s.sessionId} — {s.topic} ({s.studentId} · {s.status})
              </option>
            ))}
          </select>
        </div>

        {/* Plain 4-card breakdown for selected scope (or global metrics when ALL_LIVE) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs pt-1 border-t border-border">
          <div className="rounded-lg border border-border bg-elevated/50 px-3 py-2.5">
            <span className="text-[11px] text-muted">Requests in View</span>
            <p className="text-base font-semibold text-ink font-mono mt-0.5">
              {selectedScope === 'ALL_LIVE'
                ? metricsQuery.data?.totalRequests ?? scopeCounts.total
                : scopeCounts.total}
            </p>
            <span className="text-[10px] text-muted">
              Avg route: {formatMs(metricsQuery.data?.averageRoutingLatencyMs ?? metricsQuery.data?.averageLatency)}
            </span>
          </div>

          <div className="rounded-lg border border-border bg-elevated/50 px-3 py-2.5">
            <span className="text-[11px] text-muted">Local AI vs Cloud (Groq)</span>
            <p className="text-base font-semibold text-ink font-mono mt-0.5">
              {selectedScope === 'ALL_LIVE' ? metricsQuery.data?.localRequests ?? scopeCounts.local : scopeCounts.local}{' '}
              <span className="text-muted text-xs">/</span>{' '}
              <span className="text-ink-secondary">
                {selectedScope === 'ALL_LIVE'
                  ? metricsQuery.data?.cloudQuestionGenRequests ?? scopeCounts.cloud
                  : scopeCounts.cloud}
              </span>
            </p>
            <span className="text-[10px] text-muted truncate block">
              {aiStatusQuery.data?.cloud.configured ? `Groq ${aiStatusQuery.data.cloud.model || 'ready'} (QGen)` : 'Local AI active'}
            </span>
          </div>

          <div className="rounded-lg border border-border bg-elevated/50 px-3 py-2.5">
            <span className="text-[11px] text-muted">Cache Hits & Fallbacks</span>
            <p className="text-base font-semibold font-mono mt-0.5">
              <span className="text-state-success">
                {selectedScope === 'ALL_LIVE' ? metricsQuery.data?.cacheHits ?? scopeCounts.cache : scopeCounts.cache}
              </span>{' '}
              <span className="text-muted text-xs">/</span>{' '}
              <span className="text-state-warning">
                {selectedScope === 'ALL_LIVE'
                  ? metricsQuery.data?.fallbackRequests ?? scopeCounts.fallback
                  : scopeCounts.fallback}
              </span>
            </p>
            <span className="text-[10px] text-muted">0ms cache hits / safe fallbacks</span>
          </div>

          <div className="rounded-lg border border-border bg-elevated/50 px-3 py-2.5">
            <span className="text-[11px] text-muted">Privacy Kept Local</span>
            <p className="text-base font-semibold text-brand font-mono flex items-center gap-1.5 mt-0.5">
              <Lock className="w-3.5 h-3.5" />
              {selectedScope === 'ALL_LIVE'
                ? metricsQuery.data?.privacyBlockedCloudCount ?? scopeCounts.privacy
                : scopeCounts.privacy}
            </p>
            <span className="text-[10px] text-muted">Student data blocked from cloud</span>
          </div>
        </div>
      </Panel>

      {/* Visual Step-by-Step Routing Explanation for the Selected Request */}
      <Panel className="p-5 space-y-4">
        <SectionHeader
          title="How This Request Traveled & Why This Path Won"
          subtitle={
            activeStep
              ? `Inspecting ${activeStep.requestId} · ${activeWorkloadMeta.label} (${formatTimestamp(activeStep.timestamp)})`
              : 'Select a Viva session with activity or click any request in the journey list below'
          }
          action={activeStep ? <PathBadge path={activeStep.selectedPath} /> : null}
        />

        {/* 5-Stage Story Flow */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-stretch">
          {[
            {
              step: '1. What Was Needed',
              icon: Cpu,
              val: activeStep ? activeWorkloadMeta.label : 'Waiting',
              sub: activeStep ? activeWorkloadMeta.summary : 'Start a Viva or generate questions',
              active: Boolean(activeStep),
            },
            {
              step: '2. Privacy & Host State',
              icon: activeWorkloadMeta.localOnly ? Lock : Cloud,
              val:
                activeStep?.cpuUsage != null && activeStep?.ramUsage != null
                  ? `CPU ${activeStep.cpuUsage.toFixed(0)}% · RAM ${activeStep.ramUsage.toFixed(0)}%`
                  : resourcesQuery.data
                  ? `CPU ${resourcesQuery.data.cpuUsage.toFixed(0)}% · RAM ${resourcesQuery.data.ramUsage.toFixed(0)}%`
                  : 'Host Telemetry',
              sub: activeWorkloadMeta.localOnly
                ? 'Student privacy: Local execution only'
                : 'Mgmt task: Cloud (Groq) permitted',
              active: Boolean(activeStep || resourcesQuery.data),
            },
            {
              step: '3. Feasibility Filter',
              icon: Filter,
              val: activeStep?.feasiblePaths
                ? `${activeStep.feasiblePaths.length} paths feasible`
                : activeStep
                ? 'Policy & RAM checked'
                : '—',
              sub: activeStep?.infeasiblePaths
                ? `${Object.keys(activeStep.infeasiblePaths).length} blocked / skipped`
                : activeStep?.cacheHit
                ? 'Short-circuited at Cache'
                : 'Filtered ineligible paths',
              active: Boolean(activeStep),
            },
            {
              step: '4. Chosen Path',
              icon: Sliders,
              val: activeStep?.selectedPath || '—',
              sub:
                activeStep?.scores && activeStep.selectedPath in activeStep.scores
                  ? `Weighted score ${Number(activeStep.scores[activeStep.selectedPath]).toFixed(2)}`
                  : activeStep?.cacheHit
                  ? 'Exact Cache Hit'
                  : activeStep?.providerOrModel || 'Dispatched by Go Router',
              active: Boolean(activeStep),
            },
            {
              step: '5. Execution Result',
              icon: CheckCircle2,
              val: activeStep
                ? `Route: ${formatMs(activeStep.routingLatencyMs ?? activeStep.latencyMs)}`
                : '—',
              sub: activeStep?.cacheHit
                ? 'Queue: 0.0ms · AI: 0.0ms (cache bypass)'
                : lastOrch && lastOrch.aiRequest.requestId === activeStep?.requestId
                ? `Queue: ${formatMs(lastOrch.queueWaitMs ?? 0)} · AI: ${formatMs(lastOrch.aiInferenceLatencyMs)} · Total: ${formatMs(lastOrch.totalLatencyMs ?? ((lastOrch.routingLatencyMs ?? 0) + (lastOrch.queueWaitMs ?? 0) + (lastOrch.aiInferenceLatencyMs ?? 0)))}`
                : `Total time: ${formatMs(activeStep?.latencyMs)}`,
              active: Boolean(activeStep),
            },
          ].map((stage, idx) => {
            const Icon = stage.icon;
            return (
              <motion.div
                key={stage.step}
                initial={{ opacity: 0.7 }}
                animate={{ opacity: 1, borderColor: stage.active ? 'rgba(139,92,246,0.35)' : undefined }}
                transition={{ delay: idx * 0.04 }}
                className="relative rounded-xl border border-border bg-elevated/65 p-3 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-1 text-[11px] text-muted">
                  <span>{stage.step}</span>
                  <Icon className={cn('w-3.5 h-3.5', stage.active ? 'text-brand' : 'text-muted')} />
                </div>
                <div className="mt-2">
                  <p className="text-xs font-semibold text-ink truncate" title={stage.val}>
                    {stage.val}
                  </p>
                  <p className="text-[11px] text-muted line-clamp-2 mt-0.5" title={stage.sub}>
                    {stage.sub}
                  </p>
                </div>
                {idx < 4 && (
                  <ArrowRight className="hidden lg:block w-3.5 h-3.5 text-muted/50 absolute -right-2.5 top-1/2 -translate-y-1/2 z-10 bg-canvas rounded-full" />
                )}
              </motion.div>
            );
          })}
        </div>

        {/* All 6 Paths Comparison: Shows Winner + Exact Reason Others Were Rejected */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-1">
          {ALL_PATHS.map((p) => {
            const selected = activeStep?.selectedPath === p.id;
            const infeasibleReason = activeStep?.infeasiblePaths?.[p.id];
            const pathScore = activeStep?.scores?.[p.id];

            return (
              <div
                key={p.id}
                className={cn(
                  'rounded-xl border p-3 transition-all flex flex-col justify-between',
                  selected
                    ? 'border-brand bg-brand-soft shadow-panel'
                    : infeasibleReason
                    ? 'border-state-critical-border bg-state-critical-bg opacity-85'
                    : 'border-border bg-elevated/40'
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-ink">{p.title}</span>
                    {selected ? (
                      <Badge variant="violet">CHOSEN</Badge>
                    ) : infeasibleReason ? (
                      <XCircle className="w-3.5 h-3.5 text-state-critical shrink-0" />
                    ) : null}
                  </div>
                  <p className="text-[10px] text-muted mt-1">{p.whenUsed}</p>
                </div>

                <div className="mt-2 pt-1.5 border-t border-border/50">
                  {pathScore !== undefined && (
                    <p className="text-[11px] font-mono text-brand">Score: {Number(pathScore).toFixed(3)}</p>
                  )}
                  {infeasibleReason ? (
                    <p className="text-[10px] text-state-critical line-clamp-2" title={infeasibleReason}>
                      {infeasibleReason}
                    </p>
                  ) : selected ? (
                    <p className="text-[10px] text-state-success">Executed for this request</p>
                  ) : (
                    <p className="text-[10px] text-muted">{p.desc}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Human-Friendly Explanation + Raw Go Reasoning */}
        {activeStep && (
          <div className="rounded-xl border border-brand-border bg-brand-soft/60 px-4 py-3 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-ink">In Simple Terms:</span>
              {activeStep.reasonCode && <Badge variant="cyan">{activeStep.reasonCode}</Badge>}
              {activeStep.privacyRestricted && (
                <Badge variant="violet">
                  <Lock className="w-3 h-3" />
                  PRIVACY PROTECTED
                </Badge>
              )}
              {activeStep.cacheHit && (
                <Badge variant="emerald">
                  <DatabaseZap className="w-3 h-3" />
                  CACHE HIT (0ms AI)
                </Badge>
              )}
              {activeStep.fallbackUsed && (
                <Badge variant="amber">
                  <ShieldAlert className="w-3 h-3" />
                  FALLBACK ACTIVATED
                </Badge>
              )}
            </div>
            <p className="text-ink/90 leading-relaxed">{buildPlainStory(activeStep)}</p>
            <p className="text-[11px] text-muted">
              <span className="font-medium text-muted">Go Router decision note:</span> {activeStep.reasoning}
            </p>
          </div>
        )}
      </Panel>

      {/* Collapsible Demo & Simulator Drawer */}
      <AnimatePresence>
        {showSimulator && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <Panel className="p-4 space-y-4 border-brand-border">
              <SectionHeader
                title="Demo & Lab Condition Simulator"
                subtitle="Simulate hardware/network constraints or dispatch a test workload to demonstrate routing live"
                action={
                  <button
                    type="button"
                    onClick={() => benchmarkMut.mutate()}
                    disabled={benchmarkMut.isPending}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-brand-border bg-brand-soft hover:bg-brand-hover/20 px-3 py-1.5 text-xs font-medium text-brand transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {benchmarkMut.isPending ? 'Benchmarking...' : 'Compare vs Fixed Baseline'}
                  </button>
                }
              />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
                <div className="lg:col-span-6 space-y-3">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-muted uppercase tracking-wider">
                      Simulate Host / Network Condition
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {['NORMAL', 'HIGH_RAM', 'HIGH_CPU', 'DEGRADED_NET', 'OFFLINE_NET', 'QUOTA_EXHAUSTED'].map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          disabled={simulateMut.isPending}
                          onClick={() => simulateMut.mutate(mode)}
                          className="rounded-md border border-border bg-elevated hover:bg-subtle px-2.5 py-1 text-[11px] font-mono text-ink"
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  {benchmark && (
                    <div className="rounded-xl border border-brand-border bg-brand-soft/60 p-3 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-brand">
                          AI-ROUTE vs Fixed Baseline ({benchmark.baselineFixedPath})
                        </span>
                        <Badge variant={benchmark.adaptationObserved ? 'emerald' : 'default'}>
                          {benchmark.adaptationObserved ? 'ADAPTATION OBSERVED' : 'MATCHED'}
                        </Badge>
                      </div>
                      <p className="text-muted">
                        AI-ROUTE chose <strong className="text-ink">{benchmark.aiRouteSelectedPath}</strong> (
                        {formatMs(benchmark.aiRouteLatencyMs)}) vs Baseline ({formatMs(benchmark.baselineLatencyMs)}).
                      </p>
                      <p className="text-[11px] text-muted">{benchmark.analysis}</p>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-6 space-y-2.5">
                  <p className="text-[11px] font-semibold text-muted uppercase tracking-wider">
                    Manual Test Workload Dispatch
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={simSessionId || sessions[0]?.sessionId || ''}
                      onChange={(e) => setSimSessionId(e.target.value)}
                      className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-ink"
                    >
                      <option value="">Select session context...</option>
                      {sessions.map((s) => (
                        <option key={s.sessionId} value={s.sessionId}>
                          {s.sessionId} — {s.topic}
                        </option>
                      ))}
                    </select>
                    <select
                      value={workloadType}
                      onChange={(e) => setWorkloadType(e.target.value as WorkloadType)}
                      className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-ink"
                    >
                      <option value="ANSWER_EVALUATION">ANSWER_EVALUATION (Local Only)</option>
                      <option value="COMMUNICATION_ANALYSIS">COMMUNICATION_ANALYSIS (Local Only)</option>
                      <option value="FOLLOW_UP_GENERATION">FOLLOW_UP_GENERATION (Local AI Only)</option>
                      <option value="QUESTION_GENERATION">QUESTION_GENERATION (Mgmt Cloud/Local)</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={complexity}
                      onChange={(e) => setComplexity(e.target.value as Complexity)}
                      className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-ink"
                    >
                      <option value="LOW">Complexity: LOW</option>
                      <option value="MEDIUM">Complexity: MEDIUM</option>
                      <option value="HIGH">Complexity: HIGH</option>
                    </select>
                    <select
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as Priority)}
                      className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-ink"
                    >
                      <option value="LOW">Priority: LOW</option>
                      <option value="MEDIUM">Priority: MEDIUM</option>
                      <option value="HIGH">Priority: HIGH</option>
                    </select>
                  </div>
                  <input
                    value={questionText}
                    onChange={(e) => setQuestionText(e.target.value)}
                    placeholder="Prompt / question..."
                    className="w-full rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-ink"
                  />
                  <textarea
                    rows={2}
                    value={studentAnswer}
                    onChange={(e) => setStudentAnswer(e.target.value)}
                    placeholder="Transcript / candidate answer..."
                    className="w-full rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-ink"
                  />
                  <button
                    type="button"
                    disabled={executeMut.isPending}
                    onClick={() => executeMut.mutate()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-45 py-1.5 font-medium text-white"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {executeMut.isPending ? 'Routing...' : 'Route & Execute Test Request'}
                  </button>
                </div>
              </div>
            </Panel>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Complete Request-by-Request Journey List for Selected Viva Session */}
      <Panel className="p-4 space-y-3">
        <SectionHeader
          title={
            selectedScope === 'ALL_LIVE'
              ? 'All Live Routed Requests'
              : `Complete Routing Timeline · ${selectedScope}`
          }
          subtitle="Click any step below to inspect how that specific request traveled and why its path was chosen"
          action={
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'LOCAL', label: 'Local AI' },
                  { id: 'CACHE', label: 'Cache' },
                  { id: 'CLOUD_API', label: 'Cloud (Groq)' },
                  { id: 'OFFLINE_FALLBACK', label: 'Fallback' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStreamFilter(tab.id)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors border',
                    streamFilter === tab.id
                      ? 'border-brand-border bg-brand-soft text-ink'
                      : 'border-border bg-elevated/50 text-muted hover:text-ink'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          }
        />

        {filteredSteps.length === 0 ? (
          <EmptyState
            title={
              selectedScope === 'ALL_LIVE'
                ? 'No routing events recorded yet'
                : `No AI requests routed yet for ${selectedScope}`
            }
            description={
              selectedScope === 'ALL_LIVE'
                ? 'Start a Viva session or generate Question Bank items to watch requests route live.'
                : 'Once the candidate verifies identity, runs proctoring checks, or submits answers in this Viva session, every request journey will appear here in order.'
            }
            icon={<GitBranch className="w-5 h-5" />}
          />
        ) : (
          <div className="max-h-[420px] overflow-y-auto space-y-2 pr-1 text-xs">
            {filteredSteps.map((item, idx) => {
              const meta = getWorkloadMeta(item.workloadType);
              const isSelected = activeStep?.requestId === item.requestId;
              return (
                <button
                  key={`${item.requestId}-${idx}`}
                  type="button"
                  onClick={() => setSelectedRequestId(item.requestId)}
                  className={cn(
                    'w-full text-left rounded-xl border px-3.5 py-3 transition-all flex items-start justify-between gap-3',
                    isSelected
                      ? 'border-brand bg-brand-soft'
                      : 'border-border bg-elevated/40 hover:bg-elevated/75'
                  )}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="h-6 w-6 rounded-full border border-border bg-surface text-[11px] font-mono text-muted flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-ink">{meta.label}</span>
                        <span className="font-mono text-[10px] text-muted">{item.requestId}</span>
                        {item.cacheHit && <Badge variant="emerald">CACHE HIT</Badge>}
                        {(item.privacyRestricted || meta.localOnly) && (
                          <Badge variant="violet">LOCAL ONLY</Badge>
                        )}
                        {item.fallbackUsed && <Badge variant="amber">FALLBACK</Badge>}
                        {item.providerOrModel && (
                          <span className="text-[10px] font-mono text-brand">{item.providerOrModel}</span>
                        )}
                      </div>
                      <p className="text-[11px] text-ink/85">{buildPlainStory(item)}</p>
                      <p className="text-[10px] text-muted truncate">{item.reasoning}</p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <PathBadge path={item.selectedPath} />
                    <div className="text-[10px] font-mono text-muted">
                      {formatMs(item.routingLatencyMs ?? item.latencyMs)} · {formatTimestamp(item.timestamp)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Panel>
      </div>
      )}
    </motion.div>
  );
};
