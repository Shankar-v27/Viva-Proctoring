import React, { createContext, useCallback, useContext, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/utils/cn';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { ...toast, id }].slice(-4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none no-print"
        aria-live="polite"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.14 }}
              className={cn(
                'pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-surface p-3 shadow-dropdown',
                t.variant === 'success' && 'border-state-success-border',
                t.variant === 'error' && 'border-state-critical-border',
                t.variant === 'warning' && 'border-state-warning-border',
                t.variant === 'info' && 'border-brand-border'
              )}
            >
              {t.variant === 'success' && <CheckCircle2 className="w-4 h-4 text-state-success shrink-0 mt-0.5" />}
              {t.variant === 'error' && <AlertCircle className="w-4 h-4 text-state-critical shrink-0 mt-0.5" />}
              {t.variant === 'warning' && <AlertCircle className="w-4 h-4 text-state-warning shrink-0 mt-0.5" />}
              {t.variant === 'info' && <Info className="w-4 h-4 text-brand shrink-0 mt-0.5" />}
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-ink">{t.title}</p>
                {t.description && <p className="text-xs text-muted mt-0.5 break-words">{t.description}</p>}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="text-muted hover:text-ink transition-colors"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
