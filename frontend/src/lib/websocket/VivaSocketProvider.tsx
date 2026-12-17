import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Client, type IMessage, type StompSubscription } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import { useQueryClient } from '@tanstack/react-query';
import { WS_BASE_URL } from '@/lib/api/client';
import { registerKnownSessionId } from '@/lib/sessionRegistry';
import type { ResourceSnapshot, VivaWebSocketEvent } from '@/types/api';

export type WsConnectionStatus = 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';

interface VivaSocketContextValue {
  status: WsConnectionStatus;
  events: VivaWebSocketEvent[];
  latestResourceUpdate: ResourceSnapshot | null;
  lastError: string | null;
  reconnect: () => void;
  clearEvents: () => void;
  subscribeToSession: (sessionId: string, onEvent?: (evt: VivaWebSocketEvent) => void) => () => void;
}

const VivaSocketContext = createContext<VivaSocketContextValue | null>(null);

const MAX_EVENTS = 200;

function resolveSockJsUrl(): string {
  const useProxy = import.meta.env.VITE_USE_DEV_PROXY !== 'false';
  if (useProxy && typeof window !== 'undefined') {
    return `${window.location.origin}/ws`;
  }
  return `${WS_BASE_URL}/ws`;
}

export const VivaSocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<WsConnectionStatus>('CONNECTING');
  const [events, setEvents] = useState<VivaWebSocketEvent[]>([]);
  const [latestResourceUpdate, setLatestResourceUpdate] = useState<ResourceSnapshot | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const clientRef = useRef<Client | null>(null);
  const sessionListenersRef = useRef<Map<string, Set<(evt: VivaWebSocketEvent) => void>>>(new Map());
  const sessionSubsRef = useRef<Map<string, StompSubscription>>(new Map());

  const handleIncomingEvent = useCallback(
    (evt: VivaWebSocketEvent, source: 'global' | 'session') => {
      if (evt.sessionId) {
        registerKnownSessionId(evt.sessionId);
      }

      if (source === 'global') {
        setEvents((prev) => [evt, ...prev].slice(0, MAX_EVENTS));
      }

      if (evt.eventType === 'RESOURCE_UPDATE' && evt.payload && typeof evt.payload === 'object') {
        setLatestResourceUpdate(evt.payload as ResourceSnapshot);
        queryClient.invalidateQueries({ queryKey: ['resources', 'current'] });
      }

      if (
        evt.eventType === 'ROUTING_DECISION' ||
        evt.eventType === 'CACHE_HIT' ||
        evt.eventType === 'FALLBACK_ACTIVATED' ||
        evt.eventType === 'AI_REQUEST_COMPLETED'
      ) {
        queryClient.invalidateQueries({ queryKey: ['routing', 'live'] });
        if (evt.sessionId) {
          queryClient.invalidateQueries({ queryKey: ['routing', 'session', evt.sessionId] });
          queryClient.invalidateQueries({ queryKey: ['resources', 'session', evt.sessionId] });
        }
      }

      if (evt.eventType === 'PROCTORING_EVENT' && evt.sessionId) {
        queryClient.invalidateQueries({ queryKey: ['proctoring', evt.sessionId] });
      }

      if (
        (evt.eventType === 'TRANSCRIPT_UPDATE' || evt.eventType === 'ANSWER_EVALUATION') &&
        evt.sessionId
      ) {
        queryClient.invalidateQueries({ queryKey: ['answers', evt.sessionId] });
        queryClient.invalidateQueries({ queryKey: ['questions', evt.sessionId] });
      }

      if (evt.eventType === 'VIVA_COMPLETED' && evt.sessionId) {
        queryClient.invalidateQueries({ queryKey: ['session', evt.sessionId] });
        queryClient.invalidateQueries({ queryKey: ['report', evt.sessionId] });
        queryClient.invalidateQueries({ queryKey: ['sessions', 'known'] });
      }

      if (source === 'session' && evt.sessionId) {
        const listeners = sessionListenersRef.current.get(evt.sessionId);
        listeners?.forEach((cb) => cb(evt));
      }
    },
    [queryClient]
  );

  const ensureSessionSubscription = useCallback(
    (sessionId: string) => {
      const client = clientRef.current;
      if (!client?.connected || sessionSubsRef.current.has(sessionId)) return;

      const sub = client.subscribe(`/topic/session/${sessionId}`, (message: IMessage) => {
        try {
          const parsed = JSON.parse(message.body) as VivaWebSocketEvent;
          handleIncomingEvent(parsed, 'session');
        } catch {
          // ignore malformed frame
        }
      });
      sessionSubsRef.current.set(sessionId, sub);
    },
    [handleIncomingEvent]
  );

  const connectClient = useCallback(() => {
    if (clientRef.current) {
      clientRef.current.deactivate();
      clientRef.current = null;
    }
    sessionSubsRef.current.clear();
    setStatus('CONNECTING');

    const client = new Client({
      webSocketFactory: () => new SockJS(resolveSockJsUrl()),
      reconnectDelay: 4000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      onConnect: () => {
        setStatus('CONNECTED');
        setLastError(null);
        client.subscribe('/topic/events', (message: IMessage) => {
          try {
            const parsed = JSON.parse(message.body) as VivaWebSocketEvent;
            handleIncomingEvent(parsed, 'global');
          } catch {
            // ignore malformed frame
          }
        });

        sessionListenersRef.current.forEach((_listeners, sid) => {
          ensureSessionSubscription(sid);
        });
      },
      onDisconnect: () => {
        sessionSubsRef.current.clear();
        setStatus('DISCONNECTED');
      },
      onStompError: (frame) => {
        setStatus('ERROR');
        setLastError(frame.headers['message'] || 'STOMP broker error');
      },
      onWebSocketClose: () => {
        sessionSubsRef.current.clear();
        setStatus((curr) => (curr === 'ERROR' ? 'ERROR' : 'DISCONNECTED'));
      },
      onWebSocketError: () => {
        setStatus('ERROR');
        setLastError('WebSocket connection unavailable');
      },
    });

    client.activate();
    clientRef.current = client;
  }, [ensureSessionSubscription, handleIncomingEvent]);

  useEffect(() => {
    connectClient();
    return () => {
      sessionSubsRef.current.clear();
      clientRef.current?.deactivate();
    };
  }, [connectClient]);

  const subscribeToSession = useCallback(
    (sessionId: string, onEvent?: (evt: VivaWebSocketEvent) => void) => {
      if (!sessionListenersRef.current.has(sessionId)) {
        sessionListenersRef.current.set(sessionId, new Set());
      }
      if (onEvent) {
        sessionListenersRef.current.get(sessionId)?.add(onEvent);
      }
      ensureSessionSubscription(sessionId);

      return () => {
        if (onEvent) {
          sessionListenersRef.current.get(sessionId)?.delete(onEvent);
        }
        const remaining = sessionListenersRef.current.get(sessionId)?.size ?? 0;
        if (remaining === 0) {
          sessionListenersRef.current.delete(sessionId);
          sessionSubsRef.current.get(sessionId)?.unsubscribe();
          sessionSubsRef.current.delete(sessionId);
        }
      };
    },
    [ensureSessionSubscription]
  );

  const value = useMemo<VivaSocketContextValue>(
    () => ({
      status,
      events,
      latestResourceUpdate,
      lastError,
      reconnect: connectClient,
      clearEvents: () => setEvents([]),
      subscribeToSession,
    }),
    [status, events, latestResourceUpdate, lastError, connectClient, subscribeToSession]
  );

  return <VivaSocketContext.Provider value={value}>{children}</VivaSocketContext.Provider>;
};

export function useVivaSocket(): VivaSocketContextValue {
  const ctx = useContext(VivaSocketContext);
  if (!ctx) {
    throw new Error('useVivaSocket must be used within VivaSocketProvider');
  }
  return ctx;
}
