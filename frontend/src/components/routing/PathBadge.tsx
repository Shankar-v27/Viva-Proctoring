import React from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/Primitives';
import type { ExecutionPath } from '@/types/api';

const PATH_CONFIG: Record<ExecutionPath, { label: string; variant: BadgeVariant }> = {
  HIGHER_CAPABILITY_LOCAL: { label: 'Higher Capability Local', variant: 'brand' },
  LIGHTWEIGHT_LOCAL: { label: 'Lightweight Local', variant: 'neutral' },
  LOCAL_MODEL: { label: 'Local AI Libraries', variant: 'brand' },
  CLOUD_API: { label: 'Cloud API (Groq)', variant: 'warning' },
  CACHE: { label: 'LRU Cache Hit', variant: 'success' },
  SIMULATED_CLOUD: { label: 'Simulated Cloud', variant: 'neutral' },
  OFFLINE_FALLBACK: { label: 'Offline Fallback', variant: 'warning' },
};

export const PathBadge: React.FC<{ path?: ExecutionPath | string | null }> = ({ path }) => {
  if (!path) return <Badge variant="neutral">UNROUTED</Badge>;
  const cfg = PATH_CONFIG[path as ExecutionPath];
  if (!cfg) return <Badge variant="neutral">{path}</Badge>;
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
};
