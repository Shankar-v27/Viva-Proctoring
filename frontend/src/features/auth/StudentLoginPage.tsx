import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, GraduationCap, Lock, Shield, UserCog } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { extractErrorMessage } from '@/lib/api/client';
import { Button } from '@/components/ui/Primitives';

export const StudentLoginPage: React.FC = () => {
  const { isAuthenticated, isManagement, isStudent, loginStudent } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated && isStudent) {
    return <Navigate to="/student/dashboard" replace />;
  }
  if (isAuthenticated && isManagement) {
    return <Navigate to="/management/dashboard" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await loginStudent({ username: username.trim(), password });
      navigate('/student/dashboard', { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-[420px] space-y-5">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to portal selection
        </Link>

        <div className="rounded-lg border border-border bg-surface p-6 sm:p-7 shadow-card space-y-6">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-md bg-brand text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="leading-tight">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-brand">AI-ROUTE VIVA</p>
              <h1 className="text-lg font-semibold text-ink">Student Login</h1>
            </div>
          </div>

          <p className="text-xs text-muted leading-relaxed">
            Sign in with your assigned <span className="font-medium text-ink">Student ID</span> and password to access scheduled viva examinations and review results.
          </p>

          {error && (
            <div className="rounded-md border border-state-critical-border bg-state-critical-bg px-3 py-2.5 text-xs text-state-critical flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="stu-username" className="ui-label">
                Student ID or Username
              </label>
              <input
                id="stu-username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. STU-101"
                className="ui-input"
              />
            </div>

            <div>
              <label htmlFor="stu-password" className="ui-label">
                Password
              </label>
              <input
                id="stu-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="ui-input"
              />
            </div>

            <Button type="submit" variant="primary" disabled={submitting} className="w-full">
              <Lock className="w-4 h-4" />
              {submitting ? 'Verifying…' : 'Sign In to Student Portal'}
            </Button>
          </form>

          <div className="rounded-md border border-border bg-elevated/60 p-3 space-y-2">
            <p className="text-[11px] font-semibold text-muted uppercase tracking-wider">Local Demo Student</p>
            <button
              type="button"
              onClick={() => {
                setUsername('STU-101');
                setPassword('Student@123');
              }}
              className="w-full rounded-md border border-border bg-surface hover:border-brand px-3 py-1.5 text-left transition-colors flex items-center justify-between"
            >
              <span className="text-xs font-semibold text-ink">STU-101</span>
              <span className="text-[11px] text-muted font-mono">Student@123</span>
            </button>
          </div>

          <div className="pt-3 border-t border-border flex items-center justify-between text-xs">
            <span className="text-muted inline-flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-state-success" />
              Local Privacy-First Exam
            </span>
            <Link to="/management/login" className="text-brand hover:text-brand-hover font-medium inline-flex items-center gap-1">
              <UserCog className="w-3.5 h-3.5" />
              Management Login
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
