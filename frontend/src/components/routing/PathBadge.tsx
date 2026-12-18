import React from 'react';
import { Badge } from '@/components/ui/Primitives';
import type { ExecutionPath } from '@/types/api';

const PATH_CONFIG: Record<
  ExecutionPath,
  { label: string; variant: 'violet' | 'cyan' | 'emerald' | 'blue' | 'amber' }
> = {
  HIGHER_CAPABILITY_LOCAL: { label: 'Higher Capability Local', variant: 'violet' },
  LIGHTWEIGHT_LOCAL: { label: 'Lightweight Local', variant: 'cyan' },
  LOCAL_MODEL: { label: 'Local Model (Ollama)', variant: 'violet' },
  CLOUD_API: { label: 'Cloud API (Q-Gen)', variant: 'blue' },
  CACHE: { label: 'LRU Cache Hit', variant: 'emerald' },
  SIMULATED_CLOUD: { label: 'Simulated Cloud', variant: 'blue' },
  OFFLINE_FALLBACK: { label: 'Offline Fallback', variant: 'amber' },
};

export const PathBadge: React.FC<{ path?: ExecutionPath | string | null }> = ({ path }) => {
  if (!path) return <Badge>UNROUTED</Badge>;
  const cfg = PATH_CONFIG[path as ExecutionPath];
  if (!cfg) return <Badge>{path}</Badge>;
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
};
