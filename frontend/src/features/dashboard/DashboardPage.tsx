import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Database,
  Gauge,
  GitBranch,
  HardDrive,
  Layers,
  Network,
  Radio,
  Server,
  Sparkles,
  Wifi,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getLiveRoutingHistory, getQuestionBankAIStatus } from '@/lib/api/endpoints';
import { useInfraHealth } from '@/hooks/useInfraHealth';
import { useKnownSessions } from '@/hooks/useKnownSessions';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { AnimatedCounter } from '@/components/ui/AnimatedCounter';
import {
  Badge,
  EmptyState,
  Panel,
  SectionHeader,
  SkeletonBlock,
  StatusDot,
  UnavailableNotice,
} from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { formatMs, formatTimestamp } from '@/utils/cn';
import type { ExecutionPath } from '@/types/api';

interface ResourceSample {
  time: string;
  cpu: number;
  ram: number;
}

const PATH_COLORS: Record<ExecutionPath, string> = {
  HIGHER_CAPABILITY_LOCAL: '#8b5cf6',
  LIGHTWEIGHT_LOCAL: '#06b6d4',
  LOCAL_MODEL: '#a855f7',
  CLOUD_API: '#0ea5e9',
  SIMULATED_CLOUD: '#3b82f6',
  CACHE: '#10b981',
  OFFLINE_FALLBACK: '#f59e0b',
};

export const DashboardPage: React.FC = () => {
  const health = useInfraHealth();
  const { sessions, isLoading: sessionsLoading } = useKnownSessions();
  const { events } = useVivaSocket();
  const [samples, setSamples] = useState<ResourceSample[]>([]);

  const historyQuery = useQuery({
    queryKey: ['routing', 'live', 'history', 50],
    queryFn: () => getLiveRoutingHistory(50),
    refetchInterval: 6000,
    retry: false,
  });

  const aiStatusQuery = useQuery({
    queryKey: ['question-bank', 'ai-status'],
    queryFn: getQuestionBankAIStatus,
    refetchInterval: 15000,
    retry: false,
  });

  useEffect(() => {
    if (!health.resources) return;
    const sample: ResourceSample = {
      time: new Date().toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' }),
      cpu: Number(health.resources.cpuUsage.toFixed(1)),
      ram: Number(health.resources.ramUsage.toFixed(1)),
    };
    setSamples((prev) => [...prev.slice(-23), sample]);
  }, [health.resources]);

  const activeSessionsCount = useMemo(
    () => sessions.filter((s) => s.status === 'ACTIVE').length,
    [sessions]
  );
  const completedSessionsCount = useMemo(
    () => sessions.filter((s) => s.status === 'COMPLETED').length,
    [sessions]
  );

  const metrics = health.metrics;
  const routingSuccessRate = useMemo(() => {
    if (!metrics || !metrics.totalRequests) return null;
    return ((metrics.totalRequests - (metrics.failedRequests || 0)) / metrics.totalRequests) * 100;
  }, [metrics]);

  // Separate observed Python processingTimeMs from Go routing latency using real completed WS events
  const observedPythonInferenceAvgMs = useMemo(() => {
    const times: number[] = [];
    events.forEach((ev) => {
      if (ev.eventType === 'AI_REQUEST_COMPLETED' && ev.payload && typeof ev.payload === 'object') {
        const pt = (ev.payload as { processingTimeMs?: unknown }).processingTimeMs;
        if (typeof pt === 'number' && !Number.isNaN(pt)) times.push(pt);
      }
    });
    if (times.length === 0) return null;
    return times.reduce((a, b) => a + b, 0) / times.length;
  }, [events]);

  const pathDistribution = useMemo(() => {
    const counts: Record<ExecutionPath, number> = {
      HIGHER_CAPABILITY_LOCAL: 0,
      LIGHTWEIGHT_LOCAL: 0,
      LOCAL_MODEL: 0,
      CLOUD_API: 0,
      CACHE: 0,
      SIMULATED_CLOUD: 0,
      OFFLINE_FALLBACK: 0,
    };
    const items = historyQuery.data?.history ?? [];
    items.forEach((item) => {
      if (item.selectedPath in counts) {
        counts[item.selectedPath] += 1;
      }
    });
    return (Object.keys(counts) as ExecutionPath[]).map((path) => ({
      path,
      short:
        path === 'HIGHER_CAPABILITY_LOCAL'
          ? 'High Local'
          : path === 'LIGHTWEIGHT_LOCAL'
          ? 'Light Local'
          : path === 'LOCAL_MODEL'
          ? 'Ollama'
          : path === 'CLOUD_API'
          ? 'Cloud API'
          : path === 'SIMULATED_CLOUD'
          ? 'Sim Cloud'
          : path === 'OFFLINE_FALLBACK'
          ? 'Fallback'
          : 'Cache',
      count: counts[path],
      color: PATH_COLORS[path],
    }));
  }, [historyQuery.data]);

  const kpiCards = [
    {
      label: 'Tracked Viva Sessions',
      value: sessions.length,
      decimals: 0,
      suffix: '',
      hint: 'Synced from Spring Boot session registry',
      icon: Layers,
      accent: 'text-violet-300',
    },
    {
      label: 'Active Sessions',
      value: activeSessionsCount,
      decimals: 0,
      suffix: '',
      hint: 'Currently running examinations',
      icon: Radio,
      accent: 'text-emerald-300',
    },
    {
      label: 'Completed Sessions',
      value: completedSessionsCount,
      decimals: 0,
      suffix: '',
      hint: 'Finalized viva sessions with reports',
      icon: CheckCircle2,
      accent: 'text-cyan-300',
    },
    {
      label: 'AI Requests Processed',
      value: metrics ? metrics.totalRequests : null,
      decimals: 0,
      suffix: '',
      hint: metrics ? `${metrics.cacheHits} cache hits · ${metrics.fallbackRequests} fallbacks` : 'Go Router telemetry unavailable',
      icon: Cpu,
      accent: 'text-blue-300',
    },
    {
      label: 'Avg AI Inference / Route',
      value: observedPythonInferenceAvgMs ?? (metrics ? metrics.averageLatency : null),
      decimals: 1,
      suffix: ' ms',
      hint:
        observedPythonInferenceAvgMs !== null
          ? `Python avg · Go route avg ${formatMs(metrics?.averageLatency)}`
          : metrics
          ? 'Go Router execution avg (live WS inference idle)'
          : 'Metrics unavailable',
      icon: Gauge,
      accent: 'text-violet-300',
    },
    {
      label: 'Execution Success Rate',
      value: routingSuccessRate,
      decimals: 1,
      suffix: '%',
      hint: metrics ? `${metrics.failedRequests} failed (${metrics.cacheHits} cache hits)` : 'Go Router offline',
      icon: Sparkles,
      accent: 'text-emerald-300',
    },
  ];

  const recentDecisions = (historyQuery.data?.history ?? []).slice(0, 6);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-6"
    >
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Infrastructure Command Center</h1>
          <p className="text-xs text-muted mt-1">
            Real-time telemetry across Go Resource Router (:8082), Python Multimodal Execution (:8001), and Spring Boot Control Plane (:8080)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/management/sessions"
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white px-3.5 py-2 text-xs font-medium transition-colors"
          >
            New Viva Session
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/management/routing"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface hover:bg-elevated px-3.5 py-2 text-xs font-medium text-ink transition-colors"
          >
            <GitBranch className="w-3.5 h-3.5 text-cyan-300" />
            Routing Console
          </Link>
        </div>
      </div>

      {!health.springBootUp && !health.isChecking && (
        <UnavailableNotice
          title="Spring Boot Control Plane (:8080) unreachable"
          message="Verify Spring Boot is running on port 8080 alongside Go Router (:8082) and Python AI (:8001). Real-time data will populate automatically once reachable."
        />
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3.5">
        {kpiCards.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: idx * 0.03 }}
            >
              <Panel hover className="p-4 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-muted">{kpi.label}</span>
                  <Icon className={`w-4 h-4 ${kpi.accent}`} />
                </div>
                <div className="mt-3">
                  {sessionsLoading && idx < 3 ? (
                    <SkeletonBlock className="h-7 w-16" />
                  ) : (
                    <p className="text-2xl font-semibold tracking-tight text-ink">
                      <AnimatedCounter value={kpi.value} decimals={kpi.decimals} suffix={kpi.suffix} />
                    </p>
                  )}
                  <p className="text-[11px] text-muted mt-1 line-clamp-1">{kpi.hint}</p>
                </div>
              </Panel>
            </motion.div>
          );
        })}
      </div>

      {/* Infrastructure Health + Live Resource Telemetry */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* B. AI Infrastructure Health */}
        <Panel className="lg:col-span-5 p-4 space-y-4">
          <SectionHeader
            title="AI Infrastructure Health"
            subtitle="Live probe status without fabricated indicators"
            action={
              <Link to="/management/settings" className="text-xs text-cyan-300 hover:underline">
                Details
              </Link>
            }
          />
          <div className="space-y-2.5">
            {[
              {
                name: 'Spring Boot Control Plane',
                sub: 'REST & Orchestration (:8080)',
                ok: health.springBootUp,
                statusText: health.springBootUp ? 'HEALTHY' : 'UNREACHABLE',
                icon: Server,
              },
              {
                name: 'Go Resource-Aware Router',
                sub: 'Feasibility & Multi-Objective Scoring (:8082)',
                ok: health.goRouterUp,
                statusText: health.goRouterUp ? 'ROUTING ACTIVE' : 'UNREACHABLE',
                icon: GitBranch,
              },
              {
                name: 'Python AI Execution Layer',
                sub: health.pythonInfo
                  ? `${health.pythonInfo.device?.toUpperCase() || 'CPU'} · ${(health.pythonInfo.services || []).length} services`
                  : 'FastAPI Vision/Speech/Eval (:8001)',
                ok: health.pythonAiUp,
                statusText: health.pythonAiUp ? 'INFERENCE READY' : 'UNAVAILABLE',
                icon: Cpu,
              },
              {
                name: 'Local Ollama LLM Server',
                sub: aiStatusQuery.data
                  ? aiStatusQuery.data.ollama.available
                    ? `Active · ${(aiStatusQuery.data.ollama.installedModels ?? []).slice(0, 2).join(', ') || aiStatusQuery.data.ollama.selectedModel || 'local'}`
                    : aiStatusQuery.data.ollama.error || 'Ollama offline'
                  : 'Checking localhost:11434...',
                ok: Boolean(aiStatusQuery.data?.ollama.available),
                statusText: aiStatusQuery.data?.ollama.available ? 'OLLAMA READY' : 'UNAVAILABLE',
                icon: Sparkles,
              },
              {
                name: 'Cloud Question-Gen API (Management Only)',
                sub: aiStatusQuery.data
                  ? aiStatusQuery.data.cloud.configured
                    ? `${aiStatusQuery.data.cloud.provider || 'Approved Free-Tier'} configured`
                    : aiStatusQuery.data.cloud.reason || 'Disabled or unconfigured'
                  : 'Checking policy...',
                ok: Boolean(aiStatusQuery.data?.cloud.configured),
                statusText: aiStatusQuery.data?.cloud.configured ? 'QGEN PERMITTED' : 'UNAVAILABLE',
                icon: Network,
              },
              {
                name: 'Database Persistence (PostgreSQL / JPA)',
                sub: health.postgresAccessible ? 'Verified via /api/students query' : 'Persistence probe failing',
                ok: health.postgresAccessible,
                statusText: health.postgresAccessible ? 'CONNECTED' : 'UNAVAILABLE',
                icon: Database,
              },
              {
                name: 'STOMP WebSocket Broker',
                sub: '/ws · /topic/events & /topic/session/{id}',
                ok: health.wsStatus === 'CONNECTED',
                statusText: health.wsStatus,
                icon: Wifi,
              },
            ].map((svc) => {
              const Icon = svc.icon;
              return (
                <div
                  key={svc.name}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-elevated/55 px-3 py-2.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-8 w-8 rounded-lg border border-border bg-surface flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-muted" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-ink truncate">{svc.name}</p>
                      <p className="text-[11px] text-muted truncate">{svc.sub}</p>
                    </div>
                  </div>
                  <Badge variant={svc.ok ? 'emerald' : 'rose'}>
                    <StatusDot state={svc.ok ? 'online' : 'offline'} pulse={svc.ok} />
                    {svc.statusText}
                  </Badge>
                </div>
              );
            })}
          </div>
        </Panel>

        {/* D. System Resource Monitoring */}
        <Panel className="lg:col-span-7 p-4 space-y-4">
          <SectionHeader
            title="System Resource Monitoring"
            subtitle="Live host CPU, RAM, and network state sampled from Go Router"
            action={
              health.resources ? (
                <div className="flex items-center gap-2">
                  <Badge variant={health.resources.networkStatus === 'GOOD' ? 'emerald' : 'amber'}>
                    <Network className="w-3 h-3" />
                    {health.resources.networkStatus}
                  </Badge>
                  {health.resources.isSimulated && <Badge variant="amber">SIMULATED OVERRIDE</Badge>}
                </div>
              ) : null
            }
          />

          {!health.resources ? (
            <EmptyState
              title="Resource telemetry unavailable"
              description="Go Router (/api/resources/current) is offline or unreachable."
              icon={<HardDrive className="w-5 h-5" />}
            />
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-lg border border-border bg-elevated/60 p-3">
                  <p className="text-[11px] text-muted">CPU Utilization</p>
                  <p className="text-lg font-semibold text-ink mt-0.5">{health.resources.cpuUsage.toFixed(1)}%</p>
                  <p className="text-[10px] text-muted">{health.resources.cpuPressure || 'Observed'}</p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/60 p-3">
                  <p className="text-[11px] text-muted">RAM Utilization</p>
                  <p className="text-lg font-semibold text-ink mt-0.5">{health.resources.ramUsage.toFixed(1)}%</p>
                  <p className="text-[10px] text-muted">{health.resources.ramPressure || 'Observed'}</p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/60 p-3">
                  <p className="text-[11px] text-muted">Available RAM</p>
                  <p className="text-lg font-semibold text-ink mt-0.5">{health.resources.ramAvailableMb} MB</p>
                  <p className="text-[10px] text-muted">
                    {health.resources.ramAvailableMb >= 2048 ? 'High-cap feasible' : '< 2048 MB (lightweight mode)'}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/60 p-3">
                  <p className="text-[11px] text-muted">GPU / Network RTT</p>
                  <p className="text-lg font-semibold text-ink mt-0.5">
                    {health.resources.gpuAvailable ? 'GPU ON' : 'CPU-Only'}
                  </p>
                  <p className="text-[10px] text-muted">{formatMs(health.resources.latencyMs)} net latency</p>
                </div>
              </div>

              <div className="h-48 w-full">
                {samples.length < 2 ? (
                  <div className="h-full flex items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted">
                    Collecting live host resource samples every 5s ({samples.length}/2 samples)...
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={samples} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="ramGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(148,163,184,0.1)" vertical={false} />
                      <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0d111a',
                          borderColor: 'rgba(148,163,184,0.2)',
                          borderRadius: '10px',
                          fontSize: '12px',
                        }}
                      />
                      <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#06b6d4" fill="url(#cpuGrad)" strokeWidth={2} />
                      <Area type="monotone" dataKey="ram" name="RAM %" stroke="#8b5cf6" fill="url(#ramGrad)" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </>
          )}
        </Panel>
      </div>

      {/* C. Routing Intelligence + A. Live Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-6 p-4 space-y-4">
          <SectionHeader
            title="Routing Intelligence Distribution"
            subtitle="Decisions returned by Go Router (/api/routing/live/history)"
            action={
              <Link to="/management/routing" className="text-xs text-violet-300 hover:underline">
                Inspect Flow
              </Link>
            }
          />
          {(historyQuery.data?.history ?? []).length === 0 ? (
            <EmptyState
              title="No routing history yet"
              description="Submit an answer, upload a proctoring snapshot, or test workloads in Routing Intelligence to observe live decisions."
              icon={<GitBranch className="w-5 h-5" />}
            />
          ) : (
            <div className="space-y-4">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={pathDistribution} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                    <CartesianGrid stroke="rgba(148,163,184,0.1)" vertical={false} />
                    <XAxis dataKey="short" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0d111a',
                        borderColor: 'rgba(148,163,184,0.2)',
                        borderRadius: '10px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" name="Decisions" radius={[6, 6, 0, 0]}>
                      {pathDistribution.map((entry) => (
                        <Cell key={entry.path} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="divide-y divide-border border-t border-border">
                {recentDecisions.map((d) => (
                  <div key={d.requestId} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] text-ink truncate">{d.requestId}</p>
                      <p className="text-[11px] text-muted truncate">{d.reasoning}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-mono text-muted">{formatMs(d.latencyMs)}</span>
                      <PathBadge path={d.selectedPath} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>

        <Panel className="lg:col-span-6 p-4 space-y-4">
          <SectionHeader
            title="Live STOMP Activity Feed"
            subtitle="Real-time events received on /topic/events"
            action={
              <Badge variant={health.wsStatus === 'CONNECTED' ? 'emerald' : 'amber'}>
                <StatusDot state={health.wsStatus === 'CONNECTED' ? 'online' : 'offline'} pulse />
                {events.length} events
              </Badge>
            }
          />
          {events.length === 0 ? (
            <EmptyState
              title="Awaiting live WebSocket events"
              description="Once a session starts, answers are submitted, or proctoring snapshots are analyzed, Spring Boot will broadcast live STOMP events here."
              icon={<Activity className="w-5 h-5" />}
            />
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-border">
              {events.slice(0, 20).map((ev, i) => (
                <div key={`${ev.timestamp}-${ev.requestId}-${i}`} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge variant="cyan">{ev.eventType}</Badge>
                      {ev.sessionId && (
                        <Link
                          to={`/management/sessions/${ev.sessionId}`}
                          className="font-mono text-[11px] text-violet-300 hover:underline truncate"
                        >
                          {ev.sessionId}
                        </Link>
                      )}
                    </div>
                    {ev.requestId && (
                      <p className="text-[11px] text-muted font-mono mt-1">Ref: {ev.requestId}</p>
                    )}
                  </div>
                  <span className="text-[11px] text-muted shrink-0 font-mono">
                    {formatTimestamp(ev.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </motion.div>
  );
};
