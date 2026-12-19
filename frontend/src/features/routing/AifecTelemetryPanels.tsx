import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Cpu, Gauge, Layers, ShieldCheck, Timer } from 'lucide-react';
import { Badge, EmptyState, MetricCard, Panel, SectionHeader } from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { formatMs } from '@/utils/cn';
import type {
  AdaptiveProfilesSnapshot,
  AdmissionStatusSnapshot,
  SchedulerPriorityTier,
} from '@/types/api';

const PRIORITY_TIERS: SchedulerPriorityTier[] = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW', 'BACKGROUND'];

function maturityBadgeVariant(maturity: string): 'success' | 'brand' | 'warning' | 'neutral' {
  switch (maturity) {
    case 'MATURE':
      return 'success';
    case 'WARM':
      return 'brand';
    case 'INSUFFICIENT_SAMPLES':
      return 'warning';
    default:
      return 'neutral';
  }
}

export function AdaptiveIntelligencePanel({
  data,
  isLoading,
  isError,
}: {
  data?: AdaptiveProfilesSnapshot;
  isLoading: boolean;
  isError: boolean;
}) {
  if (isLoading) {
    return (
      <Panel className="p-6 text-sm text-muted">
        Loading closed-loop adaptive performance profiles from Go Router…
      </Panel>
    );
  }
  if (isError || !data) {
    return (
      <Panel className="p-6">
        <EmptyState
          title="Adaptive profiles unavailable"
          description="Could not reach /api/routing/adaptive/profiles. Confirm Spring Boot and Go Router are running locally."
        />
      </Panel>
    );
  }

  const chartData = data.profiles.slice(0, 10).map((p) => ({
    name: `${p.workload_type.replace(/_/g, ' ').slice(0, 16)} (${p.selected_path.slice(0, 6)})`,
    Baseline: p.base_latency_ms,
    EWMA: p.ewma_latency_ms,
    P95: p.p95_latency_ms,
  }));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Active Profiles"
          icon={<Layers className="w-4 h-4" />}
          value={data.profile_count}
          helper={`Blend n ≥ ${data.min_samples_for_blend} · mature n ≥ ${data.mature_sample_count}`}
        />
        <MetricCard
          label="Feedback Events"
          icon={<Activity className="w-4 h-4" />}
          value={data.total_feedback_events}
          helper={`Duplicates ignored: ${data.duplicate_events} · Rejected: ${data.rejected_events}`}
        />
        <MetricCard
          label="EWMA Alpha (α)"
          icon={<Gauge className="w-4 h-4" />}
          value={data.ewma_alpha.toFixed(2)}
          helper="Balances recency vs stability"
        />
        <MetricCard
          label="Privacy & Offline Guard"
          icon={<ShieldCheck className="w-4 h-4 text-state-success" />}
          tone="success"
          value={<span className="text-base font-semibold">Strictly Local</span>}
          helper="Zero PII or prompts stored"
        />
      </div>

      {data.profiles.length === 0 ? (
        <Panel className="p-6">
          <EmptyState
            title="No execution feedback collected yet"
            description="Profiles start in COLD_START using static estimates. Run viva workloads or AI requests through Spring Boot to calibrate EWMA latency and memory profiles."
          />
        </Panel>
      ) : (
        <>
          <Panel className="p-5">
            <SectionHeader
              title="Predicted vs Observed Latency (ms)"
              subtitle="Comparison of baseline estimates against EWMA-calibrated and P95 actual execution latencies"
            />
            <div className="h-64 w-full mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 24 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                    angle={-12}
                    textAnchor="end"
                    interval={0}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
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
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="Baseline" fill="#94A3B8" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="EWMA" fill="#0F766E" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="P95" fill="#334155" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel className="overflow-hidden">
            <div className="p-5 pb-3 border-b border-border">
              <SectionHeader
                title="Workload / Execution-Path Performance Profiles"
                subtitle="Bounded rolling statistics persisted atomically to local disk (zero external telemetry)"
              />
            </div>
            <div className="ui-table-wrap">
              <table className="ui-table min-w-[880px]">
                <thead>
                  <tr>
                    <th>Workload</th>
                    <th>Path</th>
                    <th>Model / Adapter</th>
                    <th>Samples</th>
                    <th>Maturity</th>
                    <th>Baseline</th>
                    <th>EWMA</th>
                    <th>P95</th>
                    <th>Success</th>
                    <th>Est. RAM</th>
                    <th className="text-right">Influenced</th>
                  </tr>
                </thead>
                <tbody>
                  {data.profiles.map((p) => (
                    <tr key={p.key}>
                      <td className="font-medium text-ink">
                        <span>{p.workload_type}</span>
                        {p.simulated_sample_count > 0 && (
                          <Badge variant="warning" className="ml-2">
                            Simulated ({p.simulated_sample_count})
                          </Badge>
                        )}
                      </td>
                      <td>
                        <PathBadge path={p.selected_path} />
                      </td>
                      <td className="font-mono text-xs text-muted">{p.model_identifier}</td>
                      <td className="font-mono text-xs tabular-nums">{p.sample_count}</td>
                      <td>
                        <Badge variant={maturityBadgeVariant(p.maturity)}>{p.maturity}</Badge>
                      </td>
                      <td className="font-mono text-xs text-muted tabular-nums">{formatMs(p.base_latency_ms)}</td>
                      <td className="font-mono text-xs font-medium text-brand tabular-nums">
                        {formatMs(p.ewma_latency_ms)}
                      </td>
                      <td className="font-mono text-xs text-ink-secondary tabular-nums">
                        {formatMs(p.p95_latency_ms)}
                      </td>
                      <td className="font-mono text-xs font-medium text-state-success tabular-nums">
                        {(p.observed_success_rate * 100).toFixed(1)}%
                      </td>
                      <td className="font-mono text-xs text-ink tabular-nums">
                        {Math.round(p.estimated_memory_mb)} MB
                      </td>
                      <td className="font-mono text-xs text-right tabular-nums">{p.influenced_decisions}×</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

export function FairSchedulerPanel({
  data,
  isLoading,
  isError,
}: {
  data?: AdmissionStatusSnapshot;
  isLoading: boolean;
  isError: boolean;
}) {
  if (isLoading) {
    return (
      <Panel className="p-6 text-sm text-muted">
        Loading fair scheduler and memory reservation state from Go Router…
      </Panel>
    );
  }
  if (isError || !data) {
    return (
      <Panel className="p-6">
        <EmptyState
          title="Fair scheduler status unavailable"
          description="Could not reach /api/routing/admission/status. Confirm Spring Boot and Go Router are running locally."
        />
      </Panel>
    );
  }

  const concPct =
    data.max_global_concurrency > 0
      ? Math.min(100, Math.round((data.active_executions / data.max_global_concurrency) * 100))
      : 0;
  const memPct =
    data.usable_managed_ram_mb > 0
      ? Math.min(100, Math.round((data.reserved_ram_mb / data.usable_managed_ram_mb) * 100))
      : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Concurrency Slots"
          icon={<Cpu className="w-4 h-4" />}
          value={`${data.active_executions} / ${data.max_global_concurrency}`}
          helper={
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-elevated overflow-hidden">
                <div className="h-full bg-brand transition-all" style={{ width: `${concPct}%` }} />
              </div>
              <span>Per-session cap: {data.max_per_session}</span>
            </div>
          }
        />

        <MetricCard
          label="Queue Depth & Fairness"
          icon={<Layers className="w-4 h-4" />}
          value={`${data.queue_depth} / ${data.max_queue_depth}`}
          helper={`Jain's Index: ${data.fairness_ratio.toFixed(3)} · Aged: ${data.priority_aging_events}`}
        />

        <MetricCard
          label="Queue Wait (Avg / P95)"
          icon={<Timer className="w-4 h-4" />}
          value={
            <span className="text-xl">
              {formatMs(data.avg_queue_wait_ms)}{' '}
              <span className="text-sm font-normal text-muted">/ {formatMs(data.p95_queue_wait_ms)}</span>
            </span>
          }
          helper={`Immediate: ${data.total_immediate_admits} · Queued: ${data.total_queued_admits}`}
        />

        <MetricCard
          label="Admission Outcomes"
          icon={<Activity className="w-4 h-4" />}
          value={
            <span className="text-lg font-mono">
              <span className="text-state-success">{data.total_admitted}</span>
              <span className="text-muted text-xs font-sans"> adm · </span>
              <span className="text-state-warning">{data.total_deferred}</span>
              <span className="text-muted text-xs font-sans"> def · </span>
              <span className="text-state-critical">{data.total_rejected}</span>
              <span className="text-muted text-xs font-sans"> rej</span>
            </span>
          }
          helper={`Expired: ${data.total_expired} · Reaped: ${data.total_reaped_leases}`}
        />
      </div>

      <Panel className="p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <SectionHeader
            title={`Managed RAM Budget (${data.managed_ram_budget_mb} MB hard cap)`}
            subtitle={`OS/App reserve: ${data.safety_reserve_ram_mb} MB · Usable pool: ${data.usable_managed_ram_mb} MB · Real host free: ${data.real_available_ram_mb} MB`}
          />
          {data.is_simulated_hardware && <Badge variant="warning">Simulated Hardware</Badge>}
        </div>
        <div className="h-2.5 w-full rounded-full bg-elevated overflow-hidden">
          <div
            className="h-full bg-brand transition-all rounded-full"
            style={{ width: `${memPct}%` }}
          />
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-xs font-mono text-muted">
          <span>
            Reserved: <strong className="text-ink">{data.reserved_ram_mb} MB</strong> ({memPct}%)
          </span>
          <span>
            Remaining Allocatable: <strong className="text-ink">{data.remaining_allocatable_mb} MB</strong>
          </span>
          <span>
            CPU: {data.cpu_usage_pct.toFixed(1)}% · Mode: {data.gpu_available ? 'GPU' : 'CPU-Only'}
          </span>
        </div>
      </Panel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel className="p-5 space-y-3">
          <SectionHeader
            title="Per-Priority Distribution"
            subtitle="Server-derived workload tiers (weighted round-robin + aging)"
          />
          <div className="divide-y divide-border-subtle border border-border rounded-md overflow-hidden">
            {PRIORITY_TIERS.map((tier) => {
              const active = data.active_by_priority?.[tier] ?? 0;
              const queued = data.queued_by_priority?.[tier] ?? 0;
              return (
                <div
                  key={tier}
                  className="flex items-center justify-between bg-surface px-3.5 py-2.5 text-xs"
                >
                  <span className="font-semibold text-ink">{tier}</span>
                  <div className="flex items-center gap-4 font-mono tabular-nums">
                    <span className="text-brand">Active: {active}</span>
                    <span className={queued > 0 ? 'text-state-warning font-medium' : 'text-muted'}>
                      Queued: {queued}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel className="overflow-hidden flex flex-col">
          <div className="p-5 pb-3 border-b border-border">
            <SectionHeader
              title="Active Opaque Sessions"
              subtitle="Per-session fairness tracked via anonymized SHA-256 references"
            />
          </div>
          {data.sessions.length === 0 ? (
            <div className="p-6 text-xs text-muted">No sessions have requested execution leases yet.</div>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Session Ref</th>
                    <th>Active</th>
                    <th>Queued</th>
                    <th>Admitted</th>
                    <th>Done</th>
                    <th className="text-right">Def / Rej</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs tabular-nums">
                  {data.sessions.map((s) => (
                    <tr key={s.session_reference}>
                      <td className="text-ink font-medium">{s.session_reference}</td>
                      <td className="text-brand">{s.active}</td>
                      <td className={s.queued > 0 ? 'text-state-warning' : 'text-muted'}>{s.queued}</td>
                      <td>{s.admitted}</td>
                      <td className="text-state-success">{s.completed}</td>
                      <td className="text-right text-muted">
                        {s.deferred} / {s.rejected}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
