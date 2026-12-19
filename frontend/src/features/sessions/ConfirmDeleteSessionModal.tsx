import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Trash2, X } from 'lucide-react';

export const ConfirmDeleteSessionModal: React.FC<{
  open: boolean;
  sessionId: string | null;
  topic?: string;
  isDeleting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ open, sessionId, topic, isDeleting = false, onCancel, onConfirm }) => {
  return (
    <AnimatePresence>
      {open && sessionId && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-ink/40 flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeleting) onCancel();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-session-title"
            className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-dropdown space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl border border-state-critical-border bg-state-critical-bg flex items-center justify-center text-state-critical shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h2 id="delete-session-title" className="text-sm font-semibold text-ink">
                    Delete Viva Session
                  </h2>
                  <p className="text-xs font-mono text-muted mt-0.5">{sessionId}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={onCancel}
                className="p-1 text-muted hover:text-ink disabled:opacity-50"
                aria-label="Close delete confirmation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-muted leading-relaxed">
              This will permanently delete{' '}
              {topic ? <span className="text-ink font-medium">&ldquo;{topic}&rdquo;</span> : 'this session'} along
              with its questions, answers, AI evaluations, proctoring events, routing history, reports, and stored
              evidence files. This action cannot be undone.
            </p>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                disabled={isDeleting}
                onClick={onCancel}
                className="rounded-lg border border-border bg-elevated hover:bg-subtle px-3.5 py-2 text-xs font-medium text-ink disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={onConfirm}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 px-3.5 py-2 text-xs font-medium text-white transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {isDeleting ? 'Deleting...' : 'Delete Session'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
