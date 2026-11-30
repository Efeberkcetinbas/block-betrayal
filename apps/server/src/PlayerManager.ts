import { RECONNECT_GRACE_MS } from '@bb/shared';
import { newPlayerId, newToken } from './ids';

export interface Session {
  playerId: string;
  token: string;
  roomCode: string;
  socketId: string | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * Tracks human player sessions: identity, reconnect tokens and the 30 s grace window.
 * Tokens are random 192-bit secrets; a player id alone can never resume a session.
 */
export class PlayerManager {
  private byToken = new Map<string, Session>();
  private byPlayer = new Map<string, Session>();
  private bySocket = new Map<string, Session>();

  constructor(private readonly graceMs = RECONNECT_GRACE_MS) {}

  create(roomCode: string, socketId: string): Session {
    const s: Session = { playerId: newPlayerId(), token: newToken(), roomCode, socketId, disconnectTimer: null };
    this.byToken.set(s.token, s);
    this.byPlayer.set(s.playerId, s);
    this.bySocket.set(socketId, s);
    return s;
  }

  bySocketId(socketId: string) {
    return this.bySocket.get(socketId);
  }

  byTokenValue(token: string) {
    return this.byToken.get(token);
  }

  attach(s: Session, socketId: string): string | null {
    const previous = s.socketId;
    if (previous) this.bySocket.delete(previous);
    if (s.disconnectTimer) clearTimeout(s.disconnectTimer);
    s.disconnectTimer = null;
    s.socketId = socketId;
    this.bySocket.set(socketId, s);
    return previous && previous !== socketId ? previous : null;
  }

  /** Marks a socket as gone; calls onExpire after the grace period unless the player comes back. */
  detach(socketId: string, onExpire: (s: Session) => void): Session | null {
    const s = this.bySocket.get(socketId);
    if (!s) return null;
    this.bySocket.delete(socketId);
    s.socketId = null;
    if (s.disconnectTimer) clearTimeout(s.disconnectTimer);
    s.disconnectTimer = setTimeout(() => {
      s.disconnectTimer = null;
      if (!s.socketId) onExpire(s);
    }, this.graceMs);
    return s;
  }

  remove(s: Session) {
    if (s.disconnectTimer) clearTimeout(s.disconnectTimer);
    this.byToken.delete(s.token);
    this.byPlayer.delete(s.playerId);
    if (s.socketId) this.bySocket.delete(s.socketId);
  }

  get count() {
    return this.byPlayer.size;
  }

  clear() {
    for (const s of this.byPlayer.values()) if (s.disconnectTimer) clearTimeout(s.disconnectTimer);
    this.byToken.clear();
    this.byPlayer.clear();
    this.bySocket.clear();
  }
}
