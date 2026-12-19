import React from 'react';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { cn } from '@/utils/cn';

export const Panel: React.FC<{
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
}> = ({ children, className, hover = false }) => (
  <div
    className={cn(
      'rounded-lg border border-border bg-surface shadow-panel transition-colors',
      hover && 'hover:border-border-strong',
      className
    )}
  >
    {children}
  </div>
);

export const PageHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}> = ({ title, description, actions, badge, className }) => (
  <div className={cn('flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between pb-4 border-b border-border', className)}>
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
        {badge}
      </div>
      {description && <p className="mt-1 text-sm text-muted max-w-2xl">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ title, subtitle, action }) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <div className="min-w-0">
      <h2 className="text-sm font-semibold tracking-tight text-ink">{title}</h2>
      {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export const MetricCard: React.FC<{
  label: string;
  value: React.ReactNode;
  helper?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: 'default' | 'brand' | 'success' | 'warning' | 'critical';
  className?: string;
}> = ({ label, value, helper, icon, tone = 'default', className }) => {
  const valueColor =
    tone === 'brand'
      ? 'text-brand'
      : tone === 'success'
      ? 'text-state-success'
      : tone === 'warning'
      ? 'text-state-warning'
      : tone === 'critical'
      ? 'text-state-critical'
      : 'text-ink';

  return (
    <Panel className={cn('p-4', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted truncate">{label}</span>
        {icon && <span className="text-muted shrink-0">{icon}</span>}
      </div>
      <div className={cn('mt-2 text-2xl font-semibold tracking-tight tabular-nums leading-none', valueColor)}>
        {value}
      </div>
      {helper && <div className="mt-1.5 text-xs text-muted truncate">{helper}</div>}
    </Panel>
  );
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  className,
  type = 'button',
  ...props
}) => {
  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary: 'bg-brand text-white border border-brand hover:bg-brand-hover hover:border-brand-hover shadow-sm',
    secondary: 'bg-surface text-ink border border-border-strong hover:bg-subtle',
    ghost: 'bg-transparent text-ink-secondary border border-transparent hover:bg-subtle hover:text-ink',
    danger: 'bg-state-critical text-white border border-state-critical hover:opacity-95',
  };
  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'h-8 px-2.5 text-xs rounded-md gap-1.5',
    md: 'h-9 px-3.5 text-sm rounded-md gap-2',
  };
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center font-medium transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-teal-700/20',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    />
  );
};

export type BadgeVariant =
  | 'default'
  | 'brand'
  | 'success'
  | 'warning'
  | 'critical'
  | 'neutral'
  // Backward-compatible semantic aliases (mapped cleanly to calm enterprise palette)
  | 'violet'
  | 'cyan'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'blue';

export const Badge: React.FC<{
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}> = ({ children, variant = 'default', className }) => {
  const styles: Record<BadgeVariant, string> = {
    default: 'bg-elevated text-ink-secondary border-border',
    neutral: 'bg-state-neutral-bg text-ink-secondary border-state-neutral-border',
    brand: 'bg-brand-soft text-brand border-brand-border',
    success: 'bg-state-success-bg text-state-success border-state-success-border',
    warning: 'bg-state-warning-bg text-state-warning border-state-warning-border',
    critical: 'bg-state-critical-bg text-state-critical border-state-critical-border',
    // Aliases mapped strictly to our restrained enterprise palette (zero neon/purple identity)
    violet: 'bg-elevated text-ink border-border-strong',
    cyan: 'bg-brand-soft text-brand border-brand-border',
    blue: 'bg-state-neutral-bg text-ink-secondary border-state-neutral-border',
    emerald: 'bg-state-success-bg text-state-success border-state-success-border',
    amber: 'bg-state-warning-bg text-state-warning border-state-warning-border',
    rose: 'bg-state-critical-bg text-state-critical border-state-critical-border',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap',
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
      ? 'bg-state-success'
      : state === 'degraded' || state === 'connecting'
      ? 'bg-state-warning'
      : 'bg-state-critical';

  return (
    <span className="relative flex h-2 w-2 shrink-0">
      {pulse && state === 'online' && (
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-state-success opacity-40" />
      )}
      <span className={cn('relative inline-flex rounded-full h-2 w-2', color)} />
    </span>
  );
};

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('animate-pulse rounded-md bg-elevated', className)} />
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}> = ({ title, description, icon, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-12 px-4">
    <div className="h-10 w-10 rounded-lg border border-border bg-elevated flex items-center justify-center text-muted mb-3">
      {icon || <Inbox className="w-5 h-5" />}
    </div>
    <p className="text-sm font-medium text-ink">{title}</p>
    <p className="text-xs text-muted max-w-sm mt-1 leading-relaxed">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const UnavailableNotice: React.FC<{
  title: string;
  message: string;
  onRetry?: () => void;
}> = ({ title, message, onRetry }) => (
  <div className="rounded-lg border border-state-warning-border bg-state-warning-bg p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
    <div className="flex items-start gap-3">
      <AlertTriangle className="w-4 h-4 text-state-warning shrink-0 mt-0.5" />
      <div>
        <p className="text-xs font-semibold text-state-warning">{title}</p>
        <p className="text-xs text-ink-secondary mt-0.5">{message}</p>
      </div>
    </div>
    {onRetry && (
      <Button variant="secondary" size="sm" onClick={onRetry}>
        <RefreshCw className="w-3.5 h-3.5" />
        Retry
      </Button>
    )}
  </div>
);
