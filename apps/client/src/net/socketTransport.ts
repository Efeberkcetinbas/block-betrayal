import { io, type Socket } from 'socket.io-client';
import { PROTOCOL_VERSION, C2S, LookCache, S2C, applyRoomPatch, type AckResult, type ClientToServerEvents, type JoinResult, type PublicRoomState, type ServerToClientEvents } from '@bb/shared';
import type { Transport, TransportHandlers } from './transport';

const TOKEN_KEY = 'bb-session';

interface StoredSession {
  token: string;
  code: string;
}

/** Per-tab session (sessionStorage) so several tabs can be different players, and refresh keeps you in. */
export const sessionStore = {
  get(): StoredSession | null {
    try {
      const raw = sessionStorage.getItem(TOKEN_KEY);
      return raw ? (JSON.parse(raw) as StoredSession) : null;
    } catch {
      return null;
    }
  },
  set(s: StoredSession) {
    try {
      sessionStorage.setItem(TOKEN_KEY, JSON.stringify(s));
    } catch {
      /* ignore */
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

export class SocketTransport implements Transport {
  readonly kind = 'online' as const;
  private socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  private looks = new LookCache();
  /** P15.19: the last room state as received (looks may be omitted) — the base of the next patch. */
  private wire: PublicRoomState | null = null;
  private everConnected = false;

  constructor(
    url: string,
    private readonly h: TransportHandlers,
    private readonly onResumed: (r: JoinResult | null) => void,
  ) {
    h.onStatus('connecting');
    this.socket = io(url, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 800,
      reconnectionDelayMax: 4000,
      timeout: 60_000, // free hosting may need time to wake up
      // P15: the protocol this client speaks (an older server simply ignores it).
      query: { v: String(PROTOCOL_VERSION) },
    });
    this.socket.on('connect', () => {
      const wasReconnect = this.everConnected;
      this.everConnected = true;
      h.onStatus('connected');
      const stored = sessionStore.get();
      if (stored) {
        this.request<JoinResult>(C2S.resume, { token: stored.token }).then((r) => {
          if (r.ok) this.onResumed(r.data);
          else {
            sessionStore.clear();
            this.onResumed(null);
          }
        });
      } else if (wasReconnect) this.onResumed(null);
    });
    this.socket.on('disconnect', () => h.onStatus(this.everConnected ? 'reconnecting' : 'connecting'));
    this.socket.io.on('reconnect_failed', () => h.onStatus('failed'));
    this.socket.on('connect_error', () => {
      if (!this.everConnected) h.onStatus('connecting');
    });
    // P14.12: room broadcasts omit unchanged looks (lookSame); restore them from the last full look seen.
    this.socket.on(S2C.roomState, (s) => {
      this.wire = s;
      h.onState(this.looks.fill(s));
    });
    // P15.19: during a brawl the server sends only what changed since its previous broadcast (which we received).
    this.socket.on(S2C.roomPatch, (p) => {
      if (!this.wire) return;
      this.wire = applyRoomPatch(this.wire, p);
      h.onState(this.looks.fill(this.wire));
    });
    this.socket.on(S2C.privateState, (p) => h.onPrivate(p));
    this.socket.on(S2C.moveState, (m) => h.onMove(m));
    this.socket.on(S2C.kicked, ({ reason }) => {
      sessionStore.clear();
      h.onKicked(reason);
    });
  }

  get connected() {
    return this.socket.connected;
  }

  request<T = null>(event: string, payload: unknown = {}): Promise<AckResult<T>> {
    return new Promise((resolve) => {
      if (!this.socket.connected) return resolve({ ok: false, error: 'INTERNAL' });
      (this.socket as unknown as Socket)
        .timeout(10_000)
        .emit(event, payload, (err: Error | null, res: AckResult<T>) => resolve(err ? { ok: false, error: 'INTERNAL' } : res));
    });
  }

  send(event: string, payload: unknown) {
    if (this.socket.connected) (this.socket as unknown as Socket).emit(event, payload);
  }

  close() {
    this.socket.removeAllListeners();
    this.socket.disconnect();
  }
}
