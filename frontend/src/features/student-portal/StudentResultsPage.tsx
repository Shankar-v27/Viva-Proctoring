import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Award, CheckCircle2, FileText, Mic, Printer } from 'lucide-react';
import { getMySessions, getSession, getSessionReport } from '@/lib/api/endpoints';
import { Badge, EmptyState, Panel, SectionHeader } from '@/components/ui/Primitives';
import { formatDateTime, formatDurationMs } from '@/utils/cn';
import type { VivaQuestionResponse } from '@/types/api';

function resolveStanding(score: number): { label: string; variant: 'emerald' | 'cyan' | 'amber' | 'rose' } {
  if (score >= 85) return { label: 'Distinction', variant: 'emerald' };
  if (score >= 70) return { label: 'First Class', variant: 'cyan' };
  if (score >= 50) return { label: 'Pass', variant: 'amber' };
  return { label: 'Needs Improvement', variant: 'rose' };
}

export const StudentResultsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialId = searchParams.get('sessionId') || '';
  const [selectedId, setSelectedId] = useState(initialId);

  const sessionsQuery = useQuery({
    queryKey: ['student', 'sessions', 'results'],
    queryFn: getMySessions,
  });

  const completedOrActive = (sessionsQuery.data ?? []).filter(
    (s) => s.status === 'COMPLETED' || s.status === 'ACTIVE'
  );

  useEffect(() => {
    if (!selectedId && completedOrActive.length > 0) {
      const firstId = completedOrActive[0].sessionId;
      setSelectedId(firstId);
      setSearchParams({ sessionId: firstId }, { replace: true });
    }
  }, [selectedId, completedOrActive, setSearchParams]);

  const reportQuery = useQuery({
    queryKey: ['student', 'report', selectedId],
    queryFn: () => getSessionReport(selectedId),
    enabled: Boolean(selectedId),
  });

  const sessionQuery = useQuery({
    queryKey: ['student', 'session-questions', selectedId],
    queryFn: () => getSession(selectedId),
    enabled: Boolean(selectedId),
    retry: false,
  });

  const report = reportQuery.data;

  const questionMap = useMemo(() => {
    const map: Record<string, VivaQuestionResponse> = {};
    for (const q of sessionQuery.data?.questions ?? []) {
      map[q.questionId] = q;
    }
    return map;
  }, [sessionQuery.data?.questions]);

  const examDurationMs = useMemo(() => {
    if (!report?.vivaResults.startedAt || !report?.vivaResults.endedAt) return null;
    const diff = new Date(report.vivaResults.endedAt).getTime() - new Date(report.vivaResults.startedAt).getTime();
    return diff > 0 ? diff : null;
  }, [report?.vivaResults.startedAt, report?.vivaResults.endedAt]);

  const standing = report ? resolveStanding(report.vivaResults.overallScore) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">My Viva Results & Feedback</h1>
          <p className="text-xs text-muted mt-1">
            Review your evaluated responses, technical feedback, speaking metrics, and downloadable scorecard PDF.
          </p>
        </div>

        {report && (
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-3.5 py-2 text-xs font-medium text-white"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save Scorecard PDF
          </button>
        )}
      </div>

      {completedOrActive.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-6 h-6" />}
          title="No completed Viva reports yet"
          description="Complete an assigned Viva session to view your evaluation report."
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2 no-print">
            {completedOrActive.map((s) => (
              <button
                key={s.sessionId}
                type="button"
                onClick={() => {
                  setSelectedId(s.sessionId);
                  setSearchParams({ sessionId: s.sessionId });
                }}
                className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors ${
                  selectedId === s.sessionId
                    ? 'border-cyan-400/50 bg-cyan-500/15 text-ink'
                    : 'border-border bg-surface text-muted hover:text-ink'
                }`}
              >
                {s.topic} ({s.sessionId})
              </button>
            ))}
          </div>

          {reportQuery.isLoading ? (
            <Panel className="p-6 text-xs text-muted">Loading report...</Panel>
          ) : report ? (
            <div className="space-y-4">
              {/* Formal Student Print Header */}
              <div className="print-only border-b-2 border-slate-300 pb-3 mb-2">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                      AI-ROUTE VIVA · Candidate Examination Record
                    </p>
                    <h1 className="text-xl font-bold text-slate-900">Student Viva Performance Scorecard</h1>
                  </div>
                  <div className="text-right text-[11px] text-slate-600 font-mono">
                    <p>{report.reportId} · {report.sessionId}</p>
                    <p>{formatDateTime(report.generatedAt)}</p>
                  </div>
                </div>
              </div>

              <Panel className="p-5 flex flex-wrap items-center justify-between gap-4 print-avoid-break">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-cyan-300">{report.sessionId}</span>
                    {standing && <Badge variant={standing.variant}>{standing.label}</Badge>}
                  </div>
                  <h2 className="text-lg font-bold text-ink">
                    {report.vivaResults.student.name} ({report.vivaResults.student.studentId})
                  </h2>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
                    <span>
                      Topic: <strong className="text-ink">{report.vivaResults.topic}</strong>
                    </span>
                    {report.vivaResults.student.department && (
                      <span>
                        Department: <strong className="text-ink">{report.vivaResults.student.department}</strong>
                      </span>
                    )}
                    {examDurationMs != null && (
                      <span>
                        Duration: <strong className="text-ink">{formatDurationMs(examDurationMs)}</strong>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted pt-0.5">{report.vivaResults.evaluatorSummary}</p>
                </div>

                <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-5 py-3 text-center">
                  <p className="text-[11px] text-emerald-200 flex items-center gap-1 justify-center">
                    <Award className="w-3.5 h-3.5" /> Average Score
                  </p>
                  <p className="text-2xl font-bold text-ink font-mono">{report.vivaResults.overallScore.toFixed(1)}%</p>
                  <p className="text-[10px] text-muted">
                    {report.vivaResults.answeredCount} / {report.vivaResults.questionCount} answered
                  </p>
                </div>
              </Panel>

              {report.vivaResults.communicationMetrics && (
                <Panel className="p-4 space-y-3 print-avoid-break">
                  <SectionHeader
                    title="Speaking & Communication Summary"
                    action={<Mic className="w-4 h-4 text-cyan-300" />}
                  />
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                    <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                      <p className="text-[11px] text-muted">Speaking Duration</p>
                      <p className="font-mono font-semibold text-ink">
                        {formatDurationMs(report.vivaResults.communicationMetrics.speakingDurationMs)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                      <p className="text-[11px] text-muted">Word Count</p>
                      <p className="font-mono font-semibold text-ink">
                        {report.vivaResults.communicationMetrics.wordCount ?? 0}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                      <p className="text-[11px] text-muted">Speaking Pace</p>
                      <p className="font-mono font-semibold text-ink">
                        {report.vivaResults.communicationMetrics.wordsPerMinute ?? 0} WPM
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                      <p className="text-[11px] text-muted">Filler Words</p>
                      <p className="font-mono font-semibold text-ink">
                        {report.vivaResults.communicationMetrics.fillerWordCount ?? 0}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                      <p className="text-[11px] text-muted">Pauses Detected</p>
                      <p className="font-mono font-semibold text-ink">
                        {report.vivaResults.communicationMetrics.pauseCount ?? 0}
                      </p>
                    </div>
                  </div>
                </Panel>
              )}

              <Panel className="p-5">
                <SectionHeader
                  title="Evaluated Questions & Feedback"
                  subtitle={`${report.vivaResults.answeredCount} / ${report.vivaResults.questionCount} answered`}
                />
                {report.vivaResults.answers.length === 0 ? (
                  <p className="text-xs text-muted mt-3">No submitted answers recorded for this session.</p>
                ) : (
                  <div className="divide-y divide-border mt-3">
                    {report.vivaResults.answers.map((ans, idx) => {
                      const qMeta = questionMap[ans.questionId];
                      return (
                        <div key={ans.answerId} className="py-3.5 space-y-1.5 text-xs print-avoid-break">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-ink">Question {qMeta?.orderNumber ?? idx + 1}</span>
                              {qMeta?.questionType && (
                                <Badge variant={qMeta.questionType === 'FOLLOW_UP' ? 'cyan' : 'violet'}>
                                  {qMeta.questionType}
                                </Badge>
                              )}
                              <span className="font-mono text-[11px] text-muted">{ans.questionId}</span>
                            </div>
                            <Badge variant={(ans.semanticScore ?? 0) >= 60 ? 'emerald' : 'amber'}>
                              <CheckCircle2 className="w-3 h-3 mr-1" />
                              {(ans.semanticScore ?? 0).toFixed(1)}% · {ans.evaluation || 'Evaluated'}
                            </Badge>
                          </div>
                          {qMeta?.questionText && <p className="font-medium text-ink">{qMeta.questionText}</p>}
                          <p className="text-ink">
                            <span className="text-muted font-medium">Your Answer:</span> {ans.transcript}
                          </p>
                          {ans.feedback && (
                            <p className="text-muted">
                              <span className="text-ink font-medium">Feedback:</span> {ans.feedback}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Panel>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
