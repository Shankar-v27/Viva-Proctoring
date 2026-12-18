import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ChevronDown, ChevronUp, Info, MessageSquarePlus, Sparkles } from 'lucide-react';
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip } from 'recharts';
import { generateFollowUp, getSession, getSessionAnswers, getSessionReport } from '@/lib/api/endpoints';
import { useKnownSessions } from '@/hooks/useKnownSessions';
import { useToast } from '@/hooks/useToast';
import { extractErrorMessage } from '@/lib/api/client';
import { Badge, EmptyState, Panel, SectionHeader } from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { formatDurationMs } from '@/utils/cn';

export const EvaluationPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { sessions } = useKnownSessions();

  const [selectedId, setSelectedId] = useState<string>(sessions[0]?.sessionId ?? '');
  const activeSid = selectedId || sessions[0]?.sessionId || '';
  const [expandedAnswer, setExpandedAnswer] = useState<string | null>(null);

  const sessionQuery = useQuery({
    queryKey: ['session', activeSid],
    queryFn: () => getSession(activeSid),
    enabled: Boolean(activeSid),
  });

  const answersQuery = useQuery({
    queryKey: ['answers', activeSid],
    queryFn: () => getSessionAnswers(activeSid),
    enabled: Boolean(activeSid),
  });

  const reportQuery = useQuery({
    queryKey: ['report', activeSid],
    queryFn: () => getSessionReport(activeSid),
    enabled: sessionQuery.data?.status === 'COMPLETED',
    retry: false,
  });

  const followupMut = useMutation({
    mutationFn: (questionId: string) => generateFollowUp(activeSid, { questionId }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['session', activeSid] });
      pushToast({
        title: 'Follow-up synthesized',
        description: `${res.source} via ${res.routingPath}`,
        variant: 'info',
      });
    },
    onError: (err) => pushToast({ title: 'Follow-up failed', description: extractErrorMessage(err).message, variant: 'error' }),
  });

  const answers = answersQuery.data ?? [];
  const questions = sessionQuery.data?.questions ?? [];

  const comm =
    answers.find((a) => a.communicationMetrics)?.communicationMetrics ??
    reportQuery.data?.vivaResults?.communicationMetrics ??
    null;

  // Suitable normalized communication radar dimensions when actual backend metrics exist
  const radarData = useMemo(() => {
    if (!comm || typeof comm.wordCount !== 'number') return null;
    const wpm = Number(comm.wordsPerMinute ?? 0);
    const words = Number(comm.wordCount ?? 0);
    const fillers = Number(comm.fillerWordCount ?? 0);
    const pauses = Number(comm.pauseCount ?? 0);
    const avgSemantic =
      answers.length > 0
        ? answers.reduce((acc, a) => acc + (a.semanticScore ?? 0), 0) / answers.length
        : 0;

    return [
      { metric: 'Semantic Score', value: Math.min(100, Math.round(avgSemantic)) },
      { metric: 'Speech Rate (WPM)', value: Math.min(100, Math.round((wpm / 160) * 100)) },
      { metric: 'Response Depth', value: Math.min(100, Math.round((words / 60) * 100)) },
      { metric: 'Fluency (Low Fillers)', value: Math.max(0, 100 - fillers * 15) },
      { metric: 'Continuity (Low Pauses)', value: Math.max(0, 100 - pauses * 15) },
    ];
  }, [comm, answers]);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">AI Evaluation & Fluency</h1>
          <p className="text-xs text-muted mt-1">
            Inspect semantic similarity scores, STT transcripts, lexical communication metrics, and contextual follow-ups
          </p>
        </div>

        <select
          value={activeSid}
          onChange={(e) => setSelectedId(e.target.value)}
          className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-ink min-w-[240px]"
        >
          <option value="">Select session...</option>
          {sessions.map((s) => (
            <option key={s.sessionId} value={s.sessionId}>
              {s.sessionId} — {s.topic}
            </option>
          ))}
        </select>
      </div>

      {/* Explicit Academic vs Automated Indicator Notice */}
      <div className="rounded-xl border border-violet-500/25 bg-violet-500/5 px-4 py-3 flex items-start gap-2.5 text-xs">
        <Info className="w-4 h-4 text-violet-300 shrink-0 mt-0.5" />
        <p className="text-muted">
          <strong className="text-ink">Automated AI Indicator Notice:</strong> Semantic scores are computed locally via{' '}
          <code className="font-mono text-cyan-300">sentence-transformers</code> cosine similarity against reference answers and are{' '}
          <strong className="text-ink">not</strong> equivalent to final human academic grading. Final evaluation rests with the human examiner.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Question-by-question breakdown */}
        <div className="lg:col-span-8 space-y-3">
          {!activeSid || questions.length === 0 ? (
            <Panel className="p-6">
              <EmptyState
                title="No evaluated answers for this session"
                description="Select a session with submitted answers or record responses in the Live Exam Room."
                icon={<Sparkles className="w-5 h-5" />}
              />
            </Panel>
          ) : (
            questions.map((q) => {
              const ans = answers.find((a) => a.questionId === q.questionId);
              const isExpanded = expandedAnswer === q.questionId;
              const score = ans?.semanticScore ?? 0;

              return (
                <Panel key={q.questionId} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted">Q{q.orderNumber}</span>
                      <Badge variant={q.questionType === 'FOLLOW_UP' ? 'cyan' : 'default'}>{q.questionType}</Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      {ans?.evaluationRoutingPath && <PathBadge path={ans.evaluationRoutingPath} />}
                      {ans ? (
                        <Badge variant={score >= 70 ? 'emerald' : score >= 45 ? 'amber' : 'rose'}>
                          {score.toFixed(1)} / 100
                        </Badge>
                      ) : (
                        <Badge>UNANSWERED</Badge>
                      )}
                    </div>
                  </div>

                  <p className="text-sm font-medium text-ink">{q.questionText}</p>

                  {ans && (
                    <div className="space-y-2.5">
                      <div className="h-1.5 w-full rounded-full bg-elevated overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            score >= 70 ? 'bg-emerald-500' : score >= 45 ? 'bg-amber-500' : 'bg-rose-500'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, score))}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-muted">
                          AI Indicator: <strong className="text-ink">{ans.evaluation || 'Evaluated'}</strong>
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => followupMut.mutate(q.questionId)}
                            disabled={followupMut.isPending}
                            className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:underline"
                          >
                            <MessageSquarePlus className="w-3 h-3" />
                            Follow-Up
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedAnswer(isExpanded ? null : q.questionId)}
                            className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink"
                          >
                            {isExpanded ? 'Hide Details' : 'Expand'}
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="rounded-xl border border-border bg-elevated/60 p-3.5 space-y-2 text-xs">
                          <p>
                            <span className="text-muted">STT / Student Transcript:</span>{' '}
                            <span className="text-ink">{ans.transcript}</span>
                          </p>
                          <p>
                            <span className="text-muted">Speaking Duration:</span>{' '}
                            <span className="font-mono text-ink">{formatDurationMs(ans.durationMs)}</span>
                          </p>
                          {q.referenceAnswer && (
                            <p>
                              <span className="text-muted">Reference Answer:</span>{' '}
                              <span className="text-ink">{q.referenceAnswer}</span>
                            </p>
                          )}
                          {ans.feedback && (
                            <p className="text-muted border-t border-border pt-2">{ans.feedback}</p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </Panel>
              );
            })
          )}
        </div>

        {/* Fluency Radar */}
        <Panel className="lg:col-span-4 p-4 space-y-4">
          <SectionHeader
            title="Communication Fluency Profile"
            subtitle="Computed from Python lexical-fluency-metrics-v1"
          />

          {!radarData ? (
            <EmptyState
              title="Insufficient communication telemetry"
              description="Submit an answer in this session to generate real speaking rate, filler word, and pause metrics."
            />
          ) : (
            <>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData}>
                    <PolarGrid stroke="rgba(148,163,184,0.18)" />
                    <PolarAngleAxis dataKey="metric" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0d111a',
                        borderColor: 'rgba(148,163,184,0.2)',
                        borderRadius: '10px',
                        fontSize: '12px',
                      }}
                    />
                    <Radar
                      dataKey="value"
                      stroke="#06b6d4"
                      fill="#06b6d4"
                      fillOpacity={0.25}
                      strokeWidth={2}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                  <p className="text-[11px] text-muted">Speech Pace</p>
                  <p className="font-mono font-semibold text-ink">{comm?.wordsPerMinute ?? '—'} WPM</p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                  <p className="text-[11px] text-muted">Word Count</p>
                  <p className="font-mono font-semibold text-ink">{comm?.wordCount ?? '—'}</p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                  <p className="text-[11px] text-muted">Filler Words</p>
                  <p className="font-mono font-semibold text-ink">{comm?.fillerWordCount ?? 0}</p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                  <p className="text-[11px] text-muted">Pause Count</p>
                  <p className="font-mono font-semibold text-ink">{comm?.pauseCount ?? 0}</p>
                </div>
              </div>

              {comm?.speakingContinuity && (
                <div className="rounded-xl border border-border bg-elevated/45 p-3 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-ink">Speaking Continuity</span>
                    <Badge variant="cyan">{comm.speakingContinuity.measurementBasis || 'MEASURED'}</Badge>
                  </div>
                  <p className="text-muted">
                    Continuity Ratio:{' '}
                    <span className="font-mono text-ink">
                      {comm.speakingContinuity.continuityRatio !== undefined
                        ? `${Math.round(comm.speakingContinuity.continuityRatio * 100)}%`
                        : '—'}
                    </span>
                    {comm.speakingContinuity.longestPauseMs != null && (
                      <>
                        {' · '}Longest Gap:{' '}
                        <span className="font-mono text-ink">{comm.speakingContinuity.longestPauseMs} ms</span>
                      </>
                    )}
                  </p>
                </div>
              )}

              {comm?.grammarIndicators && (
                <div className="rounded-xl border border-border bg-elevated/45 p-3 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-ink">Structural Grammar Indicators</span>
                    <Badge>Heuristic</Badge>
                  </div>
                  <p className="text-muted">
                    Sentences: <span className="font-mono text-ink">{comm.grammarIndicators.sentenceCount ?? '—'}</span> · Avg
                    Words/Sent:{' '}
                    <span className="font-mono text-ink">{comm.grammarIndicators.avgWordsPerSentence ?? '—'}</span> · Repeated
                    Words: <span className="font-mono text-ink">{comm.grammarIndicators.repeatedWordCount ?? 0}</span>
                  </p>
                </div>
              )}
            </>
          )}
        </Panel>
      </div>
    </motion.div>
  );
};
