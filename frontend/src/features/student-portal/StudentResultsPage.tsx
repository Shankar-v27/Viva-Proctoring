import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Award, CheckCircle2, FileText } from 'lucide-react';
import { getMySessions, getSessionReport } from '@/lib/api/endpoints';
import { Badge, EmptyState, Panel, SectionHeader } from '@/components/ui/Primitives';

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

  const report = reportQuery.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">My Viva Results & Feedback</h1>
        <p className="text-xs text-muted mt-1">
          Review your evaluated responses, technical feedback, and speaking metrics.
        </p>
      </div>

      {completedOrActive.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-6 h-6" />}
          title="No completed Viva reports yet"
          description="Complete an assigned Viva session to view your evaluation report."
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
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
              <Panel className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs text-muted">Topic: {report.vivaResults.topic}</p>
                  <h2 className="text-lg font-bold text-ink">{report.vivaResults.student.name}</h2>
                  <p className="text-xs text-muted">{report.vivaResults.evaluatorSummary}</p>
                </div>
                <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-center">
                  <p className="text-[11px] text-emerald-200 flex items-center gap-1 justify-center">
                    <Award className="w-3.5 h-3.5" /> Average Score
                  </p>
                  <p className="text-xl font-bold text-ink">{report.vivaResults.overallScore.toFixed(1)}%</p>
                </div>
              </Panel>

              <Panel className="p-5">
                <SectionHeader
                  title="Evaluated Answers"
                  subtitle={`${report.vivaResults.answeredCount} / ${report.vivaResults.questionCount} answered`}
                />
                <div className="divide-y divide-border mt-3">
                  {report.vivaResults.answers.map((ans) => (
                    <div key={ans.answerId} className="py-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-muted">{ans.questionId}</span>
                        <Badge variant={(ans.semanticScore ?? 0) >= 60 ? 'emerald' : 'amber'}>
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          {(ans.semanticScore ?? 0).toFixed(1)}% · {ans.evaluation || 'Evaluated'}
                        </Badge>
                      </div>
                      <p className="text-ink">{ans.transcript}</p>
                      {ans.feedback && <p className="text-muted">Feedback: {ans.feedback}</p>}
                    </div>
                  ))}
                </div>
              </Panel>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
