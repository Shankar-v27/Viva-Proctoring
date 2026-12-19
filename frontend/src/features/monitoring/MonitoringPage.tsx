import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  Image as ImageIcon,
  Mic,
  Radio,
  ShieldCheck,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { apiClient, extractErrorMessage } from '@/lib/api/client';
import { getSessionProctoringEvents, resolveProctoringIncident } from '@/lib/api/endpoints';
import { useKnownSessions } from '@/hooks/useKnownSessions';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { useToast } from '@/hooks/useToast';
import { Badge, EmptyState, Panel, SectionHeader, StatusDot } from '@/components/ui/Primitives';
import { SessionStatusBadge, SeverityBadge } from '@/components/ui/SessionStatusBadge';
import { formatTimestamp } from '@/utils/cn';
import type { IncidentResolutionStatus, LiveSessionTelemetryPayload, WebSocketEventType } from '@/types/api';

const EVENT_FILTERS: Array<'ALL' | WebSocketEventType> = [
  'ALL',
  'PROCTORING_EVENT',
  'ROUTING_DECISION',
  'TRANSCRIPT_UPDATE',
  'ANSWER_EVALUATION',
  'CACHE_HIT',
  'FALLBACK_ACTIVATED',
  'VIVA_COMPLETED',
];

export const MonitoringPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { sessions } = useKnownSessions();
  const { status: wsStatus, events, clearEvents, reconnect } = useVivaSocket();

  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [eventFilter, setEventFilter] = useState<'ALL' | WebSocketEventType>('ALL');
  const [previewEvidence, setPreviewEvidence] = useState<{
    evidenceId: string;
    url: string;
    desc: string;
    kind: 'image' | 'video';
  } | null>(null);

  useEffect(() => {
    return () => {
      if (previewEvidence?.url) URL.revokeObjectURL(previewEvidence.url);
    };
  }, [previewEvidence]);

  const openEvidenceModal = async (evidenceId: string, desc: string, kind: 'image' | 'video' = 'image') => {
    try {
      const { data } = await apiClient.get<Blob>(`/api/proctoring/evidence/${encodeURIComponent(evidenceId)}`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(data);
      const resolvedKind = data.type.startsWith('video/') ? 'video' : kind;
      setPreviewEvidence({ evidenceId, url, desc, kind: resolvedKind });
    } catch {
      setPreviewEvidence(null);
    }
  };

  const activeOrFirstId = selectedSessionId || sessions.find((s) => s.status === 'ACTIVE')?.sessionId || sessions[0]?.sessionId || '';

  const proctoringQuery = useQuery({
    queryKey: ['proctoring', activeOrFirstId],
    queryFn: () => getSessionProctoringEvents(activeOrFirstId),
    enabled: Boolean(activeOrFirstId),
  });

  // Derive latest real camera, microphone, and question progress per session from WS telemetry frames
  const liveTelemetryBySession = useMemo(() => {
    const map: Record<string, LiveSessionTelemetryPayload> = {};
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i];
      if (ev.eventType === 'PROCTORING_EVENT' && ev.sessionId && ev.payload && typeof ev.payload === 'object') {
        const p = ev.payload as Partial<LiveSessionTelemetryPayload>;
        if (p.telemetry === true) {
          map[ev.sessionId] = p as LiveSessionTelemetryPayload;
        }
      }
    }
    return map;
  }, [events]);

  // Refresh proctoring incident list whenever a new persisted proctoring event arrives via STOMP
  useEffect(() => {
    const latest = events[0];
    if (
      latest &&
      latest.eventType === 'PROCTORING_EVENT' &&
      latest.sessionId === activeOrFirstId &&
      latest.requestId
    ) {
      queryClient.invalidateQueries({ queryKey: ['proctoring', activeOrFirstId] });
    }
  }, [events, activeOrFirstId, queryClient]);

  const resolveMut = useMutation({
    mutationFn: ({ eventId, status }: { eventId: string; status: IncidentResolutionStatus }) =>
      resolveProctoringIncident(eventId, { status }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['proctoring', activeOrFirstId] });
      pushToast({
        title: `Incident ${updated.resolutionStatus?.toLowerCase() ?? 'updated'}`,
        description: updated.eventId || updated.eventType,
        variant: 'info',
      });
    },
    onError: (err) => {
      pushToast({ title: 'Could not update incident', description: extractErrorMessage(err).message, variant: 'error' });
    },
  });

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (eventFilter !== 'ALL' && ev.eventType !== eventFilter) return false;
      if (selectedSessionId && ev.sessionId !== selectedSessionId) return false;
      return true;
    });
  }, [events, eventFilter, selectedSessionId]);

  const flaggedEvents = useMemo(() => {
    return (proctoringQuery.data ?? []).filter(
      (ev) =>
        ev.severity === 'WARNING' ||
        ev.severity === 'CRITICAL' ||
        ev.eventType === 'MULTIPLE_FACE' ||
        ev.eventType === 'FACE_OCCLUDED' ||
        ev.eventType === 'LOOKING_AWAY' ||
        ev.eventType === 'UNAUTHORIZED_OBJECT' ||
        ev.eventType === 'IDENTITY_FAILED' ||
        ev.eventType === 'TAB_SWITCH' ||
        ev.eventType === 'FULLSCREEN_EXIT'
    );
  }, [proctoringQuery.data]);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Live Monitoring Console</h1>
          <p className="text-xs text-muted mt-1">
            Zero-polling WebSocket telemetry stream across active examinations and proctoring pipelines
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant={wsStatus === 'CONNECTED' ? 'emerald' : 'rose'}>
            <StatusDot state={wsStatus === 'CONNECTED' ? 'online' : 'offline'} pulse={wsStatus === 'CONNECTED'} />
            STOMP {wsStatus}
          </Badge>
          {wsStatus !== 'CONNECTED' && (
            <button
              type="button"
              onClick={reconnect}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated"
            >
              Reconnect
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Session selector & health */}
        <Panel className="lg:col-span-5 p-4 space-y-4">
          <SectionHeader
            title="Tracked Examination Sessions"
            subtitle="Select a session to filter events & view verified alerts"
          />

          {sessions.length === 0 ? (
            <EmptyState
              title="No sessions currently tracked"
              description="Create or attach a session on the Viva Sessions page to monitor it live."
              icon={<Radio className="w-5 h-5" />}
            />
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {sessions.map((s) => {
                const isSelected = s.sessionId === activeOrFirstId;
                return (
                  <div
                    key={s.sessionId}
                    onClick={() => setSelectedSessionId((curr) => (curr === s.sessionId ? '' : s.sessionId))}
                    className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                      isSelected
                        ? 'border-brand-border bg-brand-soft'
                        : 'border-border bg-elevated/50 hover:bg-subtle'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-ink">{s.sessionId}</span>
                      <SessionStatusBadge status={s.status} />
                    </div>
                    <p className="text-xs font-medium text-ink mt-1">{s.topic}</p>
                    {liveTelemetryBySession[s.sessionId] && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <Badge variant={liveTelemetryBySession[s.sessionId].cameraStatus === 'granted' ? 'emerald' : 'amber'}>
                          <Camera className="w-2.5 h-2.5" />
                          Cam: {liveTelemetryBySession[s.sessionId].cameraStatus || 'unknown'}
                        </Badge>
                        <Badge variant={liveTelemetryBySession[s.sessionId].micStatus === 'granted' ? 'emerald' : 'default'}>
                          <Mic className="w-2.5 h-2.5" />
                          Mic: {liveTelemetryBySession[s.sessionId].recording ? 'REC' : liveTelemetryBySession[s.sessionId].micStatus || 'idle'}
                        </Badge>
                        {typeof liveTelemetryBySession[s.sessionId].currentQuestionIndex === 'number' && (
                          <Badge variant="cyan">
                            Q{liveTelemetryBySession[s.sessionId].currentQuestionIndex! + 1}/
                            {liveTelemetryBySession[s.sessionId].totalQuestions ?? (s.questions?.length || 1)}
                          </Badge>
                        )}
                      </div>
                    )}
                    <div className="flex items-center justify-between mt-2 text-[11px] text-muted">
                      <span>Candidate: {s.studentId}</span>
                      <div className="flex items-center gap-2">
                        {s.status === 'ACTIVE' && (
                          <Link
                            to={`/management/sessions/${s.sessionId}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-brand hover:underline"
                          >
                            <Video className="w-3 h-3" />
                            Exam
                          </Link>
                        )}
                        <Link
                          to={`/management/sessions/${s.sessionId}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-brand hover:underline"
                        >
                          <Eye className="w-3 h-3" />
                          Inspect
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Suspicious activity panel driven solely by backend proctoring records */}
          {activeOrFirstId && (
            <div className="border-t border-border pt-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-ink flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-brand" />
                  Backend-Reported Alerts ({activeOrFirstId})
                </span>
                <Badge variant={flaggedEvents.length > 0 ? 'amber' : 'emerald'}>
                  {flaggedEvents.length} flagged
                </Badge>
              </div>
              {flaggedEvents.length === 0 ? (
                <p className="text-[11px] text-muted">No warning or violation events reported by Spring Boot for this session.</p>
              ) : (
                <div className="space-y-1.5">
                  {flaggedEvents.slice(0, 6).map((ev, idx) => (
                    <div key={ev.eventId ?? `flag-${idx}`} className="rounded-lg border border-state-warning-border bg-state-warning-bg px-2.5 py-2 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-state-warning flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          {ev.eventType}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Badge
                            variant={
                              ev.resolutionStatus === 'RESOLVED'
                                ? 'emerald'
                                : ev.resolutionStatus === 'ACKNOWLEDGED'
                                ? 'cyan'
                                : ev.resolutionStatus === 'DISMISSED'
                                ? 'default'
                                : 'amber'
                            }
                          >
                            {ev.resolutionStatus || 'OPEN'}
                          </Badge>
                          {ev.evidenceId && (
                            <button
                              type="button"
                              onClick={() => openEvidenceModal(ev.evidenceId!, ev.description, 'image')}
                              className="inline-flex items-center gap-1 rounded border border-brand-border bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand hover:bg-brand-hover/20"
                            >
                              <ImageIcon className="w-2.5 h-2.5" />
                              Snapshot
                            </button>
                          )}
                          {ev.clipEvidenceId && (
                            <button
                              type="button"
                              onClick={() => openEvidenceModal(ev.clipEvidenceId!, `${ev.description} (Video Clip)`, 'video')}
                              className="inline-flex items-center gap-1 rounded border border-brand-border bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand hover:bg-brand-hover/20"
                            >
                              <Video className="w-2.5 h-2.5" />
                              Clip
                            </button>
                          )}
                          <SeverityBadge severity={ev.severity} />
                        </div>
                      </div>
                      <p className="text-[11px] text-muted">{ev.description}</p>
                      {ev.eventId && (!ev.resolutionStatus || ev.resolutionStatus === 'OPEN' || ev.resolutionStatus === 'ACKNOWLEDGED') && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {ev.resolutionStatus !== 'ACKNOWLEDGED' && (
                            <button
                              type="button"
                              disabled={resolveMut.isPending}
                              onClick={() => resolveMut.mutate({ eventId: ev.eventId!, status: 'ACKNOWLEDGED' })}
                              className="rounded border border-brand-border bg-brand-soft hover:bg-brand-hover/20 px-2 py-0.5 text-[10px] text-brand"
                            >
                              Acknowledge
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={resolveMut.isPending}
                            onClick={() => resolveMut.mutate({ eventId: ev.eventId!, status: 'RESOLVED' })}
                            className="inline-flex items-center gap-1 rounded border border-state-success-border bg-state-success-bg hover:bg-emerald-500/20 px-2 py-0.5 text-[10px] text-state-success"
                          >
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            Resolve
                          </button>
                          <button
                            type="button"
                            disabled={resolveMut.isPending}
                            onClick={() => resolveMut.mutate({ eventId: ev.eventId!, status: 'DISMISSED' })}
                            className="rounded border border-border bg-elevated hover:bg-subtle px-2 py-0.5 text-[10px] text-muted"
                          >
                            Dismiss
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Panel>

        {/* Live WebSocket Event Stream */}
        <Panel className="lg:col-span-7 p-4 space-y-4">
          <SectionHeader
            title="Real-Time Event Timeline (/topic/events)"
            subtitle={`${filteredEvents.length} live STOMP messages buffered`}
            action={
              <button
                type="button"
                onClick={clearEvents}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-elevated px-2.5 py-1 text-xs text-muted hover:text-ink"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
            }
          />

          <div className="flex flex-wrap gap-1.5">
            {EVENT_FILTERS.map((ef) => (
              <button
                key={ef}
                type="button"
                onClick={() => setEventFilter(ef)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  eventFilter === ef
                    ? 'bg-brand-soft text-brand border border-brand-border'
                    : 'bg-elevated text-muted hover:text-ink border border-border'
                }`}
              >
                {ef}
              </button>
            ))}
          </div>

          {filteredEvents.length === 0 ? (
            <EmptyState
              title="No matching WebSocket events yet"
              description="Keep this console open while running an exam or routing test. Real STOMP frames stream in automatically."
              icon={<Activity className="w-5 h-5" />}
            />
          ) : (
            <div className="max-h-[520px] overflow-y-auto space-y-2 pr-1">
              {filteredEvents.map((ev, i) => (
                <div
                  key={`${ev.timestamp}-${i}`}
                  className="rounded-xl border border-border bg-elevated/55 p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="violet">{ev.eventType}</Badge>
                      {ev.sessionId && <span className="font-mono text-[11px] text-brand">{ev.sessionId}</span>}
                      {ev.requestId && <span className="font-mono text-[11px] text-muted">{ev.requestId}</span>}
                    </div>
                    <span className="font-mono text-[11px] text-muted">{formatTimestamp(ev.timestamp)}</span>
                  </div>
                  {ev.payload !== null && ev.payload !== undefined && (
                    <pre className="text-[11px] font-mono text-muted bg-surface/80 rounded-lg p-2 overflow-x-auto max-h-28">
                      {typeof ev.payload === 'string' ? ev.payload : JSON.stringify(ev.payload, null, 2)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* Authenticated Evidence Snapshot Modal */}
      {previewEvidence && (
        <div className="fixed inset-0 z-50 bg-ink/40 flex items-center justify-center p-4">
          <Panel className="max-w-lg w-full p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink font-mono">{previewEvidence.evidenceId}</span>
              <button
                type="button"
                onClick={() => setPreviewEvidence(null)}
                className="rounded-md p-1 text-muted hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewEvidence.kind === 'video' ? (
              <video
                src={previewEvidence.url}
                controls
                autoPlay
                className="w-full rounded-lg border border-border object-contain max-h-96 bg-black"
              />
            ) : (
              <img
                src={previewEvidence.url}
                alt={previewEvidence.desc}
                className="w-full rounded-lg border border-border object-contain max-h-96 bg-black"
              />
            )}
            <p className="text-xs text-muted">{previewEvidence.desc}</p>
          </Panel>
        </div>
      )}
    </motion.div>
  );
};
