import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Cpu, Database, GitBranch, Server, Wifi } from 'lucide-react';
import { API_BASE_URL, PYTHON_INFO_URL, WS_BASE_URL } from '@/lib/api/client';
import { useInfraHealth } from '@/hooks/useInfraHealth';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { Badge, Panel, SectionHeader, StatusDot } from '@/components/ui/Primitives';

export const SettingsPage: React.FC = () => {
  const health = useInfraHealth();
  const { reconnect } = useVivaSocket();

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">Infrastructure Settings & Diagnostics</h1>
        <p className="text-xs text-muted mt-1">
          Live service endpoints, Python model inventory, and documented backend capabilities
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel className="p-5 space-y-4">
          <SectionHeader title="Configured Environment Targets" subtitle="Resolved from Vite environment variables" />
          <div className="space-y-2.5 text-xs">
            {[
              { label: 'Spring Boot Control Plane', val: API_BASE_URL || 'Proxied /api -> http://localhost:8080', icon: Server },
              { label: 'STOMP WebSocket Endpoint', val: `${WS_BASE_URL}/ws`, icon: Wifi },
              { label: 'Python AI Diagnostics', val: PYTHON_INFO_URL === '/ai-proxy' ? 'Proxied /ai-proxy -> http://localhost:8001' : PYTHON_INFO_URL, icon: Cpu },
              { label: 'Go Router (via Spring Proxy)', val: 'http://localhost:8082', icon: GitBranch },
              { label: 'PostgreSQL 18.3 (Server-Side Only)', val: 'jdbc:postgresql://localhost:5432/viva_proctoring (frontend never connects directly)', icon: Database },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.label} className="rounded-xl border border-border bg-elevated/55 p-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 text-cyan-300 shrink-0" />
                    <span className="font-medium text-ink">{item.label}</span>
                  </div>
                  <span className="font-mono text-[11px] text-muted truncate">{item.val}</span>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            onClick={reconnect}
            className="rounded-lg border border-border bg-elevated hover:bg-subtle px-3.5 py-2 text-xs font-medium text-ink"
          >
            Reconnect WebSocket Client
          </button>
        </Panel>

        <Panel className="p-5 space-y-4">
          <SectionHeader title="Python AI Runtime (/info)" subtitle="Live local model & device status" />
          {!health.pythonInfo ? (
            <p className="text-xs text-muted">
              Python AI service (:8001) is unreachable. Start FastAPI with{' '}
              <code className="font-mono text-ink">uvicorn app.main:app --port 8001 --http h11</code> to inspect runtime model config.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="flex items-center gap-2">
                <Badge variant="emerald">
                  <StatusDot state="online" pulse />
                  {health.pythonInfo.service}
                </Badge>
                {health.pythonInfo.device && <Badge variant="cyan">Device: {health.pythonInfo.device}</Badge>}
              </div>
              <pre className="rounded-xl border border-border bg-elevated/70 p-3 text-[11px] font-mono text-muted overflow-x-auto max-h-64">
                {JSON.stringify(health.pythonInfo, null, 2)}
              </pre>
            </div>
          )}
        </Panel>
      </div>

      <Panel className="p-5 space-y-3">
        <SectionHeader
          title="Backend Integration Contract & Features Awaiting Backend Support"
          subtitle="Honest endpoint inventory matching Spring Boot control plane"
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-1.5">
            <p className="font-semibold text-emerald-200 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Integrated Endpoints
            </p>
            <p className="text-muted">
              <code className="font-mono">/api/students</code>, <code className="font-mono">/api/viva/sessions/*</code>,{' '}
              <code className="font-mono">/answers/audio</code>, <code className="font-mono">/followup</code>,{' '}
              <code className="font-mono">/api/proctoring/analyze</code>, <code className="font-mono">/api/ai/requests</code>,{' '}
              <code className="font-mono">/api/resources/*</code>, <code className="font-mono">/api/routing/*</code>,{' '}
              <code className="font-mono">/api/benchmark/*</code>, <code className="font-mono">/api/reports/*</code>, STOMP{' '}
              <code className="font-mono">/ws</code>.
            </p>
          </div>

          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 space-y-1.5">
            <p className="font-semibold text-amber-200">Features Awaiting Dedicated Backend Endpoints</p>
            <ul className="text-muted list-disc pl-4 space-y-1">
              <li>
                <code className="font-mono">GET /api/viva/sessions</code> (global paginated session listing across database — frontend tracks created/WS-observed sessions and lets users fetch any session ID).
              </li>
              <li>
                <code className="font-mono">GET /actuator/health</code> or <code className="font-mono">GET /api/health</code> reporting PostgreSQL pool state explicitly.
              </li>
              <li>Date-range filter parameters on Go routing metrics and system analytics endpoints.</li>
            </ul>
          </div>
        </div>
      </Panel>
    </motion.div>
  );
};
