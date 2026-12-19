import React, { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Award, CheckCircle2, FileText, Printer, ShieldAlert, ShieldCheck } from 'lucide-react';
import { getSession, getSessionReport } from '@/lib/api/endpoints';
import { AuthenticatedEvidenceImage } from '@/components/ui/AuthenticatedEvidenceMedia';
import { useKnownSessions } from '@/hooks/useKnownSessions';
import { extractErrorMessage } from '@/lib/api/client';
import { Badge, EmptyState, Panel, SectionHeader, SkeletonBlock, UnavailableNotice } from '@/components/ui/Primitives';
import { PathBadge } from '@/components/routing/PathBadge';
import { SeverityBadge } from '@/components/ui/SessionStatusBadge';
import { formatDateTime, formatDurationMs, formatMs } from '@/utils/cn';
import type { VivaQuestionResponse } from '@/types/api';

function resolveStanding(score: number): { label: string; variant: 'emerald' | 'cyan' | 'amber' | 'rose' } {
  if (score >= 85) return { label: 'Distinction', variant: 'emerald' };
  if (score >= 70) return { label: 'First Class', variant: 'cyan' };
  if (score >= 50) return { label: 'Pass', variant: 'amber' };
  return { label: 'Needs Improvement', variant: 'rose' };
}

export const ReportsPage: React.FC = () => {
  const { sessionId: paramId } = useParams<{ sessionId?: string }>();
  const { sessions } = useKnownSessions();

  const [selectedId, setSelectedId] = useState<string>(
    paramId || sessions.find((s) => s.status === 'COMPLETED')?.sessionId || sessions[0]?.sessionId || ''
  );
  const [includeRoutingInPdf, setIncludeRoutingInPdf] = useState(false);

  const activeSid = paramId || selectedId;

  const reportQuery = useQuery({
    queryKey: ['report', activeSid],
    queryFn: () => getSessionReport(activeSid),
    enabled: Boolean(activeSid),
    retry: false,
  });

  const sessionQuery = useQuery({
    queryKey: ['session', activeSid],
    queryFn: () => getSession(activeSid),
    enabled: Boolean(activeSid),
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

  const proctoringSummary = useMemo(() => {
    const all = report?.vivaResults.proctoringEvents ?? [];
    const flagged = all.filter(
      (ev) =>
        ev.severity === 'WARNING' ||
        ev.severity === 'CRITICAL' ||
        ev.eventType === 'MULTIPLE_FACE' ||
        ev.eventType === 'FACE_OCCLUDED' ||
        ev.eventType === 'LOOKING_AWAY' ||
        ev.eventType === 'UNAUTHORIZED_OBJECT' ||
        ev.eventType === 'TAB_SWITCH' ||
        ev.eventType === 'FULLSCREEN_EXIT' ||
        ev.eventType === 'FACE_ABSENT' ||
        ev.eventType === 'IDENTITY_FAILED'
    );
    const unresolvedCount = flagged.filter(
      (ev) => !ev.resolutionStatus || ev.resolutionStatus === 'OPEN' || ev.resolutionStatus === 'ACKNOWLEDGED'
    ).length;
    const identityVerified = all.some((ev) => ev.eventType === 'IDENTITY_VERIFIED');
    const identityFailed = all.some((ev) => ev.eventType === 'IDENTITY_FAILED');

    const countOf = (t: string) => all.filter((ev) => ev.eventType === t).length;
    const verdict =
      flagged.length === 0
        ? { label: 'CLEAN', variant: 'emerald' as const }
        : unresolvedCount === 0
          ? { label: 'REVIEWED / RESOLVED', variant: 'cyan' as const }
          : { label: 'FLAGGED FOR REVIEW', variant: 'amber' as const };

    return {
      flagged,
      unresolvedCount,
      identityStatus: identityVerified ? 'Verified' : identityFailed ? 'Failed' : 'Not Recorded',
      faceAbsentCount: countOf('FACE_ABSENT'),
      faceOccludedCount: countOf('FACE_OCCLUDED'),
      lookingAwayCount: countOf('LOOKING_AWAY'),
      multiFaceCount: countOf('MULTIPLE_FACE'),
      objectCount: countOf('UNAUTHORIZED_OBJECT'),
      tabSwitchCount: countOf('TAB_SWITCH') + countOf('FULLSCREEN_EXIT'),
      verdict,
    };
  }, [report?.vivaResults.proctoringEvents]);

  const examDurationMs = useMemo(() => {
    if (!report?.vivaResults.startedAt || !report?.vivaResults.endedAt) return null;
    const diff = new Date(report.vivaResults.endedAt).getTime() - new Date(report.vivaResults.startedAt).getTime();
    return diff > 0 ? diff : null;
  }, [report?.vivaResults.startedAt, report?.vivaResults.endedAt]);

  const standing = report ? resolveStanding(report.vivaResults.overallScore) : null;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Consolidated Viva Reports</h1>
          <p className="text-xs text-muted mt-1">
            Official academic evaluation & integrity PDF report (PS1 routing telemetry excluded from PDF unless opted in)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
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
            <>
              <label className="inline-flex items-center gap-1.5 text-xs text-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeRoutingInPdf}
                  onChange={(e) => setIncludeRoutingInPdf(e.target.checked)}
                  className="rounded border-border"
                />
                Include PS1 Routing Appendix in PDF
              </label>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand hover:bg-brand-hover px-3.5 py-2 text-xs font-medium text-white"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / Save PDF
              </button>
            </>
          )}
        </div>
      </div>

      {!activeSid ? (
        <Panel className="p-6">
          <EmptyState
            title="Select a session to view report"
            description="Completed Viva sessions expose consolidated academic and integrity reports via GET /api/reports/{sessionId}."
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
          {/* Formal Print Banner */}
          <div className="print-only border-b-2 border-slate-300 pb-3 mb-2">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                  AI-ROUTE VIVA · Local Examination & Proctoring System
                </p>
                <h1 className="text-xl font-bold text-slate-900">Viva Examination Assessment Report</h1>
              </div>
              <div className="text-right text-[11px] text-slate-600 font-mono">
                <p>{report.reportId}</p>
                <p>{formatDateTime(report.generatedAt)}</p>
              </div>
            </div>
          </div>

          {/* Candidate, Academic Score & Integrity Header */}
          <Panel className="p-5 space-y-4 print-avoid-break">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-brand">
                    {report.reportId} · {report.sessionId}
                  </span>
                  <Badge variant={proctoringSummary.verdict.variant}>
                    {proctoringSummary.verdict.label === 'CLEAN' ? (
                      <ShieldCheck className="w-3 h-3" />
                    ) : (
                      <ShieldAlert className="w-3 h-3" />
                    )}
                    Integrity: {proctoringSummary.verdict.label}
                  </Badge>
                  {standing && (
                    <Badge variant={standing.variant}>
                      <Award className="w-3 h-3" />
                      {standing.label}
                    </Badge>
                  )}
                </div>
                <h2 className="text-lg font-semibold text-ink">{report.vivaResults.topic}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-muted pt-1">
                  <p>
                    Candidate: <strong className="text-ink">{report.vivaResults.student.name}</strong> ({report.vivaResults.student.studentId})
                  </p>
                  <p>
                    Department: <strong className="text-ink">{report.vivaResults.student.department || '—'}</strong>
                  </p>
                  <p>
                    Identity Check: <strong className="text-ink">{proctoringSummary.identityStatus}</strong>
                  </p>
                  <p>
                    Duration:{' '}
                    <strong className="text-ink">
                      {examDurationMs != null ? formatDurationMs(examDurationMs) : report.vivaResults.sessionStatus}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="text-right rounded-xl border border-border bg-elevated/50 px-4 py-3">
                <p className="text-[11px] uppercase tracking-wider text-muted">Overall Viva Score</p>
                <p className="text-3xl font-bold text-ink font-mono">
                  {report.vivaResults.overallScore.toFixed(1)}%
                </p>
                <p className="text-[11px] text-muted">
                  {report.vivaResults.answeredCount} / {report.vivaResults.questionCount} questions answered
                </p>
              </div>
            </div>

            <p className="text-xs text-muted">
              <strong className="text-ink">Evaluator Summary:</strong> {report.vivaResults.evaluatorSummary}
            </p>
          </Panel>

          {/* Communication Fluency Summary (Always in Academic PDF) + PS1 Routing (Opt-in for PDF) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel className="p-4 space-y-3 print-avoid-break">
              <SectionHeader title="Communication & Fluency Assessment" />
              {report.vivaResults.communicationMetrics ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                    <p className="text-[11px] text-muted">Speaking Duration</p>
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

            <Panel className={`p-4 space-y-3 print-avoid-break ${includeRoutingInPdf ? '' : 'no-print'}`}>
              <SectionHeader title="PS1 AI Routing Summary (Infrastructure)" />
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

          {/* Question-Wise Answers & Evaluations (with actual Question Text) */}
          <Panel className="p-4 space-y-3">
            <SectionHeader title="Question-Wise Answers & Evaluations" />
            {report.vivaResults.answers.length === 0 ? (
              <p className="text-xs text-muted">No submitted answers recorded.</p>
            ) : (
              <div className="divide-y divide-border text-xs">
                {report.vivaResults.answers.map((ans, idx) => {
                  const qMeta = questionMap[ans.questionId];
                  return (
                    <div key={ans.answerId} className="py-3.5 space-y-1.5 print-avoid-break">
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
                          <CheckCircle2 className="w-3 h-3" />
                          Score: {ans.semanticScore?.toFixed(1) ?? '—'}%
                        </Badge>
                      </div>
                      {qMeta?.questionText && (
                        <p className="font-medium text-ink">{qMeta.questionText}</p>
                      )}
                      <p className="text-ink">
                        <span className="text-muted font-medium">Candidate Answer:</span> {ans.transcript}
                      </p>
                      {ans.evaluation && (
                        <p className="text-[11px] text-muted">
                          <span className="font-medium text-ink">Evaluation:</span> {ans.evaluation}
                        </p>
                      )}
                      {ans.feedback && (
                        <p className="text-[11px] text-muted">
                          <span className="font-medium text-ink">Feedback:</span> {ans.feedback}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          {/* Concise Proctoring & Integrity Summary + Flagged Incidents Only */}
          <Panel className="p-4 space-y-3">
            <SectionHeader
              title={`Proctoring & Integrity Summary (${proctoringSummary.flagged.length} flagged incident${proctoringSummary.flagged.length === 1 ? '' : 's'})`}
              subtitle="Routine frame checks excluded; only flagged incidents and resolution statuses are listed"
            />
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs print-avoid-break">
              <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                <p className="text-[11px] text-muted">Identity Check</p>
                <p className="font-semibold text-ink">{proctoringSummary.identityStatus}</p>
              </div>
              <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                <p className="text-[11px] text-muted">Face Absent</p>
                <p className="font-mono font-semibold text-ink">{proctoringSummary.faceAbsentCount}</p>
              </div>
              <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                <p className="text-[11px] text-muted">Face Hidden / Looking Away</p>
                <p className="font-mono font-semibold text-ink">
                  {proctoringSummary.faceOccludedCount} / {proctoringSummary.lookingAwayCount}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                <p className="text-[11px] text-muted">Multiple Faces</p>
                <p className="font-mono font-semibold text-ink">{proctoringSummary.multiFaceCount}</p>
              </div>
              <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                <p className="text-[11px] text-muted">Prohibited Objects</p>
                <p className="font-mono font-semibold text-ink">{proctoringSummary.objectCount}</p>
              </div>
              <div className="rounded-lg border border-border bg-elevated/60 p-2.5">
                <p className="text-[11px] text-muted">Tab / Fullscreen Exits</p>
                <p className="font-mono font-semibold text-ink">{proctoringSummary.tabSwitchCount}</p>
              </div>
            </div>

            {proctoringSummary.flagged.length === 0 ? (
              <p className="text-xs text-muted">
                No proctoring warnings or integrity violations recorded during this session.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                {proctoringSummary.flagged.map((ev) => (
                  <div
                    key={ev.eventId}
                    className="rounded-xl border border-border bg-elevated/50 p-3 space-y-2 text-xs print-avoid-break"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{ev.eventType}</span>
                      <div className="flex items-center gap-1">
                        {ev.resolutionStatus && (
                          <Badge variant={ev.resolutionStatus === 'RESOLVED' ? 'emerald' : 'default'}>
                            {ev.resolutionStatus}
                          </Badge>
                        )}
                        <SeverityBadge severity={ev.severity} />
                      </div>
                    </div>
                    <p className="text-[11px] text-muted">{ev.description}</p>
                    <p className="text-[10px] font-mono text-muted">{formatDateTime(ev.timestamp)}</p>
                    {ev.evidenceId && (
                      <div className="h-28 rounded-lg overflow-hidden border border-border bg-black/50">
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

          {/* Optional PS1 Routing Audit Trail (Hidden from PDF unless checked) */}
          <Panel className={`p-4 space-y-3 ${includeRoutingInPdf ? '' : 'no-print'}`}>
            <SectionHeader title="PS1 Routing Execution Audit Trail" />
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

          {/* Official Examiner Sign-Off Footer for PDF Print */}
          <div className="print-only border-t border-slate-300 pt-4 mt-6 print-avoid-break text-xs text-slate-700">
            <div className="grid grid-cols-2 gap-8">
              <div>
                <p className="font-semibold text-slate-900 mb-6">Examiner Remarks & Final Verification</p>
                <div className="border-b border-slate-400 h-6" />
              </div>
              <div className="text-right">
                <p className="font-semibold text-slate-900 mb-6">Authorized Examiner Signature</p>
                <div className="border-b border-slate-400 h-6 ml-auto w-56" />
                <p className="text-[10px] text-slate-500 mt-1">
                  Generated by AI-ROUTE VIVA · {formatDateTime(report.generatedAt)}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};
