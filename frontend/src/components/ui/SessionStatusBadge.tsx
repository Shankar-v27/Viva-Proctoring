import React from 'react';
import { Badge } from '@/components/ui/Primitives';
import type { EventSeverity, SessionStatus } from '@/types/api';

export const SessionStatusBadge: React.FC<{ status?: SessionStatus | string | null }> = ({ status }) => {
  switch (status) {
    case 'ACTIVE':
      return (
        <Badge variant="emerald">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
          ACTIVE
        </Badge>
      );
    case 'CREATED':
      return <Badge variant="blue">CREATED</Badge>;
    case 'COMPLETED':
      return <Badge variant="violet">COMPLETED</Badge>;
    case 'CANCELLED':
      return <Badge variant="rose">CANCELLED</Badge>;
    default:
      return <Badge>{status || 'UNKNOWN'}</Badge>;
  }
};

export const SeverityBadge: React.FC<{ severity?: EventSeverity | string | null }> = ({ severity }) => {
  switch (severity) {
    case 'CRITICAL':
      return <Badge variant="rose">CRITICAL</Badge>;
    case 'WARNING':
      return <Badge variant="amber">WARNING</Badge>;
    case 'INFO':
    default:
      return <Badge variant="cyan">INFO</Badge>;
  }
};
