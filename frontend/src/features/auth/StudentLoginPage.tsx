import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AlertCircle, GraduationCap, Lock, Shield, UserCog } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { extractErrorMessage } from '@/lib/api/client';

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
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-7 shadow-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-cyan-500/25 via-emerald-500/15 to-blue-500/25 border border-cyan-400/30 flex items-center justify-center">
            <GraduationCap className="w-5 h-5 text-cyan-300" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">AI-ROUTE VIVA</p>
            <h1 className="text-xl font-bold text-ink">Student Examination Login</h1>
          </div>
        </div>

        <p className="text-xs text-muted leading-relaxed">
          Sign in with your assigned <span className="text-ink font-medium">Student ID</span> and password to view
          scheduled Viva examinations, run device checks, and view your results.
        </p>

        {error && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="stu-username" className="text-xs font-medium text-ink">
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
              className="w-full rounded-xl border border-border bg-elevated px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-cyan-400/60"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="stu-password" className="text-xs font-medium text-ink">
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
              className="w-full rounded-xl border border-border bg-elevated px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-cyan-400/60"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white font-semibold text-sm py-2.5 transition-colors flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4" />
            {submitting ? 'Verifying...' : 'Sign In to Student Portal'}
          </button>
        </form>

        <div className="rounded-xl border border-border bg-elevated/60 p-3 space-y-2">
          <p className="text-[11px] font-semibold text-muted uppercase tracking-wider">Local Demo Student</p>
          <button
            type="button"
            onClick={() => {
              setUsername('STU-101');
              setPassword('Student@123');
            }}
            className="w-full rounded-lg border border-border bg-surface hover:bg-subtle px-3 py-1.5 text-[11px] text-ink text-left transition-colors"
          >
            <span className="font-semibold">STU-101</span>
            <span className="text-muted ml-2">STU-101 / Student@123</span>
          </button>
        </div>

        <div className="pt-2 border-t border-border flex items-center justify-between text-xs">
          <span className="text-muted flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-cyan-400" />
            Local Privacy-Preserving Viva
          </span>
          <Link to="/management/login" className="text-violet-300 hover:text-violet-200 font-medium flex items-center gap-1">
            <UserCog className="w-3.5 h-3.5" />
            Management Login
          </Link>
        </div>
      </div>
    </div>
  );
};
