import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Eye,
  FileBarChart2,
  Layers,
  Play,
  Plus,
  Search,
  Trash2,
  Video,
} from 'lucide-react';
import { getSession, startSession } from '@/lib/api/endpoints';
import { useKnownSessions } from '@/hooks/useKnownSessions';
import { useDeleteSession } from '@/hooks/useDeleteSession';
import { useToast } from '@/hooks/useToast';
import { extractErrorMessage } from '@/lib/api/client';
import { EmptyState, Panel, SkeletonBlock, UnavailableNotice } from '@/components/ui/Primitives';
import { SessionStatusBadge } from '@/components/ui/SessionStatusBadge';
import { CreateSessionModal } from './CreateSessionModal';
import { ConfirmDeleteSessionModal } from './ConfirmDeleteSessionModal';
import { cn, formatDateTime, formatDurationMs } from '@/utils/cn';
import type { VivaSessionResponse } from '@/types/api';

type StatusFilter = 'ALL' | 'CREATED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export const SessionsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { sessions, isLoading, isError, attachSession, refetch } = useKnownSessions();

  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const [search, setSearch] = useState('');
  const [lookupId, setLookupId] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<VivaSessionResponse | null>(null);

  const deleteMutation = useDeleteSession(() => {
    setDeleteTarget(null);
  });

  const startMutation = useMutation({
    mutationFn: (sessionId: string) => startSession(sessionId),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['sessions', 'known'] });
      queryClient.invalidateQueries({ queryKey: ['session', updated.sessionId] });
      pushToast({ title: 'Session started', description: `${updated.sessionId} is now ACTIVE`, variant: 'success' });
      navigate(`/management/sessions/${updated.sessionId}`);
    },
    onError: (err) => {
      pushToast({ title: 'Start failed', description: extractErrorMessage(err).message, variant: 'error' });
    },
  });

  const lookupMutation = useMutation({
    mutationFn: (id: string) => getSession(id.trim()),
    onSuccess: (session) => {
      attachSession(session.sessionId);
      setLookupId('');
      pushToast({ title: 'Session attached', description: `${session.sessionId} loaded from Spring Boot`, variant: 'info' });
    },
    onError: (err) => {
      pushToast({ title: 'Lookup failed', description: extractErrorMessage(err).message, variant: 'error' });
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions.filter((s) => {
      if (filter !== 'ALL' && s.status !== filter) return false;
      if (!q) return true;
      return (
        s.sessionId.toLowerCase().includes(q) ||
        s.studentId.toLowerCase().includes(q) ||
        s.topic.toLowerCase().includes(q)
      );
    });
  }, [sessions, filter, search]);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Viva Sessions</h1>
          <p className="text-xs text-muted mt-1">
            Create, start, inspect, and launch candidate viva examinations
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white px-3.5 py-2 text-xs font-medium transition-colors"
        >
          <Plus className="w-4 h-4" />
          New Session
        </button>
      </div>

      {/* Honest documentation about list-all endpoint */}
      <div className="rounded-xl border border-border bg-surface/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="text-muted">
          Spring Boot exposes <code className="font-mono text-cyan-300">GET /api/viva/sessions/{'{sessionId}'}</code> (global{' '}
          <code className="font-mono">GET /api/viva/sessions</code> index pending). Attach an existing session ID or create a new one:
        </span>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (lookupId.trim()) lookupMutation.mutate(lookupId);
          }}
          className="flex items-center gap-2"
        >
          <input
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="Attach SES-XXXXXXXX..."
            className="rounded-lg border border-border bg-elevated px-3 py-1.5 text-xs text-ink placeholder:text-muted focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={lookupMutation.isPending}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-elevated hover:bg-subtle px-3 py-1.5 text-xs font-medium text-ink"
          >
            Fetch
            <ArrowRight className="w-3 h-3" />
          </button>
        </form>
      </div>

      {isError && (
        <UnavailableNotice
          title="Could not sync sessions from Spring Boot"
          message="Check that Spring Boot (:8080) is reachable."
          onRetry={() => refetch()}
        />
      )}

      <Panel className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'CREATED', label: 'Scheduled / Created' },
                { id: 'ACTIVE', label: 'Active' },
                { id: 'COMPLETED', label: 'Completed' },
                { id: 'CANCELLED', label: 'Failed / Cancelled' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                  filter === tab.id
                    ? 'bg-violet-500/15 text-ink border border-violet-500/30'
                    : 'text-muted hover:text-ink hover:bg-subtle border border-transparent'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search session, student, topic..."
              className="w-full rounded-lg border border-border bg-elevated pl-8 pr-3 py-1.5 text-xs text-ink placeholder:text-muted focus:outline-none focus:border-violet-500"
            />
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-2">
            <SkeletonBlock className="h-12 w-full" />
            <SkeletonBlock className="h-12 w-full" />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No sessions match current filter"
            description="Create a new examination session or fetch an existing session ID from Spring Boot."
            icon={<Layers className="w-5 h-5" />}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted">
                  <th className="py-2.5 px-3">Session ID</th>
                  <th className="py-2.5 px-3">Candidate & Topic</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Created</th>
                  <th className="py-2.5 px-3">Duration</th>
                  <th className="py-2.5 px-3">Questions</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((s) => {
                  const durMs =
                    s.startedAt && s.endedAt
                      ? new Date(s.endedAt).getTime() - new Date(s.startedAt).getTime()
                      : s.startedAt
                      ? Date.now() - new Date(s.startedAt).getTime()
                      : null;

                  return (
                    <tr key={s.sessionId} className="hover:bg-subtle/60 transition-colors">
                      <td className="py-3 px-3 font-mono text-ink">{s.sessionId}</td>
                      <td className="py-3 px-3">
                        <p className="font-medium text-ink">{s.topic}</p>
                        <p className="text-[11px] text-muted font-mono">{s.studentId}</p>
                      </td>
                      <td className="py-3 px-3">
                        <SessionStatusBadge status={s.status} />
                      </td>
                      <td className="py-3 px-3 text-muted">{formatDateTime(s.createdAt)}</td>
                      <td className="py-3 px-3 font-mono text-muted">{formatDurationMs(durMs)}</td>
                      <td className="py-3 px-3 text-muted">{s.questions?.length ?? 0} prompts</td>
                      <td className="py-3 px-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {s.status === 'CREATED' && (
                            <button
                              type="button"
                              onClick={() => startMutation.mutate(s.sessionId)}
                              disabled={startMutation.isPending}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600/80 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-medium text-white"
                            >
                              <Play className="w-3 h-3" />
                              Start
                            </button>
                          )}
                          {s.status === 'ACTIVE' && (
                            <Link
                              to={`/student/viva/${s.sessionId}`}
                              className="inline-flex items-center gap-1 rounded-md bg-violet-600 hover:bg-violet-500 px-2.5 py-1 text-[11px] font-medium text-white"
                            >
                              <Video className="w-3 h-3" />
                              Exam Room
                            </Link>
                          )}
                          <Link
                            to={`/management/sessions/${s.sessionId}`}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-elevated hover:bg-subtle px-2.5 py-1 text-[11px] font-medium text-ink"
                          >
                            <Eye className="w-3 h-3" />
                            Details
                          </Link>
                          {s.status === 'COMPLETED' && (
                            <Link
                              to={`/management/reports/${s.sessionId}`}
                              className="inline-flex items-center gap-1 rounded-md border border-violet-500/30 bg-violet-500/10 hover:bg-violet-500/20 px-2.5 py-1 text-[11px] font-medium text-violet-200"
                            >
                              <FileBarChart2 className="w-3 h-3" />
                              Report
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(s)}
                            aria-label={`Delete ${s.sessionId}`}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1 text-[11px] font-medium text-rose-200 transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <CreateSessionModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={(id) => navigate(`/management/sessions/${id}`)}
      />

      <ConfirmDeleteSessionModal
        open={Boolean(deleteTarget)}
        sessionId={deleteTarget?.sessionId ?? null}
        topic={deleteTarget?.topic}
        isDeleting={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.sessionId);
        }}
      />
    </motion.div>
  );
};
