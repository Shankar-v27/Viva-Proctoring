import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getSession } from '@/lib/api/endpoints';
import { getKnownSessionIds, registerKnownSessionId, removeKnownSessionId } from '@/lib/sessionRegistry';
import type { VivaSessionResponse } from '@/types/api';

export function useKnownSessions() {
  const [sessionIds, setSessionIds] = useState<string[]>(() => getKnownSessionIds());

  useEffect(() => {
    const sync = () => setSessionIds(getKnownSessionIds());
    window.addEventListener('airoute:sessions-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('airoute:sessions-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const query = useQuery({
    queryKey: ['sessions', 'known', sessionIds],
    queryFn: async (): Promise<VivaSessionResponse[]> => {
      if (sessionIds.length === 0) return [];
      const settled = await Promise.allSettled(sessionIds.map((id) => getSession(id)));
      const valid: VivaSessionResponse[] = [];
      settled.forEach((res, idx) => {
        if (res.status === 'fulfilled') {
          valid.push(res.value);
        } else {
          // Prune 404 session IDs from stale local registry without swallowing backend outage
          const errStatus = (res.reason as { status?: number })?.status;
          if (errStatus === 404) {
            removeKnownSessionId(sessionIds[idx]);
          }
        }
      });
      return valid.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    },
    refetchInterval: 15000,
    retry: false,
  });

  return {
    sessions: query.data ?? [],
    sessionIds,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    attachSession: (id: string) => {
      const next = registerKnownSessionId(id);
      setSessionIds(next);
    },
  };
}
