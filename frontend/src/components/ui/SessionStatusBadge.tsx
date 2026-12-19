import React from 'react';
import { Badge } from '@/components/ui/Primitives';
import type { EventSeverity, SessionStatus } from '@/types/api';

export const SessionStatusBadge: React.FC<{ status?: SessionStatus | string | null }> = ({ status }) => {
  switch (status) {
    case 'ACTIVE':
      return (
        <Badge variant="success">
          <span className="h-1.5 w-1.5 rounded-full bg-state-success animate-pulse" />
          ACTIVE
        </Badge>
      );
    case 'CREATED':
      return <Badge variant="neutral">CREATED</Badge>;
    case 'COMPLETED':
      return <Badge variant="brand">COMPLETED</Badge>;
    case 'CANCELLED':
      return <Badge variant="critical">CANCELLED</Badge>;
    default:
      return <Badge variant="default">{status || 'UNKNOWN'}</Badge>;
  }
};

export const SeverityBadge: React.FC<{ severity?: EventSeverity | string | null }> = ({ severity }) => {
  switch (severity) {
    case 'CRITICAL':
      return <Badge variant="critical">CRITICAL</Badge>;
    case 'WARNING':
      return <Badge variant="warning">WARNING</Badge>;
    case 'INFO':
    default:
      return <Badge variant="neutral">INFO</Badge>;
  }
};
