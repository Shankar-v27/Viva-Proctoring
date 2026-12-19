import React, { useMemo } from 'react';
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
  Layers,
  Lock,
  Network,
  Server,
  Wifi,
} from 'lucide-react';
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
import { SessionStatusBadge } from '@/components/ui/SessionStatusBadge';
import { PathBadge } from '@/components/routing/PathBadge';
import { cn, formatMs, formatTimestamp } from '@/utils/cn';

export const DashboardPage: React.FC = () => {
  const health = useInfraHealth();
  const { sessions, isLoading: sessionsLoading } = useKnownSessions();
  const { events } = useVivaSocket();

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

  const prioritizedSessions = useMemo(() => {
    const rank = { ACTIVE: 0, CREATED: 1, COMPLETED: 2, CANCELLED: 3 };
    return [...sessions]
      .sort((a, b) => {
        const ra = rank[a.status] ?? 4;
        const rb = rank[b.status] ?? 4;
        if (ra !== rb) return ra - rb;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      })
      .slice(0, 5);
  }, [sessions]);

  const pathTotals = useMemo(() => {
    const items = historyQuery.data?.history ?? [];
    let local = 0;
    let cloud = 0;
    let cache = 0;
    let fallback = 0;
    items.forEach((item) => {
      if (item.selectedPath === 'CACHE') cache += 1;
      else if (item.selectedPath === 'CLOUD_API') cloud += 1;
      else if (item.selectedPath === 'OFFLINE_FALLBACK') fallback += 1;
      else local += 1;
    });
    return { total: items.length, local, cloud, cache, fallback };
  }, [historyQuery.data?.history]);

  const latestDecision = historyQuery.data?.history?.[0] ?? null;

  const kpiCards = [
    {
      label: 'Total Viva Sessions',
      value: sessions.length,
      decimals: 0,
      suffix: '',
      hint: `${activeSessionsCount} active · ${completedSessionsCount} completed`,
      icon: Layers,
      accent: 'text-violet-300',
    },
    {
      label: 'AI Requests Processed',
      value: metrics ? metrics.totalRequests : null,
      decimals: 0,
      suffix: '',
      hint: metrics
        ? `${metrics.cacheHits} cache hits · ${metrics.fallbackRequests} fallbacks`
        : 'Waiting for Go Router',
      icon: Cpu,
      accent: 'text-cyan-300',
    },
    {
      label: 'Avg AI Inference / Route',
      value: observedPythonInferenceAvgMs ?? (metrics ? metrics.averageLatency : null),
      decimals: 1,
      suffix: ' ms',
      hint:
        observedPythonInferenceAvgMs !== null
          ? `Python avg · Go route ${formatMs(metrics?.averageRoutingLatencyMs ?? metrics?.averageLatency)}`
          : metrics
          ? `Go route avg ${formatMs(metrics.averageRoutingLatencyMs ?? metrics.averageLatency)}`
          : 'Metrics unavailable',
      icon: Gauge,
      accent: 'text-blue-300',
    },
    {
      label: 'Execution Success Rate',
      value: routingSuccessRate,
      decimals: 1,
      suffix: '%',
      hint: health.resources
        ? `CPU ${health.resources.cpuUsage.toFixed(0)}% · RAM ${health.resources.ramUsage.toFixed(0)}%`
        : metrics
        ? `${metrics.failedRequests} failed requests`
        : 'Go Router offline',
      icon: CheckCircle2,
      accent: 'text-emerald-300',
    },
  ];

  const serviceItems = [
    {
      name: 'Spring Boot Control Plane',
      detail: 'Auth, Sessions & Orchestration (:8080)',
      ok: health.springBootUp,
      badge: health.springBootUp ? 'ONLINE' : 'OFFLINE',
      icon: Server,
    },
    {
      name: 'Go Resource-Aware Router',
      detail: 'Feasibility, Privacy & Scoring (:8082)',
      ok: health.goRouterUp,
      badge: health.goRouterUp ? 'ACTIVE' : 'OFFLINE',
      icon: GitBranch,
    },
    {
      name: 'Local Python AI Runtime',
      detail: 'YuNet · SFace · YOLOX · Whisper · MiniLM',
      ok: health.pythonAiUp,
      badge: health.pythonAiUp ? 'READY' : 'OFFLINE',
      icon: Cpu,
    },
    {
      name: 'Groq Cloud (Question Gen Only)',
      detail: aiStatusQuery.data?.cloud.configured
        ? `${aiStatusQuery.data.cloud.provider} · ${aiStatusQuery.data.cloud.model || 'ready'}`
        : aiStatusQuery.data?.cloud.reason || 'Unconfigured',
      ok: Boolean(aiStatusQuery.data?.cloud.configured),
      badge: aiStatusQuery.data?.cloud.configured ? 'READY' : 'UNAVAILABLE',
      icon: Network,
    },
    {
      name: 'PostgreSQL & STOMP WebSocket',
      detail: health.postgresAccessible ? 'JPA connected · /topic/events' : 'Persistence probe failing',
      ok: health.postgresAccessible && health.wsStatus === 'CONNECTED',
      badge: health.postgresAccessible ? (health.wsStatus === 'CONNECTED' ? 'SYNCED' : 'DB OK') : 'OFFLINE',
      icon: Database,
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Infrastructure Command Center</h1>
          <p className="text-xs text-muted mt-1">
            Viva operations, live service health, host capacity, and real-time routing summary
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            AI Router
          </Link>
          <Link
            to="/management/monitoring"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface hover:bg-elevated px-3.5 py-2 text-xs font-medium text-ink transition-colors"
          >
            <Activity className="w-3.5 h-3.5 text-emerald-300" />
            Monitor Live
          </Link>
        </div>
      </div>

      {!health.springBootUp && !health.isChecking && (
        <UnavailableNotice
          title="Spring Boot Control Plane (:8080) unreachable"
          message="Verify Spring Boot is running on port 8080 alongside Go Router (:8082) and Python AI (:8001). Live data will populate automatically once connected."
        />
      )}

      {/* 4 Focused KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {kpiCards.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: idx * 0.03 }}
            >
              <Panel hover className="p-4 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-muted">{kpi.label}</span>
                  <Icon className={`w-4 h-4 ${kpi.accent}`} />
                </div>
                <div className="mt-2.5">
                  {sessionsLoading && idx === 0 ? (
                    <SkeletonBlock className="h-7 w-16" />
                  ) : (
                    <p className="text-2xl font-semibold tracking-tight text-ink">
                      <AnimatedCounter value={kpi.value} decimals={kpi.decimals} suffix={kpi.suffix} />
                    </p>
                  )}
                  <p className="text-[11px] text-muted mt-1 truncate">{kpi.hint}</p>
                </div>
              </Panel>
            </motion.div>
          );
        })}
      </div>

      {/* System Health + Active/Recent Viva Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Compact Service Health & Host Capacity */}
        <Panel className="lg:col-span-5 p-4 space-y-4">
          <SectionHeader
            title="System Health & Capacity"
            subtitle="Live backend probes & host CPU/RAM telemetry"
            action={
              health.resources ? (
                <Badge variant={health.resources.networkStatus === 'GOOD' ? 'emerald' : 'amber'}>
                  <Wifi className="w-3 h-3" />
                  {health.resources.networkStatus}
                </Badge>
              ) : null
            }
          />

          <div className="space-y-2">
            {serviceItems.map((svc) => {
              const Icon = svc.icon;
              return (
                <div
                  key={svc.name}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-elevated/50 px-3 py-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-3.5 h-3.5 text-muted shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-ink truncate">{svc.name}</p>
                      <p className="text-[10px] text-muted truncate">{svc.detail}</p>
                    </div>
                  </div>
                  <Badge variant={svc.ok ? 'emerald' : 'rose'}>
                    <StatusDot state={svc.ok ? 'online' : 'offline'} pulse={svc.ok} />
                    {svc.badge}
                  </Badge>
                </div>
              );
            })}
          </div>

          {health.resources && (
            <div className="pt-2 border-t border-border space-y-2.5 text-xs">
              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-muted">CPU Load</span>
                  <span className="font-mono text-ink">{health.resources.cpuUsage.toFixed(1)}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-elevated overflow-hidden">
                  <div
                    className="h-full rounded-full bg-cyan-400 transition-all"
                    style={{ width: `${Math.min(100, Math.max(2, health.resources.cpuUsage))}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-muted">
                    RAM Usage ({health.resources.ramAvailableMb} MB free)
                  </span>
                  <span className="font-mono text-ink">{health.resources.ramUsage.toFixed(1)}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-elevated overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      health.resources.ramUsage > 85 ? 'bg-amber-400' : 'bg-violet-400'
                    )}
                    style={{ width: `${Math.min(100, Math.max(2, health.resources.ramUsage))}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </Panel>

        {/* Viva Sessions Overview */}
        <Panel className="lg:col-span-7 p-4 space-y-4">
          <SectionHeader
            title="Recent & Active Viva Sessions"
            subtitle="Jump directly into a session inspection, proctoring feed, or routing journey"
            action={
              <Link to="/management/sessions" className="text-xs text-cyan-300 hover:underline">
                View all
              </Link>
            }
          />

          {prioritizedSessions.length === 0 ? (
            <EmptyState
              title="No Viva sessions yet"
              description="Create a Viva session from approved Question Bank items to monitor live exams and routing."
              icon={<Layers className="w-5 h-5" />}
            />
          ) : (
            <div className="divide-y divide-border">
              {prioritizedSessions.map((s) => (
                <div
                  key={s.sessionId}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        to={`/management/sessions/${s.sessionId}`}
                        className="font-mono font-medium text-violet-300 hover:underline"
                      >
                        {s.sessionId}
                      </Link>
                      <SessionStatusBadge status={s.status} />
                      <span className="text-[11px] text-muted font-mono">{s.studentId}</span>
                    </div>
                    <p className="text-xs text-ink truncate mt-0.5">{s.topic}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-mono text-muted">
                      {formatTimestamp(s.startedAt || s.createdAt)}
                    </span>
                    <Link
                      to={`/management/sessions/${s.sessionId}`}
                      className="rounded-md border border-border bg-elevated hover:bg-subtle px-2.5 py-1 text-[11px] text-ink"
                    >
                      Inspect
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* Concise Routing Summary + Live Activity Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-6 p-4 space-y-4">
          <SectionHeader
            title="AI Routing Snapshot"
            subtitle="Live execution distribution across Local, Cache, Groq Cloud, and Fallback"
            action={
              <Link to="/management/routing" className="text-xs text-violet-300 hover:underline">
                Open Viva Routing Journey
              </Link>
            }
          />

          {!latestDecision && pathTotals.total === 0 ? (
            <EmptyState
              title="No routing activity yet"
              description="Live decisions from Question Bank and Student Viva sessions will summarize here automatically."
              icon={<GitBranch className="w-5 h-5" />}
            />
          ) : (
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-lg border border-border bg-elevated/55 px-3 py-2">
                  <span className="text-[10px] text-muted">Local AI</span>
                  <p className="text-base font-semibold font-mono text-violet-300">{pathTotals.local}</p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/55 px-3 py-2">
                  <span className="text-[10px] text-muted">Cache Hits</span>
                  <p className="text-base font-semibold font-mono text-emerald-300">{pathTotals.cache}</p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/55 px-3 py-2">
                  <span className="text-[10px] text-muted">Cloud (Groq)</span>
                  <p className="text-base font-semibold font-mono text-sky-300">{pathTotals.cloud}</p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/55 px-3 py-2">
                  <span className="text-[10px] text-muted">Fallback</span>
                  <p className="text-base font-semibold font-mono text-amber-300">{pathTotals.fallback}</p>
                </div>
              </div>

              {latestDecision && (
                <div className="rounded-xl border border-violet-500/25 bg-violet-500/5 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] uppercase tracking-wider font-semibold text-violet-300">
                        Latest Live Route
                      </span>
                      <span className="font-mono text-[11px] text-ink">{latestDecision.requestId}</span>
                      {latestDecision.cacheHit && <Badge variant="emerald">CACHE HIT</Badge>}
                      {latestDecision.privacyRestricted && (
                        <Badge variant="violet">
                          <Lock className="w-3 h-3" />
                          LOCAL ONLY
                        </Badge>
                      )}
                      {latestDecision.fallbackUsed && <Badge variant="amber">FALLBACK</Badge>}
                    </div>
                    <p className="text-[11px] text-muted truncate mt-0.5">{latestDecision.reasoning}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono text-cyan-300">
                      {formatMs(latestDecision.routingLatencyMs ?? latestDecision.latencyMs)}
                    </span>
                    <PathBadge path={latestDecision.selectedPath} />
                  </div>
                </div>
              )}
            </div>
          )}
        </Panel>

        <Panel className="lg:col-span-6 p-4 space-y-4">
          <SectionHeader
            title="Live STOMP Activity Feed"
            subtitle="Real-time events from /topic/events"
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
              description="Live events appear here automatically as sessions start, proctoring runs, and answers are graded."
              icon={<Activity className="w-5 h-5" />}
            />
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-border">
              {events.slice(0, 10).map((ev, i) => (
                <div key={`${ev.timestamp}-${ev.requestId}-${i}`} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-2 flex-wrap">
                    <Badge variant="cyan">{ev.eventType}</Badge>
                    {ev.sessionId && (
                      <Link
                        to={`/management/sessions/${ev.sessionId}`}
                        className="font-mono text-[11px] text-violet-300 hover:underline truncate"
                      >
                        {ev.sessionId}
                      </Link>
                    )}
                    {ev.requestId && (
                      <span className="text-[11px] text-muted font-mono">{ev.requestId}</span>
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
