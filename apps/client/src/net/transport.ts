import type { AckResult, MoveSnapshot, PrivateState, PublicRoomState } from '@bb/shared';

export type ConnStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'failed';

export interface TransportHandlers {
  onState(s: PublicRoomState): void;
  onPrivate(p: PrivateState): void;
  /** Own authoritative movement snapshot (never anyone else's). */
  onMove(m: MoveSnapshot): void;
  onStatus(s: ConnStatus): void;
  onKicked(reason: string): void;
}

/** Common interface for the online Socket.IO connection and the offline practice engine. */
export interface Transport {
  readonly kind: 'online' | 'practice';
  request<T = null>(event: string, payload?: unknown): Promise<AckResult<T>>;
  /** Fire-and-forget message (movement inputs). */
  send(event: string, payload: unknown): void;
  close(): void;
}

/** Server URL comes from VITE_SERVER_URL at build time. Never hard-coded. */
export function resolveServerUrl(): string | null {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env && env.trim()) return env.trim().replace(/\/$/, '');
  if (import.meta.env.DEV) return `${location.protocol}//${location.hostname}:3001`;
  // Allow ?server=https://... for testing a backend without rebuilding.
  const q = new URLSearchParams(location.search).get('server');
  if (q && /^https?:\/\//.test(q)) return q.replace(/\/$/, '');
  return null;
}
