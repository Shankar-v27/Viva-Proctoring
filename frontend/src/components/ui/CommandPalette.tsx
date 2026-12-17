import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Layers, Search, X } from 'lucide-react';
import { useKnownSessions } from '@/hooks/useKnownSessions';

interface CommandItem {
  label: string;
  hint: string;
  to: string;
  group: 'Navigation' | 'Tracked Sessions';
}

const NAV_COMMANDS: CommandItem[] = [
  { label: 'Overview Command Center', hint: 'System KPIs, live events, and telemetry', to: '/', group: 'Navigation' },
  { label: 'Viva Sessions', hint: 'Create, inspect, and start examination sessions', to: '/sessions', group: 'Navigation' },
  { label: 'Live Monitoring', hint: 'Real-time STOMP event stream & active sessions', to: '/monitoring', group: 'Navigation' },
  { label: 'Proctoring Console', hint: 'Upload/analyze snapshots & inspect evidence', to: '/proctoring', group: 'Navigation' },
  { label: 'AI Evaluation', hint: 'Semantic grading, STT transcripts, follow-ups', to: '/evaluation', group: 'Navigation' },
  { label: 'Routing Intelligence', hint: 'Go Router flow, 5 paths, simulation & benchmark', to: '/routing', group: 'Navigation' },
  { label: 'System Analytics', hint: 'Latency distributions, cache hit ratio & trends', to: '/analytics', group: 'Navigation' },
  { label: 'Consolidated Reports', hint: 'Academic & AI routing session reports + print', to: '/reports', group: 'Navigation' },
  { label: 'Infrastructure Settings', hint: 'Endpoints, health checks & backend gaps', to: '/settings', group: 'Navigation' },
];

export const CommandPalette: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const navigate = useNavigate();
  const { sessions, attachSession } = useKnownSessions();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const items = useMemo(() => {
    const sessionCmds: CommandItem[] = sessions.map((s) => ({
      label: `${s.sessionId} — ${s.topic}`,
      hint: `${s.studentId} · ${s.status}`,
      to: `/sessions/${s.sessionId}`,
      group: 'Tracked Sessions',
    }));
    const all = [...NAV_COMMANDS, ...sessionCmds];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 12);
    return all.filter(
      (item) => item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q)
    );
  }, [query, sessions]);

  const trimmedQuery = query.trim();
  const looksLikeSessionId = /^SES-[A-Za-z0-9_-]+$/i.test(trimmedQuery);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-start justify-center pt-[14vh] px-4 no-print"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-border bg-surface shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
              <Search className="w-4 h-4 text-muted shrink-0" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to workspace view or enter SES-XXXXXXXX session ID..."
                className="w-full bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                className="text-muted hover:text-ink rounded-md p-1"
                aria-label="Close search"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {looksLikeSessionId && (
                <button
                  type="button"
                  onClick={() => {
                    attachSession(trimmedQuery);
                    navigate(`/sessions/${encodeURIComponent(trimmedQuery)}`);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left bg-violet-500/12 border border-violet-500/25 hover:bg-violet-500/20 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Layers className="w-4 h-4 text-violet-300" />
                    <div>
                      <p className="text-xs font-medium text-ink">Lookup session {trimmedQuery}</p>
                      <p className="text-[11px] text-muted">Fetch from Spring Boot & add to tracked list</p>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-violet-300" />
                </button>
              )}

              {items.length === 0 && !looksLikeSessionId ? (
                <p className="text-xs text-muted text-center py-6">No matching routes or tracked sessions.</p>
              ) : (
                items.map((item) => (
                  <button
                    key={`${item.group}-${item.to}-${item.label}`}
                    type="button"
                    onClick={() => {
                      navigate(item.to);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-subtle transition-colors group"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-ink truncate">{item.label}</p>
                      <p className="text-[11px] text-muted truncate">{item.hint}</p>
                    </div>
                    <span className="text-[10px] uppercase tracking-wider text-muted group-hover:text-ink shrink-0">
                      {item.group}
                    </span>
                  </button>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
