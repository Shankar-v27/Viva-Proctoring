import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Cpu, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { extractErrorMessage } from '@/lib/api/client';
import { Button } from '@/components/ui/Primitives';

export const ManagementLoginPage: React.FC = () => {
  const { isAuthenticated, isManagement, isStudent, loginManagement } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated && isManagement) {
    return <Navigate to="/management/dashboard" replace />;
  }
  if (isAuthenticated && isStudent) {
    return <Navigate to="/student/dashboard" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await loginManagement({ username: username.trim(), password });
      navigate('/management/dashboard', { replace: true });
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
              <Cpu className="w-5 h-5" />
            </div>
            <div className="leading-tight">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-brand">AI-ROUTE VIVA</p>
              <h1 className="text-lg font-semibold text-ink">Management Portal Login</h1>
            </div>
          </div>

          <p className="text-xs text-muted leading-relaxed">
            Authorized sign-in for <span className="font-medium text-ink">ADMIN</span> and{' '}
            <span className="font-medium text-ink">TEACHER</span> accounts to manage sessions, question banks, live monitoring, and AI routing.
          </p>

          {error && (
            <div className="rounded-md border border-state-critical-border bg-state-critical-bg px-3 py-2.5 text-xs text-state-critical flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="mgmt-username" className="ui-label">
                Staff Username or Email
              </label>
              <input
                id="mgmt-username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. teacher or admin"
                className="ui-input"
              />
            </div>

            <div>
              <label htmlFor="mgmt-password" className="ui-label">
                Password
              </label>
              <input
                id="mgmt-password"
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
              {submitting ? 'Signing in…' : 'Sign In to Management Portal'}
            </Button>
          </form>

          <div className="rounded-md border border-border bg-elevated/60 p-3 space-y-2">
            <p className="text-[11px] font-semibold text-muted uppercase tracking-wider">Local Demo Accounts</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setUsername('teacher');
                  setPassword('Teacher@123');
                }}
                className="rounded-md border border-border bg-surface hover:border-brand px-2.5 py-1.5 text-left transition-colors"
              >
                <span className="text-[11px] font-semibold text-ink block">TEACHER</span>
                <span className="text-[11px] text-muted font-mono">teacher</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setUsername('admin');
                  setPassword('Admin@123');
                }}
                className="rounded-md border border-border bg-surface hover:border-brand px-2.5 py-1.5 text-left transition-colors"
              >
                <span className="text-[11px] font-semibold text-ink block">ADMIN</span>
                <span className="text-[11px] text-muted font-mono">admin</span>
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-border flex items-center justify-between text-xs">
            <span className="text-muted inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-state-success" />
              Role-Protected
            </span>
            <Link to="/student/login" className="text-brand hover:text-brand-hover font-medium inline-flex items-center gap-1">
              <UserCheck className="w-3.5 h-3.5" />
              Student Login
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
