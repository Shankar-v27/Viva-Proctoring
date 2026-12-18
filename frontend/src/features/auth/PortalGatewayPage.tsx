import React from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Cpu, GraduationCap, ShieldCheck, ArrowRight } from 'lucide-react';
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
    <div className="min-h-screen bg-canvas text-ink flex flex-col justify-center items-center px-4 py-12">
      <div className="max-w-3xl w-full space-y-8">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/10 px-3.5 py-1 text-xs font-semibold text-violet-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            AI-ROUTE VIVA · Dual-Portal Platform
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-ink">Select Your Portal</h1>
          <p className="text-sm text-muted max-w-xl mx-auto">
            Management and Student experiences are strictly separated with role-based authentication and local AI proctoring privacy.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-5">
          <Link
            to="/management/login"
            className="group rounded-2xl border border-border bg-surface hover:border-violet-400/50 p-6 transition-all space-y-4"
          >
            <div className="h-11 w-11 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center">
              <Cpu className="w-5 h-5 text-violet-300" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-ink">Management Portal</h2>
              <p className="text-xs text-muted leading-relaxed">
                For Teachers & Administrators: student registration, PDF question banks, AI question generation, live proctoring, and Go AI Router monitoring.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-300 group-hover:translate-x-1 transition-transform">
              Management Login <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </Link>

          <Link
            to="/student/login"
            className="group rounded-2xl border border-border bg-surface hover:border-cyan-400/50 p-6 transition-all space-y-4"
          >
            <div className="h-11 w-11 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
              <GraduationCap className="w-5 h-5 text-cyan-300" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-ink">Student Portal</h2>
              <p className="text-xs text-muted leading-relaxed">
                For Candidates: view assigned Viva sessions, complete camera & identity checks, answer questions with local speech/proctoring, and review results.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 group-hover:translate-x-1 transition-transform">
              Student Login <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </Link>
        </div>
      </div>
    </div>
  );
};
