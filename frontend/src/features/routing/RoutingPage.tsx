import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Filter,
  GitBranch,
  Lock,
  Play,
  Sliders,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  compareBenchmark,
  getCurrentResources,
  getLiveRoutingHistory,
  getLiveRoutingMetrics,
  getQuestionBankAIStatus,
  simulateGoCondition,
  submitAIWorkload,
} from '@/lib/api/endpoints';
import { useKnownSessions } from '@/hooks/useKnownSessions';
import { useToast } from '@/hooks/useToast';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { extractErrorMessage } from '@/lib/api/client';
import { Badge, EmptyState, Panel, SectionHeader } from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { cn, formatMs, formatTimestamp } from '@/utils/cn';
import type {
  AIOrchestrationResult,
  Complexity,
  ExecutionPath,
  GoBenchmarkCompareResponse,
  GoRouteResponse,
  Priority,
  WorkloadType,
} from '@/types/api';

const ALL_PATHS: Array<{ id: ExecutionPath; title: string; desc: string }> = [
  { id: 'CLOUD_API', title: 'Cloud API (Groq)', desc: 'Approved free-tier · Mgmt QGen ONLY' },
  { id: 'LOCAL_MODEL', title: 'Local AI Libraries', desc: 'In-process CV / Whisper / NLP · Zero cloud' },
  { id: 'HIGHER_CAPABILITY_LOCAL', title: 'Higher Cap Local', desc: '>= 2048 MB RAM · Full local fidelity' },
  { id: 'LIGHTWEIGHT_LOCAL', title: 'Lightweight Local', desc: '>= 512 MB RAM · CPU quantized path' },
  { id: 'CACHE', title: 'Go LRU Cache', desc: '0 ms compute · Exact key+version match' },
  { id: 'OFFLINE_FALLBACK', title: 'Offline Fallback', desc: 'Deterministic constraint survival path' },
];

export const RoutingPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { sessions } = useKnownSessions();
  const { events: wsEvents } = useVivaSocket();

  const [workloadType, setWorkloadType] = useState<WorkloadType>('ANSWER_EVALUATION');
  const [complexity, setComplexity] = useState<Complexity>('HIGH');
  const [priority, setPriority] = useState<Priority>('HIGH');
  const [sessionId, setSessionId] = useState<string>(sessions[0]?.sessionId ?? '');
  const [questionText, setQuestionText] = useState('What is virtual memory paging?');
  const [studentAnswer, setStudentAnswer] = useState(
    'Paging maps fixed-size virtual pages into physical RAM frames using page tables.'
  );
  const [lastOrch, setLastOrch] = useState<AIOrchestrationResult | null>(null);
  const [benchmark, setBenchmark] = useState<GoBenchmarkCompareResponse | null>(null);

  const resourcesQuery = useQuery({
    queryKey: ['resources', 'current'],
    queryFn: getCurrentResources,
    refetchInterval: 4000,
    retry: false,
  });

  const historyQuery = useQuery({
    queryKey: ['routing', 'live', 'history', 40],
    queryFn: () => getLiveRoutingHistory(40),
    refetchInterval: 5000,
    retry: false,
  });

  const metricsQuery = useQuery({
    queryKey: ['routing', 'live', 'metrics'],
    queryFn: getLiveRoutingMetrics,
    refetchInterval: 5000,
    retry: false,
  });

  const aiStatusQuery = useQuery({
    queryKey: ['question-bank', 'ai-status'],
    queryFn: getQuestionBankAIStatus,
    refetchInterval: 15000,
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
      queryClient.invalidateQueries({ queryKey: ['resources', 'current'] });
    }
  }, [wsEvents, queryClient]);

  const executeMut = useMutation({
    mutationFn: () => {
      const sid = sessionId || sessions[0]?.sessionId;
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
      queryClient.invalidateQueries({ queryKey: ['routing', 'live'] });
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

  const activeRoute: GoRouteResponse | undefined =
    lastOrch?.goRouteResponse ?? historyQuery.data?.history?.[0];

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Routing Intelligence Console</h1>
          <p className="text-xs text-muted mt-1">
            Inspect Go Router feasibility filtering, multi-objective path scoring, hardware pressure adaptation, and latency separation
          </p>
        </div>

        <button
          type="button"
          onClick={() => benchmarkMut.mutate()}
          disabled={benchmarkMut.isPending}
          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 px-3.5 py-2 text-xs font-medium text-cyan-200 transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {benchmarkMut.isPending ? 'Benchmarking...' : 'Compare vs Fixed Baseline'}
        </button>
      </div>

      {/* PS1 Resource, Quota, and Hard Privacy Policy Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        <Panel className="p-3 space-y-1">
          <span className="text-[11px] text-muted">Local vs Cloud Requests</span>
          <p className="text-base font-semibold text-ink font-mono">
            {metricsQuery.data?.localRequests ?? '—'} <span className="text-muted text-xs">/</span>{' '}
            {metricsQuery.data?.cloudQuestionGenRequests ?? 0}
          </p>
          <span className="text-[10px] text-muted">Local / Mgmt QGen Cloud</span>
        </Panel>
        <Panel className="p-3 space-y-1">
          <span className="text-[11px] text-muted">Cache Hits & Fallbacks</span>
          <p className="text-base font-semibold text-emerald-300 font-mono">
            {metricsQuery.data?.cacheHits ?? '—'} <span className="text-muted text-xs">/</span>{' '}
            <span className="text-amber-300">{metricsQuery.data?.fallbackRequests ?? 0}</span>
          </p>
          <span className="text-[10px] text-muted">Hits / Offline Fallbacks</span>
        </Panel>
        <Panel className="p-3 space-y-1">
          <span className="text-[11px] text-muted">Avg Route / Exec Latency</span>
          <p className="text-base font-semibold text-cyan-300 font-mono">
            {metricsQuery.data?.averageRoutingLatencyMs != null ? formatMs(metricsQuery.data.averageRoutingLatencyMs) : '—'}
          </p>
          <span className="text-[10px] text-muted">Total avg {formatMs(metricsQuery.data?.averageLatency)}</span>
        </Panel>
        <Panel className="p-3 space-y-1">
          <span className="text-[11px] text-muted">Cloud Quota & Cost</span>
          <p className="text-base font-semibold text-ink font-mono">
            {metricsQuery.data?.quotaUsed ?? 0}/{metricsQuery.data?.quotaLimit ?? '∞'}
          </p>
          <span className="text-[10px] text-muted">
            Est cost ${Number(metricsQuery.data?.totalEstimatedCost ?? 0).toFixed(4)}
          </span>
        </Panel>
        <Panel className="p-3 space-y-1">
          <span className="text-[11px] text-muted">Privacy Policy Blocks</span>
          <p className="text-base font-semibold text-violet-300 font-mono flex items-center gap-1">
            <Lock className="w-3.5 h-3.5" />
            {metricsQuery.data?.privacyBlockedCloudCount ?? 0}
          </p>
          <span className="text-[10px] text-muted">Cloud prohibited for student tasks</span>
        </Panel>
        <Panel className="p-3 space-y-1">
          <span className="text-[11px] text-muted">Groq Cloud & Local AI</span>
          <p className="text-xs font-semibold text-ink truncate">
            {aiStatusQuery.data?.cloud.configured ? `Groq: ${aiStatusQuery.data.cloud.model || 'ready'}` : 'Groq QGen unavailable'}
          </p>
          <span className="text-[10px] text-muted truncate block">
            Viva AI: YuNet · SFace · YOLOX · Whisper · MiniLM
          </span>
        </Panel>
      </div>

      {/* Visual Animated Pipeline */}
      <Panel className="p-5 space-y-4">
        <SectionHeader
          title="Live Decision Pipeline"
          subtitle={
            activeRoute
              ? `Inspecting request ${activeRoute.requestId} (${formatTimestamp(activeRoute.timestamp)})`
              : 'Waiting for a routed AI request'
          }
          action={activeRoute ? <PathBadge path={activeRoute.selectedPath} /> : null}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-2.5 items-stretch">
          {[
            {
              step: '1. Incoming Request',
              icon: Cpu,
              val: lastOrch ? `${lastOrch.aiRequest.workloadType}` : activeRoute?.requestId || 'Idle',
              sub: lastOrch ? `${lastOrch.aiRequest.complexity} · ${lastOrch.aiRequest.priority}` : 'Submit workload below',
              active: Boolean(activeRoute),
            },
            {
              step: '2. Resource Monitor',
              icon: Activity,
              val: resourcesQuery.data
                ? `CPU ${resourcesQuery.data.cpuUsage.toFixed(0)}% · RAM ${resourcesQuery.data.ramUsage.toFixed(0)}%`
                : 'Unavailable',
              sub: resourcesQuery.data
                ? `${resourcesQuery.data.ramAvailableMb} MB free · ${resourcesQuery.data.networkStatus}`
                : 'Go offline',
              active: Boolean(resourcesQuery.data),
            },
            {
              step: '3. Feasibility Filter',
              icon: Filter,
              val: activeRoute?.feasiblePaths
                ? `${activeRoute.feasiblePaths.length} feasible`
                : activeRoute
                ? 'Evaluated'
                : '—',
              sub: activeRoute?.infeasiblePaths
                ? `${Object.keys(activeRoute.infeasiblePaths).length} disqualified`
                : 'Constraint check',
              active: Boolean(activeRoute),
            },
            {
              step: '4. Multi-Objective Score',
              icon: Sliders,
              val: activeRoute?.scores && activeRoute.selectedPath in activeRoute.scores
                ? `Score ${Number(activeRoute.scores[activeRoute.selectedPath]).toFixed(2)}`
                : activeRoute?.cacheHit
                ? 'Cache Short-Circuit'
                : '—',
              sub: `Go decision: ${formatMs(lastOrch?.routingLatencyMs ?? activeRoute?.latencyMs)}`,
              active: Boolean(activeRoute),
            },
            {
              step: '5. Execution Path',
              icon: GitBranch,
              val: activeRoute?.selectedPath || '—',
              sub: activeRoute?.cacheHit ? 'CACHE HIT' : 'Adapter dispatched',
              active: Boolean(activeRoute),
            },
            {
              step: '6. AI Result',
              icon: CheckCircle2,
              val: lastOrch ? `AI: ${formatMs(lastOrch.aiInferenceLatencyMs)}` : activeRoute ? 'Executed' : '—',
              sub: lastOrch?.aiRequest.status || 'Python / Cache output',
              active: Boolean(lastOrch || activeRoute),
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
                  <Icon className={cn('w-3.5 h-3.5', stage.active ? 'text-cyan-300' : 'text-muted')} />
                </div>
                <div className="mt-2">
                  <p className="text-xs font-semibold text-ink truncate" title={stage.val}>
                    {stage.val}
                  </p>
                  <p className="text-[11px] text-muted truncate mt-0.5">{stage.sub}</p>
                </div>
                {idx < 5 && (
                  <ArrowRight className="hidden xl:block w-3.5 h-3.5 text-muted/50 absolute -right-2.5 top-1/2 -translate-y-1/2 z-10 bg-canvas rounded-full" />
                )}
              </motion.div>
            );
          })}
        </div>

        {/* All 6 Execution Paths Highlight Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2">
          {ALL_PATHS.map((p) => {
            const selected = activeRoute?.selectedPath === p.id;
            const infeasibleReason = activeRoute?.infeasiblePaths?.[p.id];
            const pathScore = activeRoute?.scores?.[p.id];

            return (
              <div
                key={p.id}
                className={cn(
                  'rounded-xl border p-3 transition-all',
                  selected
                    ? 'border-violet-500/60 bg-violet-500/12 shadow-panel'
                    : infeasibleReason
                    ? 'border-rose-500/20 bg-rose-500/5 opacity-80'
                    : 'border-border bg-elevated/40'
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold text-ink">{p.title}</span>
                  {selected ? (
                    <Badge variant="violet">SELECTED</Badge>
                  ) : infeasibleReason ? (
                    <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  ) : null}
                </div>
                <p className="text-[10px] text-muted mt-1">{p.desc}</p>
                {pathScore !== undefined && (
                  <p className="text-[11px] font-mono text-cyan-300 mt-1.5">Score: {Number(pathScore).toFixed(3)}</p>
                )}
                {infeasibleReason && (
                  <p className="text-[10px] text-rose-300 mt-1.5 line-clamp-2" title={infeasibleReason}>
                    {infeasibleReason}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {activeRoute?.reasoning && (
          <div className="rounded-lg border border-border bg-elevated/50 px-3.5 py-2.5 text-xs space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-ink">Go Router Reasoning:</span>
              {activeRoute.reasonCode && <Badge variant="cyan">{activeRoute.reasonCode}</Badge>}
              {activeRoute.privacyRestricted && (
                <Badge variant="violet">
                  <Lock className="w-3 h-3" />
                  PRIVACY ENFORCED
                </Badge>
              )}
              {activeRoute.fallbackUsed && <Badge variant="amber">FALLBACK USED</Badge>}
            </div>
            <p className="text-muted">{activeRoute.reasoning}</p>
          </div>
        )}
      </Panel>

      {/* Lab Condition Simulator + Live Workload Dispatcher */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-5 p-4 space-y-4">
          <SectionHeader
            title="Dispatch Real AI Workload"
            subtitle="Sends POST /api/ai/requests through Spring → Go → Python"
          />

          <div className="space-y-3 text-xs">
            <select
              value={sessionId || sessions[0]?.sessionId || ''}
              onChange={(e) => setSessionId(e.target.value)}
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-ink"
            >
              <option value="">Select session context...</option>
              {sessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionId} — {s.topic}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-3 gap-2">
              <select
                value={workloadType}
                onChange={(e) => setWorkloadType(e.target.value as WorkloadType)}
                className="col-span-3 sm:col-span-1 rounded-lg border border-border bg-elevated px-2.5 py-2 text-ink"
              >
                <option value="ANSWER_EVALUATION">ANSWER_EVALUATION (Local Only)</option>
                <option value="COMMUNICATION_ANALYSIS">COMMUNICATION_ANALYSIS (Local Only)</option>
                <option value="FOLLOW_UP_GENERATION">FOLLOW_UP_GENERATION (Local AI Only)</option>
                <option value="QUESTION_GENERATION">QUESTION_GENERATION (Mgmt Cloud/Local)</option>
              </select>
              <select
                value={complexity}
                onChange={(e) => setComplexity(e.target.value as Complexity)}
                className="rounded-lg border border-border bg-elevated px-2.5 py-2 text-ink"
              >
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
              </select>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="rounded-lg border border-border bg-elevated px-2.5 py-2 text-ink"
              >
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
              </select>
            </div>

            <input
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder="Prompt / question..."
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-ink"
            />
            <textarea
              rows={2}
              value={studentAnswer}
              onChange={(e) => setStudentAnswer(e.target.value)}
              placeholder="Transcript / candidate answer..."
              className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-ink"
            />

            <button
              type="button"
              disabled={executeMut.isPending}
              onClick={() => executeMut.mutate()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-45 py-2 font-medium text-white"
            >
              <Play className="w-3.5 h-3.5" />
              {executeMut.isPending ? 'Routing...' : 'Route & Execute Request'}
            </button>
          </div>

          <div className="border-t border-border pt-3 space-y-2">
            <p className="text-[11px] font-semibold text-muted uppercase tracking-wider">
              Go Lab Condition Simulation (/api/benchmark/simulate)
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
        </Panel>

        {/* Execution Output + Benchmark + Recent History */}
        <Panel className="lg:col-span-7 p-4 space-y-4">
          <SectionHeader
            title="Execution Outcome & Go Routing Audit"
            subtitle="Separates routing decision latency from Python AI inference latency"
          />

          {benchmark && (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-cyan-200">AI-ROUTE vs Fixed Baseline ({benchmark.baselineFixedPath})</span>
                <Badge variant={benchmark.adaptationObserved ? 'emerald' : 'default'}>
                  {benchmark.adaptationObserved ? 'ADAPTATION OBSERVED' : 'MATCHED'}
                </Badge>
              </div>
              <p className="text-muted">
                AI-ROUTE chose <strong className="text-ink">{benchmark.aiRouteSelectedPath}</strong> ({formatMs(benchmark.aiRouteLatencyMs)}) vs Baseline ({formatMs(benchmark.baselineLatencyMs)}).
              </p>
              <p className="text-[11px] text-muted">{benchmark.analysis}</p>
            </div>
          )}

          {lastOrch ? (
            <div className="rounded-xl border border-border bg-elevated/60 p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-ink">{lastOrch.aiRequest.requestId}</span>
                <div className="flex items-center gap-2">
                  <Badge variant="cyan">Route: {formatMs(lastOrch.routingLatencyMs)}</Badge>
                  <Badge variant="violet">AI: {formatMs(lastOrch.aiInferenceLatencyMs)}</Badge>
                  <PathBadge path={lastOrch.routingDecision.selectedPath} />
                </div>
              </div>
              <pre className="text-[11px] font-mono text-muted bg-surface rounded-lg p-2.5 overflow-x-auto max-h-40">
                {JSON.stringify(lastOrch.executionOutput, null, 2)}
              </pre>
            </div>
          ) : null}

          {(historyQuery.data?.history ?? []).length === 0 ? (
            <EmptyState
              title="No routing history recorded yet"
              description="Dispatch a workload on the left to observe live Go Router decisions and separated inference timings."
            />
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-border text-xs">
              {(historyQuery.data?.history ?? []).slice(0, 15).map((item) => (
                <div key={item.requestId} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[11px] text-ink">{item.requestId}</span>
                      {item.cacheHit && <Badge variant="emerald">CACHE HIT</Badge>}
                      {item.privacyRestricted && <Badge variant="violet">PRIVACY LOCAL-ONLY</Badge>}
                      {item.fallbackUsed && <Badge variant="amber">FALLBACK</Badge>}
                      {item.providerOrModel && <span className="text-[10px] font-mono text-cyan-300">{item.providerOrModel}</span>}
                    </div>
                    <p className="text-[11px] text-muted truncate">{item.reasoning}</p>
                    {item.infeasiblePaths && Object.keys(item.infeasiblePaths).length > 0 && (
                      <p className="text-[10px] text-rose-300/80 truncate">
                        Rejected: {Object.entries(item.infeasiblePaths).map(([k, v]) => `${k} (${v})`).join(' · ')}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[11px] text-muted">{formatMs(item.latencyMs)}</span>
                    <PathBadge path={item.selectedPath} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </motion.div>
  );
};
