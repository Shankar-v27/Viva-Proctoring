import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { AlertTriangle, ImagePlus, Maximize2, ShieldCheck, Upload, Video, X } from 'lucide-react';
import {
  analyzeProctoringImage,
  getSessionProctoringEvents,
  recordProctoringEvent,
} from '@/lib/api/endpoints';
import { useKnownSessions } from '@/hooks/useKnownSessions';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { useToast } from '@/hooks/useToast';
import { apiClient, extractErrorMessage } from '@/lib/api/client';
import { AuthenticatedEvidenceImage } from '@/components/ui/AuthenticatedEvidenceMedia';
import { Badge, EmptyState, Panel, SectionHeader } from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { SeverityBadge } from '@/components/ui/SessionStatusBadge';
import { formatDateTime } from '@/utils/cn';
import type { EventSeverity, ProctoringEventResponse, ProctoringEventType, VisionAnalysisPayload } from '@/types/api';

export const ProctoringPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { sessions } = useKnownSessions();
  const { events: wsEvents } = useVivaSocket();

  const defaultSid =
    sessions.find((s) => s.status === 'ACTIVE')?.sessionId ??
    sessions[0]?.sessionId ??
    '';
  const [sessionId, setSessionId] = useState<string>(defaultSid);
  const activeSid = sessionId || defaultSid;
  const [eventFilter, setEventFilter] = useState<'ALL' | ProctoringEventType>('ALL');

  const [eventType, setEventType] = useState<ProctoringEventType>('FACE_ABSENT');
  const [severity, setSeverity] = useState<EventSeverity>('INFO');
  const [description, setDescription] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [refFile, setRefFile] = useState<File | null>(null);
  const [latestAnalysis, setLatestAnalysis] = useState<ProctoringEventResponse | null>(null);
  const [modalMedia, setModalMedia] = useState<{
    evidenceId: string;
    url: string;
    desc: string;
    kind: 'image' | 'video';
  } | null>(null);

  useEffect(() => {
    return () => {
      if (modalMedia?.url && modalMedia.kind === 'video') {
        URL.revokeObjectURL(modalMedia.url);
      }
    };
  }, [modalMedia]);

  const eventsQuery = useQuery({
    queryKey: ['proctoring', activeSid],
    queryFn: () => getSessionProctoringEvents(activeSid),
    enabled: Boolean(activeSid),
    refetchInterval: activeSid ? 3000 : false,
  });

  useEffect(() => {
    const latest = wsEvents[0];
    if (latest && latest.eventType === 'PROCTORING_EVENT' && (!latest.sessionId || latest.sessionId === activeSid)) {
      queryClient.invalidateQueries({ queryKey: ['proctoring', activeSid] });
    }
  }, [wsEvents, activeSid, queryClient]);

  const openClipPreview = async (clipEvidenceId: string, desc: string) => {
    try {
      const { data } = await apiClient.get<Blob>(`/api/proctoring/evidence/${encodeURIComponent(clipEvidenceId)}`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(data);
      setModalMedia({ evidenceId: clipEvidenceId, url, desc, kind: 'video' });
    } catch {
      pushToast({ title: 'Could not load video clip', variant: 'error' });
    }
  };

  const isBrowserIntegrityEvent = eventType === 'TAB_SWITCH' || eventType === 'FULLSCREEN_EXIT';

  const analyzeMut = useMutation({
    mutationFn: async () => {
      if (!activeSid) throw new Error('Select a session first');
      if (!imageFile && isBrowserIntegrityEvent) {
        return recordProctoringEvent({
          sessionId: activeSid,
          eventType,
          severity: severity === 'INFO' ? 'WARNING' : severity,
          description:
            description.trim() ||
            (eventType === 'FULLSCREEN_EXIT'
              ? 'Fullscreen mode exited during active Viva'
              : 'Browser tab switch detected during active Viva'),
        });
      }
      if (!imageFile) throw new Error('Choose a candidate image file (.jpg, .png, .webp, .bmp)');
      return analyzeProctoringImage({
        sessionId: activeSid,
        eventType,
        severity,
        description: description.trim() || `Manual vision inspection (${eventType})`,
        image: imageFile,
        filename: imageFile.name,
        referenceImage: refFile ?? undefined,
      });
    },
    onSuccess: (res) => {
      setLatestAnalysis(res);
      queryClient.invalidateQueries({ queryKey: ['proctoring', activeSid] });
      pushToast({
        title: isBrowserIntegrityEvent && !imageFile ? 'Proctoring event recorded' : 'Vision analysis complete',
        description: `${res.eventType}${res.routingPath ? ` routed via ${res.routingPath}` : ''}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      pushToast({ title: 'Vision analysis failed', description: extractErrorMessage(err).message, variant: 'error' });
    },
  });

  const latestVision = latestAnalysis?.visionAnalysis as VisionAnalysisPayload | undefined;
  const allEvents = eventsQuery.data ?? [];
  const filteredEvents = useMemo(() => {
    if (eventFilter === 'ALL') return allEvents;
    if (eventFilter === 'IDENTITY_VERIFIED') {
      return allEvents.filter((ev) => ev.eventType === 'IDENTITY_VERIFIED' || ev.eventType === 'IDENTITY_FAILED');
    }
    return allEvents.filter((ev) => ev.eventType === eventFilter);
  }, [allEvents, eventFilter]);

  const countByType = (t: ProctoringEventType) => allEvents.filter((ev) => ev.eventType === t).length;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Vision Proctoring & Evidence</h1>
          <p className="text-xs text-muted mt-1">
            Execute local face detection, multiple-face checks, YOLOX object detection, and local reference identity comparison
          </p>
        </div>

        <select
          value={activeSid}
          onChange={(e) => setSessionId(e.target.value)}
          className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-ink min-w-[240px]"
        >
          <option value="">Select session...</option>
          {sessions.map((s) => (
            <option key={s.sessionId} value={s.sessionId}>
              {s.sessionId} — {s.topic} ({s.status})
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Upload & Analyze Panel */}
        <Panel className="lg:col-span-5 p-4 space-y-4">
          <SectionHeader
            title="Run Vision AI Inspection"
            subtitle="Uploads multipart image to POST /api/proctoring/analyze"
          />

          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-muted mb-1">Workload Mapping</label>
                <select
                  value={eventType}
                  onChange={(e) => {
                    const nextType = e.target.value as ProctoringEventType;
                    setEventType(nextType);
                    if (nextType === 'TAB_SWITCH' || nextType === 'FULLSCREEN_EXIT') {
                      setSeverity('WARNING');
                    }
                  }}
                  className="w-full rounded-lg border border-border bg-elevated px-2.5 py-2 text-ink"
                >
                  <option value="FACE_ABSENT">FACE_DETECTION</option>
                  <option value="FACE_OCCLUDED">FACE_OCCLUSION_DETECTION</option>
                  <option value="LOOKING_AWAY">LOOKING_AWAY / HEAD_POSE</option>
                  <option value="MULTIPLE_FACE">MULTIPLE_FACE_DETECTION</option>
                  <option value="UNAUTHORIZED_OBJECT">OBJECT_DETECTION</option>
                  <option value="IDENTITY_VERIFIED">IDENTITY_VERIFICATION</option>
                  <option value="TAB_SWITCH">TAB_SWITCH</option>
                  <option value="FULLSCREEN_EXIT">FULLSCREEN_EXIT</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-muted mb-1">Severity</label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as EventSeverity)}
                  className="w-full rounded-lg border border-border bg-elevated px-2.5 py-2 text-ink"
                >
                  <option value="INFO">INFO</option>
                  <option value="WARNING">WARNING</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-muted mb-1">
                Snapshot Image {isBrowserIntegrityEvent ? '(optional for Tab / Fullscreen log)' : '(max 10 MB)'}
              </label>
              <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-elevated/60 hover:bg-subtle p-4 cursor-pointer text-muted hover:text-ink transition-colors">
                <ImagePlus className="w-4 h-4" />
                <span>{imageFile ? `${imageFile.name} (${(imageFile.size / 1024).toFixed(1)} KB)` : 'Select JPEG / PNG / WEBP image'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/bmp"
                  className="hidden"
                  onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            {eventType === 'IDENTITY_VERIFIED' && (
              <div>
                <label className="block text-[11px] text-muted mb-1">Enrolled Reference Face Image (optional)</label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/bmp"
                  onChange={(e) => setRefFile(e.target.files?.[0] ?? null)}
                  className="w-full text-xs text-muted file:mr-3 file:rounded-md file:border file:border-border file:bg-elevated file:px-2.5 file:py-1 file:text-xs file:text-ink"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] text-muted mb-1">Notes</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional proctoring context..."
                className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-ink"
              />
            </div>

            <button
              type="button"
              disabled={!activeSid || (!imageFile && !isBrowserIntegrityEvent) || analyzeMut.isPending}
              onClick={() => analyzeMut.mutate()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-45 py-2.5 text-xs font-medium text-white transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              {analyzeMut.isPending
                ? 'Saving Proctoring Event...'
                : isBrowserIntegrityEvent && !imageFile
                  ? `Record ${eventType === 'FULLSCREEN_EXIT' ? 'Fullscreen Exit' : 'Tab Switch'} Event`
                  : 'Upload & Analyze Snapshot'}
            </button>
          </div>

          {latestAnalysis && (
            <div className="rounded-xl border border-brand-border bg-brand-soft/60 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">Vision Result</span>
                <PathBadge path={latestAnalysis.routingPath} />
              </div>
              {latestVision && (
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-muted">Faces detected:</span>{' '}
                    <strong className="text-ink">{latestVision.facesDetected ?? latestVision.faceCount ?? '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted">Verified:</span>{' '}
                    <strong className="text-ink">{String(latestVision.verified ?? '—')}</strong>
                  </div>
                  <div>
                    <span className="text-muted">Confidence:</span>{' '}
                    <strong className="text-ink">{latestVision.confidence?.toFixed(2) ?? '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted">Model:</span>{' '}
                    <strong className="text-ink font-mono">{latestVision.model ?? '—'}</strong>
                  </div>
                  {(latestVision.detectedObjects ?? []).length > 0 && (
                    <div className="col-span-2">
                      <span className="text-muted">Detected objects:</span>{' '}
                      <strong className="text-state-warning">{latestVision.detectedObjects?.join(', ')}</strong>
                    </div>
                  )}
                  {latestVision.reason && (
                    <div className="col-span-2 text-state-warning">Reason: {latestVision.reason}</div>
                  )}
                </div>
              )}
            </div>
          )}
        </Panel>

        {/* Persisted Evidence Gallery */}
        <Panel className="lg:col-span-7 p-4 space-y-4">
          <SectionHeader
            title="Persisted Proctoring Evidence"
            subtitle={activeSid ? `Session ${activeSid}` : 'Select a session to inspect evidence'}
            action={<Badge>{filteredEvents.length} / {allEvents.length} records</Badge>}
          />

          {allEvents.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'ALL', label: `All (${allEvents.length})` },
                  { id: 'FACE_ABSENT', label: `Face Absent (${countByType('FACE_ABSENT')})` },
                  { id: 'FACE_OCCLUDED', label: `Face Hidden (${countByType('FACE_OCCLUDED')})` },
                  { id: 'LOOKING_AWAY', label: `Looking Away (${countByType('LOOKING_AWAY')})` },
                  { id: 'MULTIPLE_FACE', label: `Multi-Face (${countByType('MULTIPLE_FACE')})` },
                  { id: 'UNAUTHORIZED_OBJECT', label: `Object (${countByType('UNAUTHORIZED_OBJECT')})` },
                  { id: 'TAB_SWITCH', label: `Tab Switch (${countByType('TAB_SWITCH')})` },
                  { id: 'FULLSCREEN_EXIT', label: `Fullscreen Exit (${countByType('FULLSCREEN_EXIT')})` },
                  { id: 'IDENTITY_VERIFIED', label: `Identity (${countByType('IDENTITY_VERIFIED') + countByType('IDENTITY_FAILED')})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setEventFilter(tab.id)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    eventFilter === tab.id
                      ? 'border-brand-border bg-brand-soft text-brand'
                      : 'border-border bg-elevated/60 text-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {!activeSid || filteredEvents.length === 0 ? (
            <EmptyState
              title="No proctoring evidence found"
              description={
                allEvents.length > 0
                  ? 'No events match the selected proctoring category filter.'
                  : 'Upload an inspection snapshot on the left or capture frames from the Live Exam Room.'
              }
              icon={<ShieldCheck className="w-5 h-5" />}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[600px] overflow-y-auto pr-1">
              {filteredEvents.map((ev) => (
                <div key={ev.eventId} className="rounded-xl border border-border bg-elevated/55 overflow-hidden flex flex-col">
                  {ev.evidenceId ? (
                    <div className="h-40 bg-black/60 overflow-hidden border-b border-border">
                      <AuthenticatedEvidenceImage
                        evidenceId={ev.evidenceId}
                        alt={ev.eventType}
                        className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
                        onClick={(url, mime) =>
                          setModalMedia({
                            evidenceId: ev.evidenceId!,
                            url,
                            desc: ev.description,
                            kind: mime.startsWith('video/') ? 'video' : 'image',
                          })
                        }
                      />
                    </div>
                  ) : (
                    <div className="h-24 bg-state-warning-bg border-b border-border flex flex-col items-center justify-center gap-1 text-[11px] text-state-warning/80 px-3 text-center">
                      {ev.eventType === 'FULLSCREEN_EXIT' ? (
                        <Maximize2 className="w-5 h-5 text-state-warning" />
                      ) : (
                        <AlertTriangle className="w-5 h-5 text-state-warning" />
                      )}
                      <span>
                        {ev.eventType === 'FULLSCREEN_EXIT'
                          ? 'Fullscreen Exit Logged'
                          : ev.eventType === 'TAB_SWITCH'
                            ? 'Tab / Focus Switch Logged'
                            : 'Browser Integrity Event Logged'}
                      </span>
                    </div>
                  )}
                  <div className="p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{ev.eventType}</span>
                      <div className="flex items-center gap-1.5">
                        {ev.clipEvidenceId && (
                          <button
                            type="button"
                            onClick={() => openClipPreview(ev.clipEvidenceId!, `${ev.description} (Video Clip)`)}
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
                    <div className="flex items-center justify-between text-[10px] font-mono text-muted pt-1">
                      <span>{ev.evidenceId || 'NO_IMAGE'}</span>
                      <span>{formatDateTime(ev.timestamp)}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {modalMedia && (
        <div
          className="fixed inset-0 z-50 bg-ink/40 flex items-center justify-center p-4"
          onClick={() => setModalMedia(null)}
        >
          <div
            className="max-w-2xl w-full rounded-2xl border border-border bg-surface p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink font-mono">{modalMedia.evidenceId}</p>
                <p className="text-xs text-muted truncate">{modalMedia.desc}</p>
              </div>
              <button type="button" onClick={() => setModalMedia(null)} className="p-1 text-muted hover:text-ink">
                <X className="w-4 h-4" />
              </button>
            </div>
            {modalMedia.kind === 'video' ? (
              <video
                src={modalMedia.url}
                controls
                autoPlay
                className="w-full max-h-[70vh] rounded-xl border border-border bg-black"
              />
            ) : (
              <img
                src={modalMedia.url}
                alt={modalMedia.evidenceId}
                className="w-full max-h-[70vh] object-contain rounded-xl border border-border bg-black"
              />
            )}
          </div>
        </div>
      )}
    </motion.div>
  );
};
