import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AlertCircle, Cpu, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { extractErrorMessage } from '@/lib/api/client';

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
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-7 shadow-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-violet-500/25 via-cyan-500/15 to-blue-500/25 border border-violet-400/30 flex items-center justify-center">
            <Cpu className="w-5 h-5 text-violet-300" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">AI-ROUTE VIVA</p>
            <h1 className="text-xl font-bold text-ink">Management Portal Login</h1>
          </div>
        </div>

        <p className="text-xs text-muted leading-relaxed">
          Authorized access for <span className="text-ink font-medium">ADMIN</span> and{' '}
          <span className="text-ink font-medium">TEACHER</span> roles to manage question banks, viva sessions,
          live proctoring, and the Go AI Router.
        </p>

        {error && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="mgmt-username" className="text-xs font-medium text-ink">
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
              className="w-full rounded-xl border border-border bg-elevated px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-violet-400/60"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mgmt-password" className="text-xs font-medium text-ink">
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
              className="w-full rounded-xl border border-border bg-elevated px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-violet-400/60"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white font-semibold text-sm py-2.5 transition-colors flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4" />
            {submitting ? 'Signing in...' : 'Sign In to Management Portal'}
          </button>
        </form>

        <div className="rounded-xl border border-border bg-elevated/60 p-3 space-y-2">
          <p className="text-[11px] font-semibold text-muted uppercase tracking-wider">Local Demo Accounts</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setUsername('teacher');
                setPassword('Teacher@123');
              }}
              className="rounded-lg border border-border bg-surface hover:bg-subtle px-2.5 py-1.5 text-[11px] text-ink text-left transition-colors"
            >
              <span className="font-semibold block">TEACHER</span>
              <span className="text-muted">teacher / Teacher@123</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setUsername('admin');
                setPassword('Admin@123');
              }}
              className="rounded-lg border border-border bg-surface hover:bg-subtle px-2.5 py-1.5 text-[11px] text-ink text-left transition-colors"
            >
              <span className="font-semibold block">ADMIN</span>
              <span className="text-muted">admin / Admin@123</span>
            </button>
          </div>
        </div>

        <div className="pt-2 border-t border-border flex items-center justify-between text-xs">
          <span className="text-muted flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            Role-Protected Portal
          </span>
          <Link to="/student/login" className="text-cyan-300 hover:text-cyan-200 font-medium flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5" />
            Student Login
          </Link>
        </div>
      </div>
    </div>
  );
};
