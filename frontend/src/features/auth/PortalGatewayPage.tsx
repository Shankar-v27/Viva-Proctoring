import React from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowRight, Cpu, GraduationCap, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';

export const PortalGatewayPage: React.FC = () => {
  const { isAuthenticated, isManagement, isStudent } = useAuth();

  if (isAuthenticated && isManagement) {
    return <Navigate to="/management/dashboard" replace />;
  }
  if (isAuthenticated && isStudent) {
    return <Navigate to="/student/dashboard" replace />;
  }

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      <header className="h-[60px] border-b border-border bg-surface px-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-md bg-brand text-white flex items-center justify-center">
            <Cpu className="w-4 h-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-ink">AI-ROUTE VIVA</span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
          <Lock className="w-3.5 h-3.5 text-brand" />
          Local-first · Privacy-verified
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-3xl space-y-8">
          <div className="space-y-2.5 text-center sm:text-left">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-brand-border bg-brand-soft px-3 py-1 text-xs font-medium text-brand">
              <ShieldCheck className="w-3.5 h-3.5" />
              Enterprise Viva & AI Infrastructure
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink">
              Choose your workspace
            </h1>
            <p className="text-sm text-muted max-w-xl">
              Separate role-authenticated portals for institutional staff and examination candidates, backed by local AI inference and resource-aware routing.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <Link
              to="/management/login"
              className="group rounded-lg border border-border bg-surface hover:border-brand p-6 shadow-panel transition-colors flex flex-col justify-between gap-6"
            >
              <div className="space-y-3">
                <div className="h-10 w-10 rounded-md bg-brand-soft border border-brand-border text-brand flex items-center justify-center">
                  <Cpu className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-ink">Management Portal</h2>
                  <p className="text-sm text-muted leading-relaxed">
                    For Teachers &amp; Administrators: student registry, question banks, viva scheduling, live proctoring, and AIFEC router monitoring.
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-brand">
                Management Login
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>

            <Link
              to="/student/login"
              className="group rounded-lg border border-border bg-surface hover:border-brand p-6 shadow-panel transition-colors flex flex-col justify-between gap-6"
            >
              <div className="space-y-3">
                <div className="h-10 w-10 rounded-md bg-elevated border border-border-strong text-ink flex items-center justify-center">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-ink">Student Portal</h2>
                  <p className="text-sm text-muted leading-relaxed">
                    For Candidates: view assigned viva examinations, verify identity locally, submit spoken answers, and inspect evaluation feedback.
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-ink group-hover:text-brand transition-colors">
                Student Login
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
};
