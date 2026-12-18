import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { BarChart3 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getLiveRoutingHistory, getLiveRoutingMetrics } from '@/lib/api/endpoints';
import { useKnownSessions } from '@/hooks/useKnownSessions';
import { Badge, EmptyState, Panel, SectionHeader, UnavailableNotice } from '@/components/ui/Primitives';
import { formatMs, formatTimestamp } from '@/utils/cn';
import type { ExecutionPath } from '@/types/api';

const COLORS: Record<ExecutionPath, string> = {
  HIGHER_CAPABILITY_LOCAL: '#8b5cf6',
  LIGHTWEIGHT_LOCAL: '#06b6d4',
  LOCAL_MODEL: '#a855f7',
  CLOUD_API: '#0ea5e9',
  SIMULATED_CLOUD: '#3b82f6',
  CACHE: '#10b981',
  OFFLINE_FALLBACK: '#f59e0b',
};

export const AnalyticsPage: React.FC = () => {
  const { sessions } = useKnownSessions();

  const metricsQuery = useQuery({
    queryKey: ['routing', 'live', 'metrics'],
    queryFn: getLiveRoutingMetrics,
    refetchInterval: 8000,
    retry: false,
  });

  const historyQuery = useQuery({
    queryKey: ['routing', 'live', 'history', 100],
    queryFn: () => getLiveRoutingHistory(100),
    refetchInterval: 8000,
    retry: false,
  });

  const history = historyQuery.data?.history ?? [];
  const metrics = metricsQuery.data;

  const latencySeries = useMemo(
    () =>
      history
        .slice()
        .reverse()
        .map((h, i) => ({
          idx: `#${i + 1}`,
          time: formatTimestamp(h.timestamp),
          latencyMs: h.latencyMs,
          cpu: h.resourceState?.cpuUsage ?? null,
          ram: h.resourceState?.ramUsage ?? null,
          path: h.selectedPath,
        })),
    [history]
  );

  const pathPie = useMemo(() => {
    const counts: Record<string, number> = {};
    history.forEach((h) => {
      counts[h.selectedPath] = (counts[h.selectedPath] || 0) + 1;
    });
    return Object.entries(counts).map(([name, value]) => ({
      name,
      value,
      color: COLORS[name as ExecutionPath] || '#64748b',
    }));
  }, [history]);

  const cacheHitRatio = useMemo(() => {
    if (!metrics || !metrics.totalRequests) return 0;
    return (metrics.cacheHits / metrics.totalRequests) * 100;
  }, [metrics]);

  const completionRate = useMemo(() => {
    if (sessions.length === 0) return null;
    const completed = sessions.filter((s) => s.status === 'COMPLETED').length;
    return (completed / sessions.length) * 100;
  }, [sessions]);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">System Analytics</h1>
        <p className="text-xs text-muted mt-1">
          Observed routing latency, path share, cache efficiency, peak host pressure, and session completion rates
        </p>
      </div>

      {metricsQuery.isError && (
        <UnavailableNotice
          title="Go Router metrics endpoint unreachable"
          message="Ensure Spring Boot (:8080) and Go Router (:8082) are running."
          onRetry={() => metricsQuery.refetch()}
        />
      )}

      {metrics && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Total Requests', val: metrics.totalRequests },
            { label: 'Local Executions', val: metrics.localRequests },
            { label: 'Cache Hit Ratio', val: `${cacheHitRatio.toFixed(1)}%` },
            { label: 'Avg Route Latency', val: formatMs(metrics.averageLatency) },
            { label: 'Peak CPU / RAM', val: `${metrics.peakCPU.toFixed(0)}% / ${metrics.peakRAM.toFixed(0)}%` },
            { label: 'Completion Rate', val: completionRate !== null ? `${completionRate.toFixed(0)}%` : '—' },
          ].map((card) => (
            <Panel key={card.label} className="p-3.5">
              <p className="text-[11px] text-muted">{card.label}</p>
              <p className="text-lg font-semibold text-ink font-mono mt-1">{card.val}</p>
            </Panel>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-7 p-4 space-y-4">
          <SectionHeader
            title="Routing Latency Timeline"
            subtitle="Observed latencyMs per routed AI request (last 100 Go decisions)"
          />
          {latencySeries.length === 0 ? (
            <EmptyState
              title="No recorded decisions yet"
              description="Charts render strictly from actual Go Router history without fabricated baseline curves."
              icon={<BarChart3 className="w-5 h-5" />}
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={latencySeries} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="rgba(148,163,184,0.1)" vertical={false} />
                  <XAxis dataKey="idx" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0d111a',
                      borderColor: 'rgba(148,163,184,0.2)',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Line type="monotone" dataKey="latencyMs" name="Go Latency (ms)" stroke="#06b6d4" strokeWidth={2} dot={{ r: 2.5 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel className="lg:col-span-5 p-4 space-y-4">
          <SectionHeader
            title="Execution Path Share"
            subtitle="Distribution across the 5 Go Router paths"
          />
          {pathPie.length === 0 ? (
            <EmptyState
              title="No path distribution data"
              description="Execute requests or Viva sessions to inspect actual path split."
            />
          ) : (
            <div className="space-y-3">
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pathPie} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={3}>
                      {pathPie.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0d111a',
                        borderColor: 'rgba(148,163,184,0.2)',
                        borderRadius: '10px',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap gap-2">
                {pathPie.map((p) => (
                  <Badge key={p.name}>
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
                    {p.name}: {p.value}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </Panel>
      </div>

      {/* Resource utilization across routed decisions */}
      {latencySeries.length > 0 && (
        <Panel className="p-4 space-y-4">
          <SectionHeader
            title="CPU & RAM Utilization Across Requests"
            subtitle="Snapshot telemetry recorded at each routing decision"
          />
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={latencySeries.slice(-25)} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="rgba(148,163,184,0.1)" vertical={false} />
                <XAxis dataKey="idx" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0d111a',
                    borderColor: 'rgba(148,163,184,0.2)',
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="cpu" name="CPU %" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                <Bar dataKey="ram" name="RAM %" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      )}
    </motion.div>
  );
};
