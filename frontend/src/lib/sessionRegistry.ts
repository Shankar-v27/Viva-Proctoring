const STORAGE_KEY = 'airoute_viva_known_sessions_v1';

export function getKnownSessionIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
  } catch {
    return [];
  }
}

export function registerKnownSessionId(sessionId: string): string[] {
  const trimmed = sessionId.trim();
  if (!trimmed || typeof window === 'undefined') return getKnownSessionIds();
  const existing = getKnownSessionIds();
  const next = [trimmed, ...existing.filter((id) => id !== trimmed)].slice(0, 50);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('airoute:sessions-updated', { detail: next }));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function removeKnownSessionId(sessionId: string): string[] {
  if (typeof window === 'undefined') return [];
  const next = getKnownSessionIds().filter((id) => id !== sessionId);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('airoute:sessions-updated', { detail: next }));
  } catch {
    // ignore
  }
  return next;
}
