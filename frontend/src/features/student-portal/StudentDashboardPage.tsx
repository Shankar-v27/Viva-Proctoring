import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarClock, FileCheck2, GraduationCap, Play } from 'lucide-react';
import { getMySessions } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth/AuthContext';
import { Button, EmptyState, PageHeader, Panel } from '@/components/ui/Primitives';
import { SessionStatusBadge } from '@/components/ui/SessionStatusBadge';
import { formatTimestamp } from '@/utils/cn';

export const StudentDashboardPage: React.FC = () => {
  const { user } = useAuth();
  const sessionsQuery = useQuery({
    queryKey: ['student', 'sessions', user?.studentId],
    queryFn: getMySessions,
  });

  const sessions = sessionsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${user?.fullName || user?.username}`}
        description={`Assigned viva examinations for Student ID ${user?.studentId || '—'}. All camera, speech, and follow-up processing executes locally.`}
      />

      {sessionsQuery.isLoading ? (
        <Panel className="p-8 text-center text-sm text-muted">Loading your assigned viva sessions…</Panel>
      ) : sessions.length === 0 ? (
        <Panel className="p-6">
          <EmptyState
            icon={<GraduationCap className="w-5 h-5" />}
            title="No viva sessions assigned yet"
            description="Your instructor will publish and assign your viva examination session here."
          />
        </Panel>
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          {sessions.map((s) => (
            <Panel key={s.sessionId} hover className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-medium text-brand">{s.sessionId}</span>
                  <SessionStatusBadge status={s.status} />
                </div>
                <h2 className="text-base font-semibold text-ink">{s.topic}</h2>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarClock className="w-3.5 h-3.5" />
                    {formatTimestamp(s.createdAt)}
                  </span>
                  <span>{s.questions?.length ?? 0} question(s)</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                {s.status === 'COMPLETED' ? (
                  <Link to={`/student/results?sessionId=${encodeURIComponent(s.sessionId)}`}>
                    <Button variant="secondary" size="sm">
                      <FileCheck2 className="w-3.5 h-3.5 text-state-success" />
                      View Results
                    </Button>
                  </Link>
                ) : s.status !== 'CANCELLED' ? (
                  <Link to={`/student/viva/${encodeURIComponent(s.sessionId)}`}>
                    <Button variant="primary" size="sm">
                      <Play className="w-3.5 h-3.5" />
                      {s.status === 'ACTIVE' ? 'Resume Viva' : 'Start Device Check & Viva'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </Link>
                ) : (
                  <span className="text-xs text-muted">Session cancelled</span>
                )}
              </div>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
};
