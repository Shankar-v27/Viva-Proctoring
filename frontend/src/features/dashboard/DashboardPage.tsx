import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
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
import {
  Bar,
  BarChart,
  CartesianGrid,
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
  Button,
  EmptyState,
  MetricCard,
  PageHeader,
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
      .slice(0, 6);
  }, [sessions]);

  const pathDistribution = useMemo(() => {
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
    return {
      total: items.length,
      local,
      cloud,
      cache,
      fallback,
      chart: [
        { path: 'Local AI', count: local },
        { path: 'Cache Hit', count: cache },
        { path: 'Fallback', count: fallback },
        { path: 'Cloud', count: cloud },
      ],
    };
  }, [historyQuery.data?.history]);

  const latestDecision = historyQuery.data?.history?.[0] ?? null;

  const serviceItems = [
    {
      name: 'Spring Boot Control Plane',
      detail: 'Auth, Sessions & Orchestration (:8080)',
      ok: health.springBootUp,
      badge: health.springBootUp ? 'Online' : 'Offline',
      icon: Server,
    },
    {
      name: 'Go Resource-Aware Router',
      detail: 'AIFEC Feasibility, Profiler & Scheduler (:8082)',
      ok: health.goRouterUp,
      badge: health.goRouterUp ? 'Active' : 'Offline',
      icon: GitBranch,
    },
    {
      name: 'Local Python AI Runtime',
      detail: 'YuNet · SFace · YOLOX · Whisper · MiniLM',
      ok: health.pythonAiUp,
      badge: health.pythonAiUp ? 'Ready' : 'Offline',
      icon: Cpu,
    },
    {
      name: 'External Cloud LLM',
      detail: aiStatusQuery.data?.cloud.configured
        ? `${aiStatusQuery.data.cloud.provider} · ${aiStatusQuery.data.cloud.model || 'ready'}`
        : aiStatusQuery.data?.cloud.reason || 'Disabled in strict offline mode',
      ok: Boolean(aiStatusQuery.data?.cloud.configured),
      badge: aiStatusQuery.data?.cloud.configured ? 'Ready' : 'Offline',
      icon: Network,
    },
    {
      name: 'PostgreSQL & Live Events',
      detail: health.postgresAccessible ? 'JPA connected · /topic/events' : 'Persistence probe failing',
      ok: health.postgresAccessible && health.wsStatus === 'CONNECTED',
      badge: health.postgresAccessible ? (health.wsStatus === 'CONNECTED' ? 'Synced' : 'DB OK') : 'Offline',
      icon: Database,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Infrastructure Command Center"
        description="Operational overview of viva examinations, local AI service health, host capacity, and real-time routing decisions."
        actions={
          <>
            <Link to="/management/monitoring">
              <Button variant="secondary" size="sm">
                <Activity className="w-3.5 h-3.5" />
                Live Monitoring
              </Button>
            </Link>
            <Link to="/management/routing">
              <Button variant="secondary" size="sm">
                <GitBranch className="w-3.5 h-3.5" />
                AI Router
              </Button>
            </Link>
            <Link to="/management/sessions">
              <Button variant="primary" size="sm">
                New Viva Session
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            </Link>
          </>
        }
      />

      {!health.springBootUp && !health.isChecking && (
        <UnavailableNotice
          title="Spring Boot Control Plane (:8080) unreachable"
          message="Verify Spring Boot is running on port 8080 alongside Go Router (:8082) and Python AI (:8001). Live data will populate automatically once connected."
        />
      )}

      {/* Compact 4-KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Total Viva Sessions"
          icon={<Layers className="w-4 h-4" />}
          value={
            sessionsLoading ? (
              <SkeletonBlock className="h-7 w-14" />
            ) : (
              <AnimatedCounter value={sessions.length} decimals={0} />
            )
          }
          helper={`${activeSessionsCount} active · ${completedSessionsCount} completed`}
        />
        <MetricCard
          label="AI Requests Routed"
          icon={<Cpu className="w-4 h-4" />}
          value={<AnimatedCounter value={metrics ? metrics.totalRequests : null} decimals={0} />}
          helper={
            metrics
              ? `${metrics.cacheHits} cache hits · ${metrics.fallbackRequests} fallbacks`
              : 'Waiting for Go Router'
          }
        />
        <MetricCard
          label="Avg Inference / Route"
          icon={<Gauge className="w-4 h-4" />}
          value={
            <AnimatedCounter
              value={observedPythonInferenceAvgMs ?? (metrics ? metrics.averageLatency : null)}
              decimals={1}
              suffix=" ms"
            />
          }
          helper={
            observedPythonInferenceAvgMs !== null
              ? `Python avg · Go route ${formatMs(metrics?.averageRoutingLatencyMs ?? metrics?.averageLatency)}`
              : metrics
              ? `Go route avg ${formatMs(metrics.averageRoutingLatencyMs ?? metrics.averageLatency)}`
              : 'Metrics unavailable'
          }
        />
        <MetricCard
          label="Execution Success Rate"
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone={routingSuccessRate !== null && routingSuccessRate >= 95 ? 'success' : 'default'}
          value={<AnimatedCounter value={routingSuccessRate} decimals={1} suffix="%" />}
          helper={
            health.resources
              ? `CPU ${health.resources.cpuUsage.toFixed(0)}% · RAM ${health.resources.ramUsage.toFixed(0)}%`
              : metrics
              ? `${metrics.failedRequests} failed requests`
              : 'Go Router offline'
          }
        />
      </div>

      {/* System Health + Recent & Active Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-5 p-5 space-y-4">
          <SectionHeader
            title="System Health & Capacity"
            subtitle="Live local service probes and hardware utilization"
            action={
              health.resources ? (
                <Badge variant={health.resources.networkStatus === 'GOOD' ? 'success' : 'warning'}>
                  <Wifi className="w-3 h-3" />
                  {health.resources.networkStatus}
                </Badge>
              ) : null
            }
          />

          <div className="divide-y divide-border-subtle border border-border rounded-md overflow-hidden">
            {serviceItems.map((svc) => {
              const Icon = svc.icon;
              return (
                <div key={svc.name} className="flex items-center justify-between gap-3 bg-surface px-3 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 text-muted shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-ink truncate">{svc.name}</p>
                      <p className="text-[11px] text-muted truncate">{svc.detail}</p>
                    </div>
                  </div>
                  <Badge variant={svc.ok ? 'success' : 'neutral'}>
                    <StatusDot state={svc.ok ? 'online' : 'offline'} />
                    {svc.badge}
                  </Badge>
                </div>
              );
            })}
          </div>

          {health.resources && (
            <div className="pt-2 space-y-3">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-muted">CPU Load</span>
                  <span className="font-mono font-medium text-ink tabular-nums">
                    {health.resources.cpuUsage.toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-elevated overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      health.resources.cpuUsage > 85 ? 'bg-state-warning' : 'bg-brand'
                    )}
                    style={{ width: `${Math.min(100, Math.max(2, health.resources.cpuUsage))}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-muted">
                    RAM Usage ({health.resources.ramAvailableMb} MB free)
                  </span>
                  <span className="font-mono font-medium text-ink tabular-nums">
                    {health.resources.ramUsage.toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-elevated overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      health.resources.ramUsage > 85 ? 'bg-state-critical' : 'bg-state-neutral'
                    )}
                    style={{ width: `${Math.min(100, Math.max(2, health.resources.ramUsage))}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </Panel>

        <Panel className="lg:col-span-7 flex flex-col">
          <div className="p-5 pb-3 border-b border-border">
            <SectionHeader
              title="Recent & Active Viva Sessions"
              subtitle="Jump directly into session inspection, proctoring review, or routing timeline"
              action={
                <Link to="/management/sessions" className="text-xs font-medium text-brand hover:underline">
                  View all
                </Link>
              }
            />
          </div>

          {prioritizedSessions.length === 0 ? (
            <EmptyState
              title="No viva sessions yet"
              description="Create a viva session from approved Question Bank items to monitor live examinations and routing."
              icon={<Layers className="w-5 h-5" />}
            />
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Session</th>
                    <th>Topic</th>
                    <th>Status</th>
                    <th className="hidden sm:table-cell">Updated</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {prioritizedSessions.map((s) => (
                    <tr key={s.sessionId}>
                      <td>
                        <Link
                          to={`/management/sessions/${s.sessionId}`}
                          className="font-mono text-xs font-medium text-brand hover:underline block"
                        >
                          {s.sessionId}
                        </Link>
                        <span className="text-[11px] text-muted font-mono">{s.studentId}</span>
                      </td>
                      <td className="max-w-[200px] truncate text-xs text-ink">{s.topic}</td>
                      <td>
                        <SessionStatusBadge status={s.status} />
                      </td>
                      <td className="hidden sm:table-cell text-xs font-mono text-muted">
                        {formatTimestamp(s.startedAt || s.createdAt)}
                      </td>
                      <td className="text-right">
                        <Link to={`/management/sessions/${s.sessionId}`}>
                          <Button variant="secondary" size="sm">
                            Inspect
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {/* Routing Distribution Chart + Live Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-6 p-5 space-y-4">
          <SectionHeader
            title="AI Routing Distribution"
            subtitle={`Recent ${pathDistribution.total} decisions recorded by the Go Router`}
            action={
              <Link to="/management/routing" className="text-xs font-medium text-brand hover:underline">
                Open console
              </Link>
            }
          />

          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={pathDistribution.chart} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                <XAxis dataKey="path" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: 'var(--bg-subtle)' }}
                  contentStyle={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                    borderRadius: '6px',
                    fontSize: '12px',
                    color: 'var(--text-primary)',
                  }}
                />
                <Bar dataKey="count" fill="#0F766E" radius={[4, 4, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {latestDecision && (
            <div className="rounded-md border border-border bg-elevated/60 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Lock className="w-3.5 h-3.5 text-brand shrink-0" />
                <span className="font-mono text-ink truncate">{latestDecision.requestId}</span>
                <PathBadge path={latestDecision.selectedPath} />
              </div>
              <span className="font-mono text-muted">
                {formatMs(latestDecision.routingLatencyMs ?? latestDecision.latencyMs)}
              </span>
            </div>
          )}
        </Panel>

        <Panel className="lg:col-span-6 p-5 space-y-4">
          <SectionHeader
            title="Live Event Feed"
            subtitle="Real-time STOMP WebSocket events from active sessions and routing"
            action={
              <Badge variant={health.wsStatus === 'CONNECTED' ? 'success' : 'warning'}>
                <StatusDot state={health.wsStatus === 'CONNECTED' ? 'online' : 'connecting'} pulse />
                {health.wsStatus}
              </Badge>
            }
          />

          {events.length === 0 ? (
            <EmptyState
              title="No live events yet"
              description="WebSocket events appear here automatically when students verify identity, submit answers, or trigger AI routing."
              icon={<Activity className="w-5 h-5" />}
            />
          ) : (
            <div className="divide-y divide-border-subtle max-h-[268px] overflow-y-auto pr-1">
              {events.slice(0, 10).map((ev, i) => (
                <div key={`${ev.timestamp}-${i}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono font-medium text-ink">{ev.eventType}</span>
                    {ev.sessionId && (
                      <p className="text-[11px] text-muted mt-0.5 truncate">Session: {ev.sessionId}</p>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-muted shrink-0">
                    {formatTimestamp(ev.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};
