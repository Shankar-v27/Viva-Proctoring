import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deleteSession } from '@/lib/api/endpoints';
import { removeKnownSessionId } from '@/lib/sessionRegistry';
import { useToast } from '@/hooks/useToast';
import { extractErrorMessage } from '@/lib/api/client';

export function useDeleteSession(onDeleted?: (sessionId: string) => void) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  return useMutation({
    mutationFn: (sessionId: string) => deleteSession(sessionId),
    onSuccess: (_, sessionId) => {
      removeKnownSessionId(sessionId);
      queryClient.invalidateQueries({ queryKey: ['sessions', 'known'] });
      queryClient.removeQueries({ queryKey: ['session', sessionId] });
      queryClient.removeQueries({ queryKey: ['answers', sessionId] });
      queryClient.removeQueries({ queryKey: ['proctoring', sessionId] });
      queryClient.removeQueries({ queryKey: ['routing', 'session', sessionId] });
      queryClient.removeQueries({ queryKey: ['report', sessionId] });
      pushToast({
        title: 'Session deleted',
        description: `${sessionId} and its associated records were permanently deleted`,
        variant: 'info',
      });
      onDeleted?.(sessionId);
    },
    onError: (err) => {
      pushToast({
        title: 'Delete failed',
        description: extractErrorMessage(err).message,
        variant: 'error',
      });
    },
  });
}
