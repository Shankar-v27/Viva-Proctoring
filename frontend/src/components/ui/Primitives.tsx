import React from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { cn } from '@/utils/cn';

export const Panel: React.FC<{
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
}> = ({ children, className, hover = false }) => (
  <motion.div
    whileHover={hover ? { y: -2, transition: { duration: 0.16 } } : undefined}
    className={cn(
      'rounded-xl border border-border bg-surface/95 shadow-panel transition-colors',
      hover && 'hover:border-slate-500/35',
      className
    )}
  >
    {children}
  </motion.div>
);

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ title, subtitle, action }) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h2 className="text-sm font-semibold tracking-tight text-ink">{title}</h2>
      {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
    </div>
    {action}
  </div>
);

export const Badge: React.FC<{
  children: React.ReactNode;
  variant?: 'default' | 'violet' | 'cyan' | 'emerald' | 'amber' | 'rose' | 'blue';
  className?: string;
}> = ({ children, variant = 'default', className }) => {
  const styles: Record<NonNullable<typeof variant>, string> = {
    default: 'bg-subtle text-muted border-border',
    violet: 'bg-violet-500/12 text-violet-300 border-violet-500/25',
    cyan: 'bg-cyan-500/12 text-cyan-300 border-cyan-500/25',
    emerald: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25',
    amber: 'bg-amber-500/12 text-amber-300 border-amber-500/25',
    rose: 'bg-rose-500/12 text-rose-300 border-rose-500/25',
    blue: 'bg-blue-500/12 text-blue-300 border-blue-500/25',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium',
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  );
};

export const StatusDot: React.FC<{
  state: 'online' | 'degraded' | 'offline' | 'connecting';
  pulse?: boolean;
}> = ({ state, pulse = false }) => {
  const color =
    state === 'online'
      ? 'bg-emerald-400'
      : state === 'degraded' || state === 'connecting'
      ? 'bg-amber-400'
      : 'bg-rose-400';

  return (
    <span className="relative flex h-2 w-2 shrink-0">
      {pulse && state === 'online' && (
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
      )}
      <span className={cn('relative inline-flex rounded-full h-2 w-2', color)} />
    </span>
  );
};

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('animate-pulse rounded-lg bg-subtle', className)} />
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}> = ({ title, description, icon, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-10 px-4">
    <div className="h-10 w-10 rounded-xl border border-border bg-elevated flex items-center justify-center text-muted mb-3">
      {icon || <Inbox className="w-5 h-5" />}
    </div>
    <p className="text-sm font-medium text-ink">{title}</p>
    <p className="text-xs text-muted max-w-sm mt-1">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const UnavailableNotice: React.FC<{
  title: string;
  message: string;
  onRetry?: () => void;
}> = ({ title, message, onRetry }) => (
  <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 flex items-start justify-between gap-4">
    <div className="flex items-start gap-3">
      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
      <div>
        <p className="text-xs font-semibold text-amber-200">{title}</p>
        <p className="text-xs text-muted mt-0.5">{message}</p>
      </div>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-elevated px-2.5 py-1 text-xs font-medium text-ink hover:bg-subtle transition-colors shrink-0"
      >
        <RefreshCw className="w-3 h-3" />
        Retry
      </button>
    )}
  </div>
);
