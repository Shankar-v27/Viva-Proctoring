import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarClock, FileCheck2, GraduationCap, Play } from 'lucide-react';
import { getMySessions } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth/AuthContext';
import { EmptyState, Panel } from '@/components/ui/Primitives';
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
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">
          Welcome, {user?.fullName || user?.username}
        </h1>
        <p className="text-xs text-muted mt-1">
          Assigned Viva examinations for Student ID {user?.studentId || '—'}. All camera, speech, and follow-up processing runs locally.
        </p>
      </div>

      {sessionsQuery.isLoading ? (
        <Panel className="p-8 text-center text-xs text-muted">Loading your assigned Viva sessions...</Panel>
      ) : sessions.length === 0 ? (
        <EmptyState
          icon={<GraduationCap className="w-6 h-6" />}
          title="No Viva sessions assigned yet"
          description="Your teacher will publish and assign your Viva examination session here."
        />
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {sessions.map((s) => (
            <Panel key={s.sessionId} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-cyan-300">{s.sessionId}</span>
                  <SessionStatusBadge status={s.status} />
                </div>
                <h2 className="text-base font-bold text-ink">{s.topic}</h2>
                <div className="flex items-center gap-4 text-xs text-muted">
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock className="w-3.5 h-3.5" />
                    {formatTimestamp(s.createdAt)}
                  </span>
                  <span>{s.questions?.length ?? 0} question(s)</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                {s.status === 'COMPLETED' ? (
                  <Link
                    to={`/student/results?sessionId=${encodeURIComponent(s.sessionId)}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/80 hover:bg-emerald-600 text-white px-4 py-2 text-xs font-semibold transition-colors"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    View Results
                  </Link>
                ) : s.status !== 'CANCELLED' ? (
                  <Link
                    to={`/student/viva/${encodeURIComponent(s.sessionId)}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white px-4 py-2 text-xs font-semibold transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {s.status === 'ACTIVE' ? 'Resume Viva' : 'Start Device Check & Viva'}
                    <ArrowRight className="w-3.5 h-3.5" />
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
