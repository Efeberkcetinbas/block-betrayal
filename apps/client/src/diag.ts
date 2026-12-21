/**
 * Client diagnostics (P14.14): failures that are handled with a fallback are still recorded, never hidden.
 * Logged to the console and kept in a small ring buffer (window.__bbErrors, read by tests). No game data.
 */
export interface DiagEntry {
  at: number;
  where: string;
  message: string;
}
export const diagErrors: DiagEntry[] = [];
const seen = new Set<string>();

export function reportError(where: string, error: unknown, opts: { once?: boolean; level?: 'error' | 'warn' } = {}) {
  const message = error instanceof Error ? error.message : String(error);
  const key = `${where}|${message}`;
  if (opts.once && seen.has(key)) return;
  seen.add(key);
  (opts.level === 'warn' ? console.warn : console.error)(`[bb] ${where}:`, error);
  diagErrors.push({ at: Date.now(), where, message });
  if (diagErrors.length > 50) diagErrors.shift();
}

if (typeof window !== 'undefined') (window as unknown as { __bbErrors: DiagEntry[] }).__bbErrors = diagErrors;
