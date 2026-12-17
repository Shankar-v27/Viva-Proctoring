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
  Send,
  ShieldCheck,
  Square,
  UploadCloud,
  VideoOff,
  Wifi,
} from 'lucide-react';
import {
  analyzeProctoringImage,
  completeSession,
  generateFollowUp,
  getSession,
  getSessionAnswers,
  getSessionProctoringEvents,
  startSession,
  submitAudioAnswer,
  submitTextAnswer,
} from '@/lib/api/endpoints';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { useToast } from '@/hooks/useToast';
import { extractErrorMessage } from '@/lib/api/client';
import { Badge, Panel, StatusDot, UnavailableNotice } from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { SeverityBadge } from '@/components/ui/SessionStatusBadge';
import { cn, formatDurationMs, formatTimestamp } from '@/utils/cn';
import type { ProctoringEventType, VivaAnswerResponse, VivaWebSocketEvent } from '@/types/api';

type PermissionState = 'idle' | 'granted' | 'denied' | 'unsupported';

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

  // Camera state (real getUserMedia)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camPerm, setCamPerm] = useState<PermissionState>('idle');
  const [camError, setCamError] = useState<string | null>(null);
  const [refImageBlob, setRefImageBlob] = useState<Blob | null>(null);
  const [proctorType, setProctorType] = useState<ProctoringEventType>('FACE_ABSENT');
  const [autoProctor, setAutoProctor] = useState(false);

  // Microphone recording state (real MediaRecorder)
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [micPerm, setMicPerm] = useState<PermissionState>('idle');
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!recordedBlob) {
      setRecordedAudioUrl(null);
      return;
    }
    const url = URL.createObjectURL(recordedBlob);
    setRecordedAudioUrl(url);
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

  // Subscribe to session WS events
  useEffect(() => {
    if (!sessionId) return;
    return subscribeToSession(sessionId, (evt) => {
      setLiveEvents((prev) => [evt, ...prev].slice(0, 40));
    });
  }, [sessionId, subscribeToSession]);

  // Session active timer
  useEffect(() => {
    const startIso = sessionQuery.data?.startedAt;
    if (!startIso || sessionQuery.data?.status !== 'ACTIVE') return;
    const base = new Date(startIso).getTime();
    const id = window.setInterval(() => setElapsedMs(Math.max(0, Date.now() - base)), 1000);
    return () => window.clearInterval(id);
  }, [sessionQuery.data?.startedAt, sessionQuery.data?.status]);

  // Recording duration timer
  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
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
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [sessionQuery.data?.status]);

  // Cleanup hardware streams on unmount
  useEffect(() => {
    return () => {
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
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCamPerm('granted');
      setCamError(null);
    } catch (err) {
      setCamPerm('denied');
      setCamError(err instanceof Error ? err.message : 'Camera permission denied');
    }
  }, []);

  const captureFrameBlob = useCallback((): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const video = videoRef.current;
      if (!video || !streamRef.current || video.readyState < 2) {
        reject(new Error('Camera stream is not active yet'));
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Failed to encode JPEG frame'));
        },
        'image/jpeg',
        0.9
      );
    });
  }, []);

  const proctorMut = useMutation({
    mutationFn: async (typeOverride?: ProctoringEventType) => {
      const evtType = typeOverride ?? proctorType;
      const blob = await captureFrameBlob();
      return analyzeProctoringImage({
        sessionId,
        eventType: evtType,
        image: blob,
        filename: `frame-${Date.now()}.jpg`,
        referenceImage: evtType === 'IDENTITY_VERIFIED' ? refImageBlob ?? undefined : undefined,
        severity: evtType === 'MULTIPLE_FACE' || evtType === 'UNAUTHORIZED_OBJECT' ? 'WARNING' : 'INFO',
        description: `Live camera check (${evtType})`,
      });
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['proctoring', sessionId] });
      pushToast({
        title: `Vision check: ${res.eventType}`,
        description: `Routed via ${res.routingPath || 'control-plane'}`,
        variant: 'info',
      });
    },
    onError: (err) => {
      pushToast({ title: 'Proctoring check failed', description: extractErrorMessage(err).message, variant: 'error' });
    },
  });

  useEffect(() => {
    if (!autoProctor || camPerm !== 'granted' || sessionQuery.data?.status !== 'ACTIVE') return;
    const id = window.setInterval(() => {
      if (!proctorMut.isPending) {
        proctorMut.mutate('FACE_ABSENT');
      }
    }, 20000);
    return () => window.clearInterval(id);
  }, [autoProctor, camPerm, sessionQuery.data?.status, proctorMut]);

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicPerm('unsupported');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = stream;
      setMicPerm('granted');

      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setRecordedBlob(blob);
        stream.getTracks().forEach((t) => t.stop());
      };

      recorderRef.current = recorder;
      setRecordedBlob(null);
      setRecSeconds(0);
      recorder.start();
      setRecording(true);
    } catch {
      setMicPerm('denied');
      pushToast({ title: 'Microphone permission denied', description: 'Allow microphone access or switch to text answer mode.', variant: 'error' });
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const submitAnswerMut = useMutation({
    mutationFn: async () => {
      const currentQ = sessionQuery.data?.questions?.[questionIdx];
      if (!currentQ) throw new Error('No active question selected');

      if (answerMode === 'audio') {
        if (!recordedBlob || recordedBlob.size === 0) {
          throw new Error('Record an audio answer before submitting');
        }
        return submitAudioAnswer(sessionId, {
          questionId: currentQ.questionId,
          audio: recordedBlob,
          filename: `answer-${currentQ.questionId}.webm`,
          language,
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
      setRecordedBlob(null);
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
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session', sessionId] }),
  });

  const completeMut = useMutation({
    mutationFn: () => completeSession(sessionId),
    onSuccess: () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      queryClient.invalidateQueries({ queryKey: ['session', sessionId] });
      pushToast({ title: 'Examination completed', description: 'Generating final report view', variant: 'success' });
      navigate(`/reports/${sessionId}`);
    },
    onError: (err) => pushToast({ title: 'Could not complete session', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  if (sessionQuery.isLoading) {
    return <Panel className="p-8 text-xs text-muted">Loading viva examination room...</Panel>;
  }

  if (sessionQuery.isError || !sessionQuery.data) {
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
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 py-1.5 text-xs font-mono text-ink">
            <Clock className="w-3.5 h-3.5 text-cyan-300" />
            {formatDurationMs(elapsedMs)}
          </div>
          {session.status === 'CREATED' && (
            <button
              type="button"
              onClick={() => startSessionMut.mutate()}
              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-medium text-white"
            >
              Activate Session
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

      {!isActive && (
        <UnavailableNotice
          title={`Session status is ${session.status}`}
          message="Answers and live proctoring submissions require an ACTIVE session. Activate the session above before submitting answers."
        />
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
                </div>

                {recordedAudioUrl && !recording && (
                  <audio controls src={recordedAudioUrl} className="w-full h-9" />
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
                disabled={!isActive || followupMut.isPending || !currentQ}
                onClick={() => followupMut.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-elevated hover:bg-subtle disabled:opacity-45 px-3 py-2 text-xs font-medium text-ink"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-cyan-300" />
                {followupMut.isPending ? 'Generating...' : 'Request Follow-Up Question'}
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

          {/* Latest AI Result Feedback */}
          {lastResult && (
            <Panel className="p-4 border-violet-500/30 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">Latest Evaluation Output</span>
                <div className="flex items-center gap-2">
                  <Badge variant="emerald">Score: {lastResult.semanticScore?.toFixed(1) ?? '—'}</Badge>
                  <PathBadge path={lastResult.evaluationRoutingPath} />
                </div>
              </div>
              <p className="text-xs text-ink">
                <span className="text-muted">Transcript:</span> {lastResult.transcript}
              </p>
              {lastResult.feedback && <p className="text-[11px] text-muted">{lastResult.feedback}</p>}
              {lastResult.communicationMetrics && (
                <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-mono text-cyan-300">
                  <span>{lastResult.communicationMetrics.wordCount ?? 0} words</span>
                  <span>{lastResult.communicationMetrics.wordsPerMinute ?? 0} WPM</span>
                  <span>{lastResult.communicationMetrics.fillerWordCount ?? 0} fillers</span>
                </div>
              )}
            </Panel>
          )}
        </div>

        {/* RIGHT PANEL: Camera + Proctoring */}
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
                    pushToast({ title: 'Reference face enrolled', description: 'Ready for local identity verification checks', variant: 'info' });
                  } catch (e) {
                    pushToast({ title: 'Capture failed', description: (e as Error).message, variant: 'error' });
                  }
                }}
                className="text-cyan-300 hover:underline disabled:opacity-40"
              >
                {refImageBlob ? 'Reference frame enrolled ✓ (Recapture)' : 'Enroll reference frame for Identity Check'}
              </button>

              <label className="inline-flex items-center gap-1.5 text-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoProctor}
                  onChange={(e) => setAutoProctor(e.target.checked)}
                  className="rounded border-border"
                />
                Auto-check (20s)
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
                (proctoringQuery.data ?? []).slice(-6).reverse().map((ev) => (
                  <div key={ev.eventId} className="py-2 flex items-start justify-between gap-2">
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
