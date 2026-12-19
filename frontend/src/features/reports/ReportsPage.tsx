import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { FileText, Printer } from 'lucide-react';
import { getSessionReport } from '@/lib/api/endpoints';
import { AuthenticatedEvidenceImage } from '@/components/ui/AuthenticatedEvidenceMedia';
import { useKnownSessions } from '@/hooks/useKnownSessions';
import { extractErrorMessage } from '@/lib/api/client';
import { Badge, EmptyState, Panel, SectionHeader, SkeletonBlock, UnavailableNotice } from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { SeverityBadge } from '@/components/ui/SessionStatusBadge';
import { formatDateTime, formatDurationMs, formatMs } from '@/utils/cn';

export const ReportsPage: React.FC = () => {
  const { sessionId: paramId } = useParams<{ sessionId?: string }>();
  const { sessions } = useKnownSessions();

  const [selectedId, setSelectedId] = useState<string>(
    paramId || sessions.find((s) => s.status === 'COMPLETED')?.sessionId || sessions[0]?.sessionId || ''
  );

  const activeSid = paramId || selectedId;

  const reportQuery = useQuery({
    queryKey: ['report', activeSid],
    queryFn: () => getSessionReport(activeSid),
    enabled: Boolean(activeSid),
    retry: false,
  });

  const report = reportQuery.data;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Consolidated Viva Reports</h1>
          <p className="text-xs text-muted mt-1">
            Dual-domain report separating academic evaluation & proctoring from PS1 AI routing metrics
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={activeSid}
            onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-ink min-w-[240px]"
          >
            <option value="">Select completed session...</option>
            {sessions.map((s) => (
              <option key={s.sessionId} value={s.sessionId}>
                {s.sessionId} — {s.topic} ({s.status})
              </option>
            ))}
          </select>

          {report && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface hover:bg-elevated px-3.5 py-2 text-xs font-medium text-ink"
            >
              <Printer className="w-3.5 h-3.5 text-cyan-300" />
              Print / Save PDF
            </button>
          )}
        </div>
      </div>

      {!activeSid ? (
        <Panel className="p-6">
          <EmptyState
            title="Select a session to view report"
            description="Completed Viva sessions expose consolidated academic and routing reports via GET /api/reports/{sessionId}."
            icon={<FileText className="w-5 h-5" />}
          />
        </Panel>
      ) : reportQuery.isLoading ? (
        <SkeletonBlock className="h-72 w-full" />
      ) : reportQuery.isError || !report ? (
        <UnavailableNotice
          title={`Report unavailable for ${activeSid}`}
          message={extractErrorMessage(reportQuery.error).message}
          onRetry={() => reportQuery.refetch()}
        />
      ) : (
        <div className="space-y-5">
          {/* Summary Header */}
          <Panel className="p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <p className="font-mono text-xs text-cyan-300">{report.reportId} · {report.sessionId}</p>
                <h2 className="text-lg font-semibold text-ink mt-1">{report.vivaResults.topic}</h2>
                <p className="text-xs text-muted mt-0.5">
                  Candidate: <strong className="text-ink">{report.vivaResults.student.name}</strong> ({report.vivaResults.student.studentId}) · Generated {formatDateTime(report.generatedAt)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] uppercase tracking-wider text-muted">Semantic Score Avg</p>
                <p className="text-3xl font-bold text-ink font-mono">
                  {report.vivaResults.overallScore.toFixed(1)}
                </p>
                <p className="text-[11px] text-muted">
                  {report.vivaResults.answeredCount} / {report.vivaResults.questionCount} answered
                </p>
              </div>
            </div>

            <p className="text-xs text-muted">
              <strong className="text-ink">Evaluator Indicator Summary:</strong> {report.vivaResults.evaluatorSummary}
            </p>
          </Panel>

          {/* Communication + Infrastructure Routing Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel className="p-4 space-y-3">
              <SectionHeader title="Communication Fluency Summary" />
              {report.vivaResults.communicationMetrics ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                    <p className="text-[11px] text-muted">Duration</p>
                    <p className="font-mono font-semibold text-ink">
                      {formatDurationMs(report.vivaResults.communicationMetrics.speakingDurationMs)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                    <p className="text-[11px] text-muted">Words / Pace</p>
                    <p className="font-mono font-semibold text-ink">
                      {report.vivaResults.communicationMetrics.wordCount ?? 0} ({report.vivaResults.communicationMetrics.wordsPerMinute ?? 0} WPM)
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                    <p className="text-[11px] text-muted">Fillers / Pauses</p>
                    <p className="font-mono font-semibold text-ink">
                      {report.vivaResults.communicationMetrics.fillerWordCount ?? 0} / {report.vivaResults.communicationMetrics.pauseCount ?? 0}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted">No communication metrics persisted for this session.</p>
              )}
            </Panel>

            <Panel className="p-4 space-y-3">
              <SectionHeader title="PS1 AI Routing Summary" />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                  <p className="text-[11px] text-muted">AI Requests</p>
                  <p className="font-mono font-semibold text-ink">{report.aiRoutingResults.totalAIRequests}</p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                  <p className="text-[11px] text-muted">Local / Cache</p>
                  <p className="font-mono font-semibold text-ink">
                    {report.aiRoutingResults.localExecutions} / {report.aiRoutingResults.cacheHits}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                  <p className="text-[11px] text-muted">Avg Latency</p>
                  <p className="font-mono font-semibold text-ink">{formatMs(report.aiRoutingResults.averageLatencyMs)}</p>
                </div>
                <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                  <p className="text-[11px] text-muted">Peak CPU / RAM</p>
                  <p className="font-mono font-semibold text-ink">
                    {report.aiRoutingResults.peakCPU.toFixed(0)}% / {report.aiRoutingResults.peakRAM.toFixed(0)}%
                  </p>
                </div>
              </div>
            </Panel>
          </div>

          {/* Question-wise answers */}
          <Panel className="p-4 space-y-3">
            <SectionHeader title="Question-Wise Answers & Evaluations" />
            {report.vivaResults.answers.length === 0 ? (
              <p className="text-xs text-muted">No submitted answers recorded.</p>
            ) : (
              <div className="divide-y divide-border text-xs">
                {report.vivaResults.answers.map((ans) => (
                  <div key={ans.answerId} className="py-3 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-muted">{ans.answerId} · {ans.questionId}</span>
                      <Badge variant={(ans.semanticScore ?? 0) >= 70 ? 'emerald' : 'amber'}>
                        Score: {ans.semanticScore?.toFixed(1) ?? '—'}
                      </Badge>
                    </div>
                    <p className="text-ink">{ans.transcript}</p>
                    {ans.feedback && <p className="text-[11px] text-muted">{ans.feedback}</p>}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          {/* Proctoring Evidence */}
          <Panel className="p-4 space-y-3">
            <SectionHeader title={`Proctoring Evidence (${report.vivaResults.proctoringEvents.length})`} />
            {report.vivaResults.proctoringEvents.length === 0 ? (
              <p className="text-xs text-muted">No proctoring events logged.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {report.vivaResults.proctoringEvents.map((ev) => (
                  <div key={ev.eventId} className="rounded-xl border border-border bg-elevated/50 p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-ink">{ev.eventType}</span>
                      <SeverityBadge severity={ev.severity} />
                    </div>
                    <p className="text-[11px] text-muted">{ev.description}</p>
                    {ev.evidenceId && (
                      <div className="h-32 rounded-lg overflow-hidden border border-border bg-black/50">
                        <AuthenticatedEvidenceImage
                          evidenceId={ev.evidenceId}
                          alt={ev.eventType}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          {/* Routing Audit Timeline */}
          <Panel className="p-4 space-y-3">
            <SectionHeader title="Routing Execution Audit Trail" />
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border text-[11px] uppercase text-muted">
                    <th className="py-2 px-2">Request</th>
                    <th className="py-2 px-2">Workload</th>
                    <th className="py-2 px-2">Path</th>
                    <th className="py-2 px-2">Latency</th>
                    <th className="py-2 px-2">Resources</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {report.aiRoutingResults.timeline.map((t) => (
                    <tr key={t.requestId}>
                      <td className="py-2 px-2 font-mono">{t.requestId}</td>
                      <td className="py-2 px-2">{t.workloadType}</td>
                      <td className="py-2 px-2">
                        <PathBadge path={t.selectedPath} />
                      </td>
                      <td className="py-2 px-2 font-mono">{formatMs(t.latencyMs)}</td>
                      <td className="py-2 px-2 font-mono text-muted">
                        {t.cpuUsage !== null ? `${t.cpuUsage.toFixed(0)}% CPU · ${t.ramUsage?.toFixed(0)}% RAM` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}
    </motion.div>
  );
};
