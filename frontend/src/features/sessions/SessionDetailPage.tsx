import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Activity,
  CheckCircle2,
  FileBarChart2,
  GitBranch,
  MessageSquarePlus,
  Mic,
  Play,
  ShieldAlert,
  Sparkles,
  Trash2,
  Video,
} from 'lucide-react';
import {
  completeSession,
  generateFollowUp,
  getEvidenceDownloadUrl,
  getSession,
  getSessionAnswers,
  getSessionProctoringEvents,
  getSessionReport,
  getSessionRoutingTimeline,
  getStudent,
  startSession,
} from '@/lib/api/endpoints';
import { registerKnownSessionId } from '@/lib/sessionRegistry';
import { useDeleteSession } from '@/hooks/useDeleteSession';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { useToast } from '@/hooks/useToast';
import { extractErrorMessage } from '@/lib/api/client';
import { Badge, EmptyState, Panel, SkeletonBlock, UnavailableNotice } from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { SessionStatusBadge, SeverityBadge } from '@/components/ui/SessionStatusBadge';
import { ConfirmDeleteSessionModal } from './ConfirmDeleteSessionModal';
import { cn, formatDateTime, formatDurationMs, formatMs, formatTimestamp } from '@/utils/cn';
import type { VivaWebSocketEvent } from '@/types/api';

type TabKey = 'qa' | 'communication' | 'proctoring' | 'routing' | 'timeline';

export const SessionDetailPage: React.FC = () => {
  const { sessionId = '' } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { subscribeToSession } = useVivaSocket();

  const [tab, setTab] = useState<TabKey>('qa');
  const [sessionEvents, setSessionEvents] = useState<VivaWebSocketEvent[]>([]);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const deleteMut = useDeleteSession(() => {
    setDeleteConfirmOpen(false);
    navigate('/management/sessions');
  });

  useEffect(() => {
    if (!sessionId) return;
    registerKnownSessionId(sessionId);
    return subscribeToSession(sessionId, (evt) => {
      setSessionEvents((prev) => [evt, ...prev].slice(0, 80));
    });
  }, [sessionId, subscribeToSession]);

  const sessionQuery = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => getSession(sessionId),
    enabled: Boolean(sessionId),
  });

  const studentQuery = useQuery({
    queryKey: ['student', sessionQuery.data?.studentId],
    queryFn: () => getStudent(sessionQuery.data!.studentId),
    enabled: Boolean(sessionQuery.data?.studentId),
  });

  const answersQuery = useQuery({
    queryKey: ['answers', sessionId],
    queryFn: () => getSessionAnswers(sessionId),
    enabled: Boolean(sessionId),
  });

  const proctoringQuery = useQuery({
    queryKey: ['proctoring', sessionId],
    queryFn: () => getSessionProctoringEvents(sessionId),
    enabled: Boolean(sessionId),
  });

  const routingQuery = useQuery({
    queryKey: ['routing', 'session', sessionId],
    queryFn: () => getSessionRoutingTimeline(sessionId),
    enabled: Boolean(sessionId),
  });

  const reportQuery = useQuery({
    queryKey: ['report', sessionId],
    queryFn: () => getSessionReport(sessionId),
    enabled: sessionQuery.data?.status === 'COMPLETED',
    retry: false,
  });

  const startMut = useMutation({
    mutationFn: () => startSession(sessionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['session', sessionId] });
      pushToast({ title: 'Session active', description: `${sessionId} transitioned to ACTIVE`, variant: 'success' });
    },
    onError: (e) => pushToast({ title: 'Start failed', description: extractErrorMessage(e).message, variant: 'error' }),
  });

  const completeMut = useMutation({
    mutationFn: () => completeSession(sessionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['session', sessionId] });
      queryClient.invalidateQueries({ queryKey: ['report', sessionId] });
      pushToast({ title: 'Session completed', description: `Consolidated report ready for ${sessionId}`, variant: 'success' });
    },
    onError: (e) => pushToast({ title: 'Completion failed', description: extractErrorMessage(e).message, variant: 'error' }),
  });

  const followupMut = useMutation({
    mutationFn: (questionId?: string) => generateFollowUp(sessionId, { questionId }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['session', sessionId] });
      pushToast({
        title: 'Follow-up generated',
        description: `Source: ${res.source} · Path: ${res.routingPath}`,
        variant: 'info',
      });
    },
    onError: (e) => pushToast({ title: 'Follow-up failed', description: extractErrorMessage(e).message, variant: 'error' }),
  });

  if (sessionQuery.isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonBlock className="h-24 w-full" />
        <SkeletonBlock className="h-64 w-full" />
      </div>
    );
  }

  if (sessionQuery.isError || !sessionQuery.data) {
    return (
      <UnavailableNotice
        title={`Session ${sessionId} could not be loaded`}
        message={extractErrorMessage(sessionQuery.error).message}
        onRetry={() => sessionQuery.refetch()}
      />
    );
  }

  const session = sessionQuery.data;
  const answers = answersQuery.data ?? [];
  const latestComm =
    answers.find((a) => a.communicationMetrics)?.communicationMetrics ??
    reportQuery.data?.vivaResults?.communicationMetrics ??
    null;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      {/* Header card */}
      <Panel className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="font-mono text-xs text-cyan-300">{session.sessionId}</span>
            <SessionStatusBadge status={session.status} />
          </div>
          <h1 className="text-lg font-semibold text-ink mt-1">{session.topic}</h1>
          <p className="text-xs text-muted mt-0.5">
            Candidate: <span className="text-ink font-medium">{studentQuery.data?.name || session.studentId}</span> ({session.studentId}) · Created {formatDateTime(session.createdAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {session.status === 'CREATED' && (
            <button
              type="button"
              onClick={() => startMut.mutate()}
              disabled={startMut.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 text-xs font-medium"
            >
              <Play className="w-3.5 h-3.5" />
              Start Examination
            </button>
          )}
          {session.status === 'ACTIVE' && (
            <>
              <Link
                to={`/student/viva/${session.sessionId}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white px-3.5 py-2 text-xs font-medium"
              >
                <Video className="w-3.5 h-3.5" />
                Open Live Exam Room
              </Link>
              <button
                type="button"
                onClick={() => completeMut.mutate()}
                disabled={completeMut.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-elevated hover:bg-subtle px-3.5 py-2 text-xs font-medium text-ink"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                Complete Session
              </button>
            </>
          )}
          {session.status === 'COMPLETED' && (
            <button
              type="button"
              onClick={() => navigate(`/management/reports/${session.sessionId}`)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white px-3.5 py-2 text-xs font-medium"
            >
              <FileBarChart2 className="w-3.5 h-3.5" />
              View Final Report
            </button>
          )}
          <button
            type="button"
            onClick={() => setDeleteConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 px-3.5 py-2 text-xs font-medium transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Session
          </button>
        </div>
      </Panel>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-2">
        {(
          [
            { id: 'qa', label: `Questions & Answers (${session.questions?.length ?? 0})`, icon: Sparkles },
            { id: 'communication', label: 'Communication Metrics', icon: Mic },
            { id: 'proctoring', label: `Proctoring & Evidence (${proctoringQuery.data?.length ?? 0})`, icon: ShieldAlert },
            { id: 'routing', label: `Routing Decisions (${routingQuery.data?.length ?? 0})`, icon: GitBranch },
            { id: 'timeline', label: `WS Timeline (${sessionEvents.length})`, icon: Activity },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                tab === t.id
                  ? 'bg-violet-500/15 text-ink border border-violet-500/30'
                  : 'text-muted hover:text-ink hover:bg-subtle'
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {tab === 'qa' && (
        <div className="space-y-3">
          {(session.questions ?? []).map((q) => {
            const ans = answers.find((a) => a.questionId === q.questionId);
            return (
              <Panel key={q.questionId} className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-muted">Q{q.orderNumber}</span>
                    <Badge variant={q.questionType === 'FOLLOW_UP' ? 'cyan' : 'default'}>{q.questionType}</Badge>
                    <span className="font-mono text-[11px] text-muted">{q.questionId}</span>
                  </div>
                  {(session.status === 'ACTIVE' || session.status === 'CREATED') && (
                    <button
                      type="button"
                      onClick={() => followupMut.mutate(q.questionId)}
                      disabled={followupMut.isPending}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-elevated hover:bg-subtle px-2.5 py-1 text-[11px] font-medium text-ink"
                    >
                      <MessageSquarePlus className="w-3 h-3 text-cyan-300" />
                      Generate Follow-Up
                    </button>
                  )}
                </div>

                <p className="text-sm font-medium text-ink">{q.questionText}</p>
                {q.referenceAnswer && (
                  <p className="text-xs text-muted bg-elevated/60 rounded-lg px-3 py-2 border border-border">
                    <span className="font-semibold text-ink">Reference Key:</span> {q.referenceAnswer}
                  </p>
                )}

                {ans ? (
                  <div className="rounded-xl border border-border bg-elevated/45 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-ink">Submitted Transcript ({formatDurationMs(ans.durationMs)})</span>
                      <div className="flex items-center gap-2">
                        {ans.semanticScore !== undefined && (
                          <Badge variant={ans.semanticScore >= 70 ? 'emerald' : ans.semanticScore >= 45 ? 'amber' : 'rose'}>
                            Similarity: {ans.semanticScore.toFixed(1)}
                          </Badge>
                        )}
                        {ans.evaluationRoutingPath && <PathBadge path={ans.evaluationRoutingPath} />}
                      </div>
                    </div>
                    <p className="text-xs text-ink">{ans.transcript}</p>
                    {ans.feedback && <p className="text-[11px] text-muted">{ans.feedback}</p>}
                  </div>
                ) : (
                  <p className="text-xs text-muted italic">No answer submitted for this prompt yet.</p>
                )}
              </Panel>
            );
          })}
        </div>
      )}

      {tab === 'communication' && (
        <Panel className="p-5">
          {!latestComm ? (
            <EmptyState
              title="No communication fluency metrics recorded"
              description="Metrics are generated automatically by Python communication analysis when an answer is submitted."
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                { label: 'Speaking Duration', val: formatDurationMs(latestComm.speakingDurationMs) },
                { label: 'Word Count', val: latestComm.wordCount ?? '—' },
                { label: 'Words / Minute', val: latestComm.wordsPerMinute ? `${latestComm.wordsPerMinute}` : '—' },
                { label: 'Filler Words', val: latestComm.fillerWordCount ?? 0 },
                { label: 'Pause Count', val: latestComm.pauseCount ?? 0 },
              ].map((m) => (
                <div key={m.label} className="rounded-xl border border-border bg-elevated/60 p-3.5">
                  <p className="text-[11px] text-muted">{m.label}</p>
                  <p className="text-lg font-semibold text-ink mt-1 font-mono">{m.val}</p>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {tab === 'proctoring' && (
        <Panel className="p-4">
          {(proctoringQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No proctoring events logged"
              description="Upload or capture snapshots from the Live Exam Room or Proctoring Console to verify candidate presence."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(proctoringQuery.data ?? []).map((ev) => (
                <div key={ev.eventId} className="rounded-xl border border-border bg-elevated/50 p-3.5 flex gap-3">
                  {ev.evidenceId && (
                    <a
                      href={getEvidenceDownloadUrl(ev.evidenceId)}
                      target="_blank"
                      rel="noreferrer"
                      className="w-24 h-20 rounded-lg overflow-hidden border border-border bg-surface shrink-0"
                    >
                      <img
                        src={getEvidenceDownloadUrl(ev.evidenceId)}
                        alt={ev.eventType}
                        className="w-full h-full object-cover"
                      />
                    </a>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">{ev.eventType}</span>
                      <div className="flex items-center gap-1.5">
                        {ev.resolutionStatus && ev.resolutionStatus !== 'OPEN' && (
                          <Badge variant={ev.resolutionStatus === 'RESOLVED' ? 'emerald' : 'cyan'}>
                            {ev.resolutionStatus}
                          </Badge>
                        )}
                        <SeverityBadge severity={ev.severity} />
                      </div>
                    </div>
                    <p className="text-xs text-muted">{ev.description}</p>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[10px] font-mono text-muted">{formatTimestamp(ev.timestamp)}</p>
                      {ev.clipEvidenceId && <Badge variant="violet">Video Clip Saved</Badge>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {tab === 'routing' && (
        <Panel className="p-4">
          {(routingQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No AI routing records persisted for this session"
              description="Every vision, STT, evaluation, communication, and follow-up request creates a persistent audit record here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border text-[11px] uppercase text-muted">
                    <th className="py-2 px-3">Request ID</th>
                    <th className="py-2 px-3">Workload</th>
                    <th className="py-2 px-3">Path</th>
                    <th className="py-2 px-3">Go Latency</th>
                    <th className="py-2 px-3">Host Resources</th>
                    <th className="py-2 px-3">Reasoning</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(routingQuery.data ?? []).map((r) => (
                    <tr key={r.requestId} className="hover:bg-subtle/50">
                      <td className="py-2.5 px-3 font-mono">{r.requestId}</td>
                      <td className="py-2.5 px-3">{r.workloadType}</td>
                      <td className="py-2.5 px-3">
                        <PathBadge path={r.selectedPath} />
                      </td>
                      <td className="py-2.5 px-3 font-mono">{formatMs(r.latencyMs)}</td>
                      <td className="py-2.5 px-3 font-mono text-muted">
                        {r.cpuUsage !== null ? `CPU ${r.cpuUsage.toFixed(0)}% · RAM ${r.ramUsage?.toFixed(0)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-muted max-w-xs truncate" title={r.reasoning}>
                        {r.reasoning}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {tab === 'timeline' && (
        <Panel className="p-4">
          {sessionEvents.length === 0 ? (
            <EmptyState
              title="Listening on /topic/session/{sessionId}"
              description="Live STOMP events emitted for this session while you view this page appear here instantaneously."
            />
          ) : (
            <div className="divide-y divide-border">
              {sessionEvents.map((ev, idx) => (
                <div key={`${ev.timestamp}-${idx}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge variant="cyan">{ev.eventType}</Badge>
                    {ev.requestId && <span className="font-mono text-muted">{ev.requestId}</span>}
                  </div>
                  <span className="font-mono text-[11px] text-muted">{formatTimestamp(ev.timestamp)}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}
      <ConfirmDeleteSessionModal
        open={deleteConfirmOpen}
        sessionId={session.sessionId}
        topic={session.topic}
        isDeleting={deleteMut.isPending}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => deleteMut.mutate(session.sessionId)}
      />
    </motion.div>
  );
};
