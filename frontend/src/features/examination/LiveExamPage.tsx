import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MessageSquarePlus,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  UploadCloud,
  UserCheck,
  VideoOff,
  Wifi,
} from 'lucide-react';
import {
  analyzeProctoringImage,
  attachIncidentVideoClip,
  completeSession,
  generateFollowUp,
  getSession,
  getSessionAnswers,
  getSessionProctoringEvents,
  sendLiveProctoringTelemetry,
  startSession,
  submitAudioAnswer,
  submitTextAnswer,
  transcribeSessionAudioPreview,
} from '@/lib/api/endpoints';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { useToast } from '@/hooks/useToast';
import { extractErrorMessage } from '@/lib/api/client';
import { Badge, Panel, StatusDot, UnavailableNotice } from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { SeverityBadge } from '@/components/ui/SessionStatusBadge';
import { cn, formatDurationMs, formatTimestamp } from '@/utils/cn';
import type {
  ProctoringEventResponse,
  ProctoringEventType,
  VisionAnalysisPayload,
  VivaAnswerResponse,
  VivaWebSocketEvent,
} from '@/types/api';

type PermissionState = 'idle' | 'granted' | 'denied' | 'unsupported';

interface DetectionBox {
  label: string;
  confidence: number;
  bbox: [number, number, number, number];
}

interface LiveVisionTelemetry {
  faceCount: number;
  multipleFaces: boolean;
  facePresent: boolean;
  detectedObjects: string[];
  detections: DetectionBox[];
  frameWidth: number;
  frameHeight: number;
  processingTimeMs?: number;
  endToEndMs?: number;
  model?: string;
  status?: string;
  routingPath?: string;
  checkedAt: string;
}

export const LiveExamPage: React.FC = () => {
  const { sessionId = '' } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { status: wsStatus, subscribeToSession } = useVivaSocket();

  const [questionIdx, setQuestionIdx] = useState(0);
  const [answerMode, setAnswerMode] = useState<'audio' | 'text'>('audio');
  const [textAnswer, setTextAnswer] = useState('');
  const [language, setLanguage] = useState('en');
  const [lastResult, setLastResult] = useState<VivaAnswerResponse | null>(null);
  const [liveEvents, setLiveEvents] = useState<VivaWebSocketEvent[]>([]);
  const [elapsedMs, setElapsedMs] = useState(0);

  // Camera & live vision state (real getUserMedia)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camPerm, setCamPerm] = useState<PermissionState>('idle');
  const [camError, setCamError] = useState<string | null>(null);
  const [refImageBlob, setRefImageBlob] = useState<Blob | null>(null);
  const [proctorType, setProctorType] = useState<ProctoringEventType>('FACE_ABSENT');
  const [autoProctor, setAutoProctor] = useState(true);
  const [visionTelemetry, setVisionTelemetry] = useState<LiveVisionTelemetry | null>(null);
  const [activeAlertBanner, setActiveAlertBanner] = useState<string | null>(null);
  const [identityVerified, setIdentityVerified] = useState(false);
  const [identityStatus, setIdentityStatus] = useState<{
    checked: boolean;
    verified: boolean;
    confidence?: number;
    method?: string;
    reason?: string;
    message?: string;
  } | null>(null);

  // Temporal confirmation & cooldown refs for continuous monitoring
  const monitorBusyRef = useRef(false);
  const clipCaptureBusyRef = useRef(false);
  const tickCountRef = useRef(0);
  const absenceStartRef = useRef<number | null>(null);
  const multiFaceStreakRef = useRef(0);
  const lastIncidentAtRef = useRef<Record<string, number>>({});

  // Microphone recording state (real MediaRecorder + Web Audio level meter + live STT preview)
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micMeterTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recStartMsRef = useRef<number>(0);
  const pendingStopPromiseRef = useRef<Promise<{ blob: Blob; durationMs: number }> | null>(null);
  const [micPerm, setMicPerm] = useState<PermissionState>('idle');
  const [micError, setMicError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedDurationMs, setRecordedDurationMs] = useState<number>(0);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [transcribingPreview, setTranscribingPreview] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState<{
    questionId?: string;
    transcript: string;
    confidence?: number;
    durationMs?: number;
    model?: string | null;
    routingPath?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!recordedBlob) {
      setRecordedAudioUrl(null);
      return;
    }
    const url = URL.createObjectURL(recordedBlob);
    setRecordedAudioUrl(url);
    const activeQuestionResult =
    (lastResult && lastResult.questionId === currentQ?.questionId ? lastResult : null) ??
    [...(answersQuery.data ?? [])]
      .reverse()
      .find((a) => a.questionId === currentQ?.questionId) ??
    null;

  return () => URL.revokeObjectURL(url);
  }, [recordedBlob]);

  const sessionQuery = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => getSession(sessionId),
    enabled: Boolean(sessionId),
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

  // Check if identity was already verified earlier in persisted events
  useEffect(() => {
    if (!identityVerified && proctoringQuery.data?.some((e) => e.eventType === 'IDENTITY_VERIFIED')) {
      setIdentityVerified(true);
    }
  }, [proctoringQuery.data, identityVerified]);

  // Subscribe to session WS events (including live TRANSCRIPT_UPDATE)
  useEffect(() => {
    if (!sessionId) return;
    return subscribeToSession(sessionId, (evt) => {
      setLiveEvents((prev) => [evt, ...prev].slice(0, 40));
      if (evt.eventType === 'TRANSCRIPT_UPDATE' && evt.payload && typeof evt.payload === 'object') {
        const p = evt.payload as { questionId?: string; transcript?: string };
        if (typeof p.transcript === 'string' && p.transcript.trim()) {
          setLiveTranscript((prev) => ({
            ...prev,
            questionId: p.questionId ?? prev?.questionId,
            transcript: p.transcript!,
          }));
        }
      }
    });
  }, [sessionId, subscribeToSession]);

  // Session active timer
  useEffect(() => {
    const startIso = sessionQuery.data?.startedAt;
    if (!startIso || sessionQuery.data?.status !== 'ACTIVE') return;
    const base = new Date(startIso).getTime();
    const id = window.setInterval(() => setElapsedMs(Math.max(0, Date.now() - base)), 1000);
    const activeQuestionResult =
    (lastResult && lastResult.questionId === currentQ?.questionId ? lastResult : null) ??
    [...(answersQuery.data ?? [])]
      .reverse()
      .find((a) => a.questionId === currentQ?.questionId) ??
    null;

  return () => window.clearInterval(id);
  }, [sessionQuery.data?.startedAt, sessionQuery.data?.status]);

  // Recording duration timer
  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    const activeQuestionResult =
    (lastResult && lastResult.questionId === currentQ?.questionId ? lastResult : null) ??
    [...(answersQuery.data ?? [])]
      .reverse()
      .find((a) => a.questionId === currentQ?.questionId) ??
    null;

  return () => window.clearInterval(id);
  }, [recording]);

  // Prevent accidental unload while session is ACTIVE
  useEffect(() => {
    if (sessionQuery.data?.status !== 'ACTIVE') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    const activeQuestionResult =
    (lastResult && lastResult.questionId === currentQ?.questionId ? lastResult : null) ??
    [...(answersQuery.data ?? [])]
      .reverse()
      .find((a) => a.questionId === currentQ?.questionId) ??
    null;

  return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [sessionQuery.data?.status]);

  // Cleanup hardware streams & audio meter on unmount
  useEffect(() => {
    const activeQuestionResult =
    (lastResult && lastResult.questionId === currentQ?.questionId ? lastResult : null) ??
    [...(answersQuery.data ?? [])]
      .reverse()
      .find((a) => a.questionId === currentQ?.questionId) ??
    null;

  return () => {
      if (micMeterTimerRef.current != null) window.clearInterval(micMeterTimerRef.current);
      void audioCtxRef.current?.close().catch(() => undefined);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const enableCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamPerm('unsupported');
      setCamError('Browser MediaDevices API unavailable.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      });
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = stream;

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          setCamPerm('denied');
          setCamError('Camera stream disconnected during session.');
          setActiveAlertBanner('Camera disconnected! Restore camera feed immediately.');
        };
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCamPerm('granted');
      setCamError(null);
    } catch (err) {
      setCamPerm('denied');
      setCamError(err instanceof Error ? err.message : 'Camera permission denied');
    }
  }, []);

  const testMicrophone = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicPerm('unsupported');
      setMicError('Browser MediaDevices API unavailable.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicPerm('granted');
      setMicError(null);
      pushToast({ title: 'Microphone check passed', description: 'Audio capture device ready for Faster-Whisper STT.', variant: 'success' });
    } catch (err) {
      setMicPerm('denied');
      setMicError(err instanceof Error ? err.message : 'Microphone permission denied');
    }
  }, [pushToast]);

  const captureFrameWithDims = useCallback((): Promise<{ blob: Blob; width: number; height: number }> => {
    return new Promise((resolve, reject) => {
      const video = videoRef.current;
      const track = streamRef.current?.getVideoTracks()[0];
      if (!video || !streamRef.current || !track || track.readyState !== 'live' || video.readyState < 2) {
        reject(new Error('Camera stream is not active yet'));
        return;
      }
      const rawW = video.videoWidth || 640;
      const rawH = video.videoHeight || 480;
      const maxDim = 960;
      const scale = Math.max(rawW, rawH) > maxDim ? maxDim / Math.max(rawW, rawH) : 1;
      const w = Math.max(160, Math.round(rawW * scale));
      const h = Math.max(120, Math.round(rawH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(video, 0, 0, w, h);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve({ blob, width: w, height: h });
          else reject(new Error('Failed to encode JPEG frame'));
        },
        'image/jpeg',
        0.88
      );
    });
  }, []);

  const captureFrameBlob = useCallback(async (): Promise<Blob> => {
    const { blob } = await captureFrameWithDims();
    return blob;
  }, [captureFrameWithDims]);

  const updateTelemetryFromResponse = useCallback(
    (res: ProctoringEventResponse, width: number, height: number, endToEndMs: number) => {
      const va = (res.visionAnalysis ?? {}) as VisionAnalysisPayload & {
        detections?: DetectionBox[];
        model?: string;
      };
      const rawDetections = Array.isArray(va.detections)
        ? va.detections.filter(
            (d): d is DetectionBox =>
              Boolean(d) && typeof d.label === 'string' && Array.isArray(d.bbox) && d.bbox.length === 4
          )
        : [];
      setVisionTelemetry({
        faceCount: va.facesDetected ?? va.faceCount ?? 0,
        multipleFaces: Boolean(va.multipleFaces),
        facePresent: Boolean(va.facePresent),
        detectedObjects: Array.isArray(va.detectedObjects) ? va.detectedObjects : [],
        detections: rawDetections,
        frameWidth: width,
        frameHeight: height,
        processingTimeMs: va.processingTimeMs,
        endToEndMs: Math.round(endToEndMs),
        model: va.model,
        status: va.status ?? res.eventType,
        routingPath: res.routingPath,
        checkedAt: new Date().toLocaleTimeString(),
      });
    },
    []
  );

  const proctorMut = useMutation({
    mutationFn: async (typeOverride?: ProctoringEventType) => {
      const evtType = typeOverride ?? proctorType;
      const t0 = performance.now();
      const { blob, width, height } = await captureFrameWithDims();
      const res = await analyzeProctoringImage({
        sessionId,
        eventType: evtType,
        image: blob,
        filename: `frame-${Date.now()}.jpg`,
        referenceImage: evtType === 'IDENTITY_VERIFIED' ? refImageBlob ?? undefined : undefined,
        severity: evtType === 'MULTIPLE_FACE' || evtType === 'UNAUTHORIZED_OBJECT' ? 'WARNING' : 'INFO',
        description: `Manual camera check (${evtType})`,
        persistNormal: true,
        recordIncident: true,
      });
      return { res, width, height, endToEndMs: performance.now() - t0 };
    },
    onSuccess: ({ res, width, height, endToEndMs }) => {
      updateTelemetryFromResponse(res, width, height, endToEndMs);
      queryClient.invalidateQueries({ queryKey: ['proctoring', sessionId] });
      if (res.eventType === 'IDENTITY_VERIFIED') {
        setIdentityVerified(true);
      }
      pushToast({
        title: `Vision check: ${res.eventType}`,
        description: `${res.description} · ${res.routingPath || 'local'}`,
        variant: res.severity === 'CRITICAL' ? 'error' : res.severity === 'WARNING' ? 'error' : 'info',
      });
    },
    onError: (err) => {
      pushToast({ title: 'Proctoring check failed', description: extractErrorMessage(err).message, variant: 'error' });
    },
  });

  const identityMut = useMutation({
    mutationFn: async () => {
      const t0 = performance.now();
      const { blob, width, height } = await captureFrameWithDims();
      const res = await analyzeProctoringImage({
        sessionId,
        eventType: 'IDENTITY_VERIFIED',
        image: blob,
        filename: `identity-${Date.now()}.jpg`,
        referenceImage: refImageBlob ?? undefined,
        severity: 'INFO',
        description: 'Pre-exam local identity verification',
        persistNormal: true,
        recordIncident: true,
      });
      return { res, width, height, endToEndMs: performance.now() - t0 };
    },
    onSuccess: ({ res, width, height, endToEndMs }) => {
      updateTelemetryFromResponse(res, width, height, endToEndMs);
      queryClient.invalidateQueries({ queryKey: ['proctoring', sessionId] });
      const va = (res.visionAnalysis ?? {}) as VisionAnalysisPayload & { method?: string; reason?: string };
      const ok = Boolean(va.verified) || res.eventType === 'IDENTITY_VERIFIED';
      setIdentityVerified(ok);
      setIdentityStatus({
        checked: true,
        verified: ok,
        confidence: va.confidence,
        method: va.method,
        reason: va.reason,
        message: res.description,
      });
      pushToast({
        title: ok ? 'Identity verified locally' : 'Identity verification failed',
        description: res.description,
        variant: ok ? 'success' : 'error',
      });
    },
    onError: (err) => {
      const msg = extractErrorMessage(err).message;
      setIdentityStatus({ checked: true, verified: false, message: msg });
      pushToast({ title: 'Identity check error', description: msg, variant: 'error' });
    },
  });

  // Continuous local webcam proctoring (1.5s cycle, temporal confirmation, cooldown, ref-stable)
  const runContinuousTickRef = useRef<(() => Promise<void>) | undefined>(undefined);
  runContinuousTickRef.current = async () => {
    if (monitorBusyRef.current) return;
    monitorBusyRef.current = true;
    try {
      const tick = ++tickCountRef.current;
      const checkType: ProctoringEventType = tick % 2 === 0 ? 'UNAUTHORIZED_OBJECT' : 'FACE_ABSENT';
      const t0 = performance.now();
      const { blob, width, height } = await captureFrameWithDims();
      const res = await analyzeProctoringImage({
        sessionId,
        eventType: checkType,
        image: blob,
        filename: `monitor-${Date.now()}.jpg`,
        persistNormal: false,
        recordIncident: false,
      });
      const e2eMs = performance.now() - t0;
      updateTelemetryFromResponse(res, width, height, e2eMs);

      const now = Date.now();
      const va = (res.visionAnalysis ?? {}) as VisionAnalysisPayload;
      const faceCount = va.facesDetected ?? va.faceCount ?? 0;
      const detectedObjs = va.detectedObjects ?? [];
      const unauthorizedObjs = detectedObjs.filter((o) => o && o.toLowerCase() !== 'person');

      const captureAndAttachClip = async (eventId: string) => {
        if (clipCaptureBusyRef.current || typeof MediaRecorder === 'undefined') return;
        const vTrack = streamRef.current?.getVideoTracks()[0];
        if (!vTrack || vTrack.readyState !== 'live') return;
        clipCaptureBusyRef.current = true;
        try {
          const clipStream = new MediaStream([vTrack]);
          const candidates = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
          const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
          const rec = mimeType ? new MediaRecorder(clipStream, { mimeType }) : new MediaRecorder(clipStream);
          const chunks: Blob[] = [];
          rec.ondataavailable = (ev) => {
            if (ev.data.size > 0) chunks.push(ev.data);
          };
          const clipBlob = await new Promise<Blob | null>((resolve) => {
            const stopTimer = window.setTimeout(() => {
              if (rec.state !== 'inactive') rec.stop();
            }, 2500);
            rec.onstop = () => {
              window.clearTimeout(stopTimer);
              const outType = rec.mimeType || mimeType || 'video/webm';
              resolve(chunks.length > 0 ? new Blob(chunks, { type: outType }) : null);
            };
            rec.onerror = () => {
              window.clearTimeout(stopTimer);
              resolve(null);
            };
            rec.start(500);
          });
          if (clipBlob && clipBlob.size > 0) {
            const ext = clipBlob.type.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
            await attachIncidentVideoClip(eventId, clipBlob, `incident-${eventId}.${ext}`);
            queryClient.invalidateQueries({ queryKey: ['proctoring', sessionId] });
          }
        } catch {
          // Non-fatal: instant JPEG evidence is already persisted
        } finally {
          clipCaptureBusyRef.current = false;
        }
      };

      const persistConfirmedIncident = async (
        incidentType: ProctoringEventType,
        severity: 'WARNING' | 'CRITICAL',
        desc: string,
        cooldownMs = 10000
      ) => {
        const lastAt = lastIncidentAtRef.current[incidentType] ?? 0;
        if (now - lastAt < cooldownMs) return;
        lastIncidentAtRef.current[incidentType] = now;
        setActiveAlertBanner(desc);
        const created = await analyzeProctoringImage({
          sessionId,
          eventType: incidentType,
          image: blob,
          filename: `incident-${incidentType.toLowerCase()}-${now}.jpg`,
          severity,
          description: desc,
          persistNormal: false,
          recordIncident: true,
        });
        queryClient.invalidateQueries({ queryKey: ['proctoring', sessionId] });
        if (created.eventId) {
          void captureAndAttachClip(created.eventId);
        }
      };

      if (checkType === 'UNAUTHORIZED_OBJECT' && unauthorizedObjs.length > 0) {
        await persistConfirmedIncident(
          'UNAUTHORIZED_OBJECT',
          'CRITICAL',
          `Unauthorized object detected (${unauthorizedObjs.join(', ')}) [${Math.round(e2eMs)}ms]`
        );
      }

      if (checkType === 'FACE_ABSENT') {
        if (faceCount === 0) {
          multiFaceStreakRef.current = 0;
          if (absenceStartRef.current == null) {
            absenceStartRef.current = now;
          } else {
            const absentMs = now - absenceStartRef.current;
            if (absentMs >= 3000) {
              await persistConfirmedIncident(
                'FACE_ABSENT',
                'WARNING',
                `Student absent from frame for ${(absentMs / 1000).toFixed(1)}s`,
                12000
              );
            }
          }
        } else {
          if (absenceStartRef.current != null) {
            const recoveryMs = now - absenceStartRef.current;
            absenceStartRef.current = null;
            if (recoveryMs >= 3000) {
              setActiveAlertBanner(null);
            }
          }
          if (faceCount > 1) {
            multiFaceStreakRef.current += 1;
            if (multiFaceStreakRef.current >= 2) {
              await persistConfirmedIncident(
                'MULTIPLE_FACE',
                faceCount > 2 ? 'CRITICAL' : 'WARNING',
                `Confirmed multiple faces visible (${faceCount} faces) [${Math.round(e2eMs)}ms]`
              );
            }
          } else {
            multiFaceStreakRef.current = 0;
            if (unauthorizedObjs.length === 0) {
              setActiveAlertBanner(null);
            }
          }
        }
      }
    } catch {
      // Avoid spamming toasts on transient frame capture waits
    } finally {
      monitorBusyRef.current = false;
    }
  };

  useEffect(() => {
    if (!autoProctor || camPerm !== 'granted' || sessionQuery.data?.status !== 'ACTIVE') return;
    const id = window.setInterval(() => {
      void runContinuousTickRef.current?.();
    }, 1500);
    const activeQuestionResult =
    (lastResult && lastResult.questionId === currentQ?.questionId ? lastResult : null) ??
    [...(answersQuery.data ?? [])]
      .reverse()
      .find((a) => a.questionId === currentQ?.questionId) ??
    null;

  return () => window.clearInterval(id);
  }, [autoProctor, camPerm, sessionQuery.data?.status]);

  // Broadcast live camera/mic status and question progress to Management Monitoring Console
  useEffect(() => {
    const sess = sessionQuery.data;
    if (!sessionId || !sess || sess.status !== 'ACTIVE') return;
    const qs = sess.questions ?? [];
    void sendLiveProctoringTelemetry(sessionId, {
      cameraStatus: camPerm,
      micStatus: micPerm,
      recording,
      identityVerified,
      currentQuestionIndex: questionIdx,
      totalQuestions: qs.length,
      currentQuestionId: qs[questionIdx]?.questionId ?? null,
    }).catch(() => undefined);
  }, [sessionId, sessionQuery.data, camPerm, micPerm, recording, identityVerified, questionIdx]);

  const runTranscriptPreview = useCallback(
    async (questionId: string | undefined, blob: Blob, durationMs: number) => {
      if (!sessionId || !blob || blob.size === 0) return;
      setTranscribingPreview(true);
      try {
        const mimeLower = (blob.type || '').toLowerCase();
        const ext = mimeLower.includes('ogg') ? 'ogg' : mimeLower.includes('mp4') ? 'm4a' : 'webm';
        const res = await transcribeSessionAudioPreview(sessionId, {
          questionId,
          audio: blob,
          filename: `preview-${questionId || 'audio'}.${ext}`,
          language,
          durationMs,
        });
        setLiveTranscript({
          questionId,
          transcript: res.transcript?.trim() || '[No clear speech detected — speak closer to the mic or re-record]',
          confidence: res.confidence,
          durationMs: res.durationMs,
          model: res.model,
          routingPath: res.routingPath,
        });
      } catch (err) {
        pushToast({
          title: 'Speech preview failed',
          description: extractErrorMessage(err).message,
          variant: 'error',
        });
      } finally {
        setTranscribingPreview(false);
      }
    },
    [sessionId, language, pushToast]
  );

  const stopMicMeter = useCallback(() => {
    if (micMeterTimerRef.current != null) {
      window.clearInterval(micMeterTimerRef.current);
      micMeterTimerRef.current = null;
    }
    setMicLevel(0);
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  }, []);

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicPerm('unsupported');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = stream;
      setMicPerm('granted');
      setMicError(null);

      // Start lightweight Web Audio RMS level meter so speaker can confirm mic input
      stopMicMeter();
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          audioCtxRef.current = ctx;
          const samples = new Uint8Array(analyser.fftSize);
          micMeterTimerRef.current = window.setInterval(() => {
            analyser.getByteTimeDomainData(samples);
            let sum = 0;
            for (let i = 0; i < samples.length; i++) {
              const norm = (samples[i] - 128) / 128;
              sum += norm * norm;
            }
            const rms = Math.sqrt(sum / samples.length);
            setMicLevel(Math.min(100, Math.round(rms * 350)));
          }, 120);
        }
      } catch {
        // Non-fatal if AudioContext unavailable
      }

      const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      const targetQuestionId = sessionQuery.data?.questions?.[questionIdx]?.questionId;

      pendingStopPromiseRef.current = new Promise((resolve) => {
        recorder.onstop = () => {
          stopMicMeter();
          const elapsed = Math.max(500, Date.now() - recStartMsRef.current);
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || mimeType || 'audio/webm' });
          setRecordedBlob(blob);
          setRecordedDurationMs(elapsed);
          stream.getTracks().forEach((t) => t.stop());
          resolve({ blob, durationMs: elapsed });
          void runTranscriptPreview(targetQuestionId, blob, elapsed);
        };
      });

      recorderRef.current = recorder;
      setRecordedBlob(null);
      setRecordedDurationMs(0);
      setLiveTranscript(null);
      setRecSeconds(0);
      recStartMsRef.current = Date.now();
      recorder.start(250);
      setRecording(true);
    } catch (err) {
      stopMicMeter();
      setMicPerm('denied');
      setMicError(err instanceof Error ? err.message : 'Microphone permission denied');
      pushToast({ title: 'Microphone permission denied', description: 'Allow microphone access or switch to text answer mode.', variant: 'error' });
    }
  };

  const stopRecording = async () => {
    setRecording(false);
    stopMicMeter();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
      if (pendingStopPromiseRef.current) {
        await pendingStopPromiseRef.current.catch(() => undefined);
      }
    }
  };

  const submitAnswerMut = useMutation({
    mutationFn: async () => {
      const currentQ = sessionQuery.data?.questions?.[questionIdx];
      if (!currentQ) throw new Error('No active question selected');

      if (answerMode === 'audio') {
        let blob = recordedBlob;
        let durationMs = recordedDurationMs;
        if (!blob && pendingStopPromiseRef.current) {
          const settled = await pendingStopPromiseRef.current;
          blob = settled.blob;
          durationMs = settled.durationMs;
        }
        if (!blob || blob.size === 0) {
          throw new Error('Record an audio answer before submitting');
        }
        const mimeLower = (blob.type || '').toLowerCase();
        const ext = mimeLower.includes('ogg') ? 'ogg' : mimeLower.includes('mp4') ? 'm4a' : 'webm';
        return submitAudioAnswer(sessionId, {
          questionId: currentQ.questionId,
          audio: blob,
          filename: `answer-${currentQ.questionId}.${ext}`,
          language,
          durationMs: durationMs || Math.max(1000, recSeconds * 1000),
        });
      }

      if (!textAnswer.trim()) {
        throw new Error('Enter a written answer before submitting');
      }
      return submitTextAnswer(sessionId, {
        questionId: currentQ.questionId,
        transcript: textAnswer.trim(),
        durationMs: Math.max(1000, textAnswer.trim().split(/\s+/).length * 450),
        language,
      });
    },
    onSuccess: (res) => {
      setLastResult(res);
      setLiveTranscript({
        questionId: res.questionId,
        transcript: res.transcript,
        durationMs: res.durationMs ?? undefined,
        routingPath: res.evaluationRoutingPath,
      });
      setRecordedBlob(null);
      setRecordedDurationMs(0);
      setTextAnswer('');
      queryClient.invalidateQueries({ queryKey: ['answers', sessionId] });
      pushToast({
        title: 'Answer evaluated & persisted',
        description: `Semantic score: ${res.semanticScore?.toFixed(1) ?? 'N/A'} (${res.evaluationRoutingPath || 'Routed'})`,
        variant: 'success',
      });
    },
    onError: (err) => {
      pushToast({ title: 'Answer submission failed', description: extractErrorMessage(err).message, variant: 'error' });
    },
  });

  const followupMut = useMutation({
    mutationFn: () => {
      const currentQ = sessionQuery.data?.questions?.[questionIdx];
      return generateFollowUp(sessionId, { questionId: currentQ?.questionId });
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['session', sessionId] });
      pushToast({
        title: 'Follow-up prompt added',
        description: `${res.source} via ${res.routingPath}`,
        variant: 'info',
      });
    },
    onError: (err) => pushToast({ title: 'Follow-up error', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const startSessionMut = useMutation({
    mutationFn: () => startSession(sessionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['session', sessionId] });
      pushToast({ title: 'Viva started', description: 'Continuous local proctoring & STT evaluation active.', variant: 'success' });
    },
    onError: (err) => pushToast({ title: 'Could not start session', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const completeMut = useMutation({
    mutationFn: () => completeSession(sessionId),
    onSuccess: () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      queryClient.invalidateQueries({ queryKey: ['session', sessionId] });
      pushToast({ title: 'Examination completed', description: 'Generating final report view', variant: 'success' });
      navigate(`/student/results?sessionId=${encodeURIComponent(sessionId)}`);
    },
    onError: (err) => pushToast({ title: 'Could not complete session', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  if (sessionQuery.isLoading) {
    return <Panel className="p-8 text-xs text-muted">Loading viva examination room...</Panel>;
  }

  if (sessionQuery.isError || !sessionQuery.data) {
    const activeQuestionResult =
    (lastResult && lastResult.questionId === currentQ?.questionId ? lastResult : null) ??
    [...(answersQuery.data ?? [])]
      .reverse()
      .find((a) => a.questionId === currentQ?.questionId) ??
    null;

  return (
      <UnavailableNotice
        title={`Unable to open exam session ${sessionId}`}
        message={extractErrorMessage(sessionQuery.error).message}
        onRetry={() => sessionQuery.refetch()}
      />
    );
  }

  const session = sessionQuery.data;
  const questions = session.questions ?? [];
  const currentQ = questions[questionIdx];
  const progressPct = questions.length > 0 ? ((questionIdx + 1) / questions.length) * 100 : 0;
  const isActive = session.status === 'ACTIVE';
  const proctoringRequired = session.proctoringRequired !== false;
  const maxFollowUps = session.maxFollowups ?? 2;
  const followUpCount = questions.filter((q) => q.questionType === 'FOLLOW_UP').length;
  const followUpLimitReached = followUpCount >= maxFollowUps;
  const timeLimitMs = session.timeLimitMinutes ? session.timeLimitMinutes * 60 * 1000 : null;
  const remainingMs = timeLimitMs != null ? Math.max(0, timeLimitMs - elapsedMs) : null;
  const canStartViva = !proctoringRequired || (camPerm === 'granted' && identityVerified);

  const activeQuestionResult =
    (lastResult && lastResult.questionId === currentQ?.questionId ? lastResult : null) ??
    [...(answersQuery.data ?? [])]
      .reverse()
      .find((a) => a.questionId === currentQ?.questionId) ??
    null;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
      {/* Exam Header */}
      <div className="rounded-xl border border-border bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Badge variant={isActive ? 'emerald' : 'amber'}>
            <StatusDot state={isActive ? 'online' : 'degraded'} pulse={isActive} />
            {session.status}
          </Badge>
          <div>
            <p className="text-sm font-semibold text-ink">{session.topic}</p>
            <p className="text-[11px] font-mono text-muted">
              {session.sessionId} · Candidate {session.studentId}
              {proctoringRequired ? ' · Local Proctoring Active' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 py-1.5 text-xs font-mono text-ink">
            <Clock className="w-3.5 h-3.5 text-cyan-300" />
            {remainingMs != null ? `Left ${formatDurationMs(remainingMs)}` : formatDurationMs(elapsedMs)}
          </div>
          {session.status === 'CREATED' && (
            <button
              type="button"
              disabled={!canStartViva || startSessionMut.isPending}
              onClick={() => startSessionMut.mutate()}
              title={!canStartViva ? 'Complete camera check and local identity verification below before starting' : undefined}
              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 px-3.5 py-1.5 text-xs font-medium text-white"
            >
              {startSessionMut.isPending ? 'Starting...' : 'Start Viva'}
            </button>
          )}
          {isActive && (
            <button
              type="button"
              onClick={() => completeMut.mutate()}
              disabled={completeMut.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-3.5 py-1.5 text-xs font-medium text-white"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Finish Viva
            </button>
          )}
        </div>
      </div>

      {/* Live Proctoring Violation Banner */}
      {activeAlertBanner && isActive && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-rose-200">
          <span className="flex items-center gap-2 font-medium">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            {activeAlertBanner}
          </span>
          <span className="font-mono text-[10px] text-rose-300">LOCAL PROCTORING ALERT</span>
        </div>
      )}

      {/* Pre-Exam Onboarding: Instructions, Device Checks, and Local Identity Verification */}
      {session.status === 'CREATED' && (
        <Panel className="p-4 border-cyan-500/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-ink">Pre-Exam Instructions & Device Verification</h2>
              <p className="text-xs text-muted">
                All webcam detection, identity matching, Faster-Whisper STT, evaluation, and Ollama follow-ups run 100% locally. Zero student media leaves the lab.
              </p>
            </div>
            <Badge variant={identityVerified ? 'emerald' : 'amber'}>
              {identityVerified ? 'Ready to Start' : 'Verification Required'}
            </Badge>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-border bg-elevated/60 p-3 space-y-1.5">
              <p className="font-semibold text-ink">1. Camera & Rules</p>
              <p className="text-muted">
                Questions: <strong className="text-ink">{questions.length}</strong> · Follow-up limit:{' '}
                <strong className="text-ink">{maxFollowUps}</strong>
                {session.timeLimitMinutes ? ` · Limit: ${session.timeLimitMinutes} min` : ''}
              </p>
              <button
                type="button"
                onClick={enableCamera}
                className="inline-flex items-center gap-1.5 rounded-lg bg-elevated border border-border hover:bg-subtle px-2.5 py-1.5 text-xs font-medium text-ink"
              >
                <Camera className="w-3.5 h-3.5 text-cyan-300" />
                {camPerm === 'granted' ? 'Camera Ready ✓' : 'Enable Camera'}
              </button>
              {camError && <p className="text-[11px] text-rose-400">{camError}</p>}
            </div>

            <div className="rounded-lg border border-border bg-elevated/60 p-3 space-y-1.5">
              <p className="font-semibold text-ink">2. Microphone Check</p>
              <p className="text-muted">Verify browser audio permissions for local Faster-Whisper transcription.</p>
              <button
                type="button"
                onClick={testMicrophone}
                className="inline-flex items-center gap-1.5 rounded-lg bg-elevated border border-border hover:bg-subtle px-2.5 py-1.5 text-xs font-medium text-ink"
              >
                <Mic className="w-3.5 h-3.5 text-cyan-300" />
                {micPerm === 'granted' ? 'Microphone Ready ✓' : 'Test Microphone'}
              </button>
              {micError && <p className="text-[11px] text-rose-400">{micError}</p>}
            </div>

            <div className="rounded-lg border border-border bg-elevated/60 p-3 space-y-1.5">
              <p className="font-semibold text-ink">3. Local Identity Verification</p>
              <p className="text-muted">
                Matches your live face against your registered enrollment photograph using local SFace embeddings.
              </p>
              <button
                type="button"
                disabled={camPerm !== 'granted' || identityMut.isPending}
                onClick={() => identityMut.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 px-2.5 py-1.5 text-xs font-medium text-white"
              >
                <UserCheck className="w-3.5 h-3.5" />
                {identityMut.isPending ? 'Verifying...' : identityVerified ? 'Re-verify Identity' : 'Verify Identity'}
              </button>
              {identityStatus && (
                <p className={cn('text-[11px]', identityStatus.verified ? 'text-emerald-400' : 'text-rose-400')}>
                  {identityStatus.message || (identityStatus.verified ? 'Verified ✓' : identityStatus.reason || 'Failed')}
                </p>
              )}
            </div>
          </div>
        </Panel>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* LEFT / MAIN AREA */}
        <div className="lg:col-span-7 space-y-4">
          <Panel className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted">
                Question {questions.length > 0 ? questionIdx + 1 : 0} of {questions.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={questionIdx === 0}
                  onClick={() => setQuestionIdx((i) => Math.max(0, i - 1))}
                  className="p-1.5 rounded-md border border-border bg-elevated text-ink disabled:opacity-35"
                  aria-label="Previous question"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={questionIdx >= questions.length - 1}
                  onClick={() => setQuestionIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="p-1.5 rounded-md border border-border bg-elevated text-ink disabled:opacity-35"
                  aria-label="Next question"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="h-1.5 w-full rounded-full bg-elevated overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {currentQ ? (
              <div className="space-y-2 pt-1">
                <div className="flex items-center gap-2">
                  <Badge variant={currentQ.questionType === 'FOLLOW_UP' ? 'cyan' : 'violet'}>
                    {currentQ.questionType}
                  </Badge>
                  <span className="font-mono text-[11px] text-muted">{currentQ.questionId}</span>
                </div>
                <h2 className="text-base font-medium leading-relaxed text-ink">{currentQ.questionText}</h2>
              </div>
            ) : (
              <p className="text-xs text-muted">No questions present in this session.</p>
            )}
          </Panel>

          {/* Answer Input Panel */}
          <Panel className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 rounded-lg bg-elevated p-1 border border-border">
                <button
                  type="button"
                  onClick={() => setAnswerMode('audio')}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    answerMode === 'audio' ? 'bg-violet-600 text-white' : 'text-muted hover:text-ink'
                  )}
                >
                  Audio Recording (STT)
                </button>
                <button
                  type="button"
                  onClick={() => setAnswerMode('text')}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    answerMode === 'text' ? 'bg-violet-600 text-white' : 'text-muted hover:text-ink'
                  )}
                >
                  Written Answer
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <label className="text-muted">Language</label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="rounded-md border border-border bg-elevated px-2 py-1 text-xs text-ink"
                >
                  <option value="en">en</option>
                  <option value="hi">hi</option>
                </select>
              </div>
            </div>

            {answerMode === 'audio' ? (
              <div className="rounded-xl border border-border bg-elevated/55 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted flex items-center gap-1.5">
                    {micPerm === 'denied' ? (
                      <MicOff className="w-3.5 h-3.5 text-rose-400" />
                    ) : (
                      <Mic className="w-3.5 h-3.5 text-cyan-300" />
                    )}
                    Microphone permission: <strong className="text-ink uppercase">{micPerm}</strong>
                  </span>
                  <span className="font-mono text-ink">
                    {recording ? `REC ${formatDurationMs(recSeconds * 1000)}` : recordedBlob ? `${(recordedBlob.size / 1024).toFixed(1)} KB captured` : 'Idle'}
                  </span>
                </div>

                {micPerm === 'denied' && (
                  <p className="text-xs text-rose-400">
                    Browser microphone access was denied. Enable mic permissions in site settings or switch to Written Answer mode.
                  </p>
                )}

                {recording && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>Mic input level</span>
                      <span className="font-mono text-cyan-300">{micLevel}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-surface overflow-hidden">
                      <div
                        className={cn(
                          'h-full transition-all duration-100',
                          micLevel > 15 ? 'bg-emerald-400' : 'bg-amber-400'
                        )}
                        style={{ width: `${Math.max(4, micLevel)}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  {!recording ? (
                    <button
                      type="button"
                      disabled={!isActive}
                      onClick={startRecording}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 px-4 py-2 text-xs font-medium text-white"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      {recordedBlob ? 'Re-record Answer' : 'Start Recording'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-medium text-white"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Stop Recording
                    </button>
                  )}

                  {recordedBlob && !recording && (
                    <button
                      type="button"
                      disabled={transcribingPreview}
                      onClick={() => void runTranscriptPreview(currentQ?.questionId, recordedBlob, recordedDurationMs)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface hover:bg-subtle disabled:opacity-50 px-3 py-2 text-xs font-medium text-ink"
                    >
                      <RefreshCw className={cn('w-3.5 h-3.5 text-cyan-300', transcribingPreview && 'animate-spin')} />
                      {transcribingPreview ? 'Transcribing...' : 'Re-transcribe STT'}
                    </button>
                  )}
                </div>

                {recordedAudioUrl && !recording && (
                  <audio controls src={recordedAudioUrl} className="w-full h-9" />
                )}

                {(transcribingPreview || (liveTranscript && (!liveTranscript.questionId || liveTranscript.questionId === currentQ?.questionId))) && (
                  <div className="rounded-lg border border-cyan-500/30 bg-surface/80 p-3 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-cyan-300">
                        {transcribingPreview ? 'Transcribing audio locally via Faster-Whisper...' : 'Speech-to-Text Transcript'}
                      </span>
                      {liveTranscript?.model && !transcribingPreview && (
                        <span className="font-mono text-[10px] text-muted">
                          {liveTranscript.model}
                          {liveTranscript.confidence != null ? ` · conf ${(liveTranscript.confidence * 100).toFixed(0)}%` : ''}
                        </span>
                      )}
                    </div>
                    {!transcribingPreview && liveTranscript && (
                      <p className="text-ink leading-relaxed">{liveTranscript.transcript}</p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <textarea
                rows={4}
                disabled={!isActive}
                value={textAnswer}
                onChange={(e) => setTextAnswer(e.target.value)}
                placeholder="Type candidate viva response..."
                className="w-full rounded-xl border border-border bg-elevated p-3 text-xs text-ink placeholder:text-muted focus:outline-none focus:border-violet-500"
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={!isActive || followupMut.isPending || !currentQ || followUpLimitReached}
                onClick={() => followupMut.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-elevated hover:bg-subtle disabled:opacity-45 px-3 py-2 text-xs font-medium text-ink"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-cyan-300" />
                {followupMut.isPending
                  ? 'Generating...'
                  : followUpLimitReached
                    ? `Follow-Up Limit (${followUpCount}/${maxFollowUps})`
                    : `Request Follow-Up (${followUpCount}/${maxFollowUps})`}
              </button>

              <button
                type="button"
                disabled={!isActive || submitAnswerMut.isPending || recording || !currentQ}
                onClick={() => submitAnswerMut.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-45 px-4 py-2 text-xs font-medium text-white"
              >
                {submitAnswerMut.isPending ? (
                  <>
                    <UploadCloud className="w-3.5 h-3.5 animate-bounce" />
                    Routing & Evaluating...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Submit Answer
                  </>
                )}
              </button>
            </div>
          </Panel>

          {/* Active Question Evaluation Feedback */}
          {activeQuestionResult && (
            <Panel className="p-4 border-violet-500/30 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">Evaluation Output ({currentQ?.questionId})</span>
                <div className="flex items-center gap-2">
                  <Badge variant="emerald">Score: {activeQuestionResult.semanticScore?.toFixed(1) ?? '—'}</Badge>
                  <PathBadge path={activeQuestionResult.evaluationRoutingPath} />
                </div>
              </div>
              <p className="text-xs text-ink">
                <span className="text-muted">Transcript:</span> {activeQuestionResult.transcript}
              </p>
              {activeQuestionResult.feedback && <p className="text-[11px] text-muted">{activeQuestionResult.feedback}</p>}
              {activeQuestionResult.communicationMetrics && (
                <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-mono text-cyan-300">
                  <span>{activeQuestionResult.communicationMetrics.wordCount ?? 0} words</span>
                  <span>{activeQuestionResult.communicationMetrics.wordsPerMinute ?? 0} WPM</span>
                  <span>{activeQuestionResult.communicationMetrics.fillerWordCount ?? 0} fillers</span>
                </div>
              )}
            </Panel>
          )}
        </div>

        {/* RIGHT PANEL: Camera + Live Vision Bounding Boxes + Proctoring */}
        <div className="lg:col-span-5 space-y-4">
          <Panel className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-cyan-300" />
                Candidate Camera & Vision AI
              </span>
              <Badge variant={wsStatus === 'CONNECTED' ? 'emerald' : 'amber'}>
                <Wifi className="w-3 h-3" />
                {wsStatus}
              </Badge>
            </div>

            <div className="aspect-video rounded-xl border border-border bg-black/70 overflow-hidden relative flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={cn('w-full h-full object-cover', camPerm !== 'granted' && 'hidden')}
              />
              {/* Live Bounding Box Overlay */}
              {camPerm === 'granted' && visionTelemetry && visionTelemetry.detections.length > 0 && (
                <svg
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  viewBox={`0 0 ${visionTelemetry.frameWidth || 640} ${visionTelemetry.frameHeight || 480}`}
                  preserveAspectRatio="xMidYMid slice"
                >
                  {visionTelemetry.detections.map((det, idx) => {
                    const [x, y, w, h] = det.bbox;
                    const isAlert = det.label !== 'face' && det.label !== 'person';
                    const color = isAlert ? '#fb7185' : '#22d3ee';
                    const activeQuestionResult =
    (lastResult && lastResult.questionId === currentQ?.questionId ? lastResult : null) ??
    [...(answersQuery.data ?? [])]
      .reverse()
      .find((a) => a.questionId === currentQ?.questionId) ??
    null;

  return (
                      <g key={`${det.label}-${idx}`}>
                        <rect
                          x={x}
                          y={y}
                          width={w}
                          height={h}
                          fill="none"
                          stroke={color}
                          strokeWidth="2.5"
                          rx="4"
                        />
                        <text
                          x={x + 4}
                          y={Math.max(14, y - 4)}
                          fill={color}
                          fontSize="13"
                          fontWeight="bold"
                        >
                          {det.label} {(det.confidence * 100).toFixed(0)}%
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}

              {camPerm !== 'granted' && (
                <div className="text-center p-4 space-y-2.5">
                  {camPerm === 'denied' ? (
                    <VideoOff className="w-6 h-6 text-rose-400 mx-auto" />
                  ) : (
                    <Camera className="w-6 h-6 text-muted mx-auto" />
                  )}
                  <p className="text-xs text-muted max-w-xs">
                    {camError || 'Real browser webcam feed required for vision proctoring checks.'}
                  </p>
                  <button
                    type="button"
                    onClick={enableCamera}
                    className="rounded-lg bg-elevated border border-border hover:bg-subtle px-3 py-1.5 text-xs font-medium text-ink"
                  >
                    Enable Camera
                  </button>
                </div>
              )}
            </div>

            {/* Live Vision Telemetry Strip */}
            {visionTelemetry && (
              <div className="rounded-lg border border-border bg-elevated/70 px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                <span className="text-ink font-medium">
                  Faces: <strong>{visionTelemetry.faceCount}</strong> · Status: <strong>{visionTelemetry.status}</strong>
                  {visionTelemetry.detectedObjects.length > 0 && ` · Objects: ${visionTelemetry.detectedObjects.join(', ')}`}
                </span>
                <span className="font-mono text-muted">
                  {visionTelemetry.endToEndMs != null ? `${visionTelemetry.endToEndMs}ms e2e` : ''}
                  {visionTelemetry.processingTimeMs != null ? ` (${visionTelemetry.processingTimeMs}ms CV)` : ''}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={proctorType}
                onChange={(e) => setProctorType(e.target.value as ProctoringEventType)}
                className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="FACE_ABSENT">FACE_DETECTION</option>
                <option value="MULTIPLE_FACE">MULTIPLE_FACE_DETECTION</option>
                <option value="UNAUTHORIZED_OBJECT">OBJECT_DETECTION</option>
                <option value="IDENTITY_VERIFIED">IDENTITY_VERIFICATION</option>
              </select>

              <button
                type="button"
                disabled={camPerm !== 'granted' || !isActive || proctorMut.isPending}
                onClick={() => proctorMut.mutate(undefined)}
                className="rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 px-3 py-1.5 text-xs font-medium text-white"
              >
                {proctorMut.isPending ? 'Analyzing...' : 'Capture & Analyze Frame'}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1">
              <button
                type="button"
                disabled={camPerm !== 'granted'}
                onClick={async () => {
                  try {
                    const b = await captureFrameBlob();
                    setRefImageBlob(b);
                    pushToast({ title: 'Reference face captured', description: 'Ready for local identity verification checks', variant: 'info' });
                  } catch (e) {
                    pushToast({ title: 'Capture failed', description: (e as Error).message, variant: 'error' });
                  }
                }}
                className="text-cyan-300 hover:underline disabled:opacity-40"
              >
                {refImageBlob ? 'Session override reference captured ✓' : 'Use enrollment photo (or capture override)'}
              </button>

              <label className="inline-flex items-center gap-1.5 text-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoProctor}
                  onChange={(e) => setAutoProctor(e.target.checked)}
                  className="rounded border-border"
                />
                Continuous Monitor (1.5s)
              </label>
            </div>
          </Panel>

          {/* Recent Proctoring & Session WS Events */}
          <Panel className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink">Recent Proctoring & AI Events</span>
              <span className="text-[11px] text-muted">{(proctoringQuery.data ?? []).length} saved</span>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-border text-xs">
              {(proctoringQuery.data ?? []).length === 0 && liveEvents.length === 0 ? (
                <p className="text-muted py-4 text-center">No proctoring events reported yet.</p>
              ) : (
                (proctoringQuery.data ?? []).slice(-6).reverse().map((ev, idx) => (
                  <div key={ev.eventId ?? `evt-${idx}`} className="py-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {ev.severity !== 'INFO' && <AlertTriangle className="w-3 h-3 text-amber-400" />}
                        <span className="font-medium text-ink">{ev.eventType}</span>
                        <SeverityBadge severity={ev.severity} />
                      </div>
                      <p className="text-[11px] text-muted truncate">{ev.description}</p>
                    </div>
                    <span className="font-mono text-[10px] text-muted shrink-0">{formatTimestamp(ev.timestamp)}</span>
                  </div>
                ))
              )}
            </div>

            {(answersQuery.data ?? []).length > 0 && (
              <p className="text-[11px] text-muted pt-1 border-t border-border">
                Total answers persisted this session: <strong className="text-ink">{answersQuery.data?.length}</strong>
              </p>
            )}
          </Panel>
        </div>
      </div>
    </motion.div>
  );
};
