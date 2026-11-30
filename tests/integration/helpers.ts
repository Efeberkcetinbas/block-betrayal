import { io, type Socket } from 'socket.io-client';
import {
  C2S,
  S2C,
  shortestPath,
  type AckResult,
  type Cell,
  type JoinResult,
  type PhaseTimings,
  type PrivateState,
  type PublicRoomState,
} from '@bb/shared';
import { createGameServer, type GameServer } from '../../apps/server/src/createServer';

export const FAST: Partial<PhaseTimings> = {
  countdown: 150,
  roleAssignment: 120,
  locked: 120,
  revealPerStep: 20,
  revealPadding: 40,
  destruction: 80,
  elimination: 40,
  roundResult: 80,
  gameOverAutoLobby: 60_000,
};

export async function startServer(opts: Parameters<typeof createGameServer>[0] = {}) {
  const server = createGameServer({ timings: FAST, rateLimit: { capacity: 500, refillPerSec: 500 }, ...opts });
  const port = await server.listen(0);
  return { server, url: `http://127.0.0.1:${port}` };
}

export interface Received {
  event: string;
  payload: unknown;
  at: number;
}

export class TestClient {
  socket: Socket;
  states: PublicRoomState[] = [];
  privates: PrivateState[] = [];
  received: Received[] = [];
  playerId = '';
  token = '';
  code = '';

  constructor(
    readonly url: string,
    readonly name: string,
  ) {
    this.socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    this.attach();
  }

  private attach() {
    this.socket.onAny((event, payload) => this.received.push({ event, payload, at: Date.now() }));
    this.socket.on(S2C.roomState, (s: PublicRoomState) => this.states.push(s));
    this.socket.on(S2C.privateState, (p: PrivateState) => this.privates.push(p));
  }

  async connected() {
    if (this.socket.connected) return;
    await new Promise<void>((res, rej) => {
      this.socket.once('connect', () => res());
      this.socket.once('connect_error', rej);
    });
  }

  emit<T = null>(event: string, payload: unknown = {}): Promise<AckResult<T>> {
    return new Promise((resolve) => this.socket.emit(event, payload, resolve));
  }

  async create(settings: Record<string, unknown> = {}) {
    await this.connected();
    const r = await this.emit<JoinResult>(C2S.createRoom, { name: this.name, settings });
    if (!r.ok) throw new Error(`create failed: ${r.error}`);
    Object.assign(this, { playerId: r.data.playerId, token: r.data.token, code: r.data.code });
    return r.data;
  }

  async join(code: string) {
    await this.connected();
    const r = await this.emit<JoinResult>(C2S.joinRoom, { code, name: this.name });
    if (r.ok) Object.assign(this, { playerId: r.data.playerId, token: r.data.token, code: r.data.code });
    return r;
  }

  /** Drop the connection and come back on a fresh socket using the reconnect token. */
  async reconnect() {
    this.socket.disconnect();
    this.socket = io(this.url, { transports: ['websocket'], forceNew: true, reconnection: false });
    this.attach();
    await this.connected();
    return this.emit<JoinResult>(C2S.resume, { token: this.token });
  }

  get state() {
    return this.states[this.states.length - 1];
  }

  get priv() {
    return this.privates[this.privates.length - 1];
  }

  get me() {
    return this.state.players.find((p) => p.id === this.playerId)!;
  }

  waitFor(pred: (s: PublicRoomState) => boolean, timeout = 15_000): Promise<PublicRoomState> {
    return new Promise((resolve, reject) => {
      if (this.state && pred(this.state)) return resolve(this.state);
      const t = setTimeout(() => {
        this.socket.off(S2C.roomState, h);
        reject(new Error(`${this.name}: timeout waiting (last phase ${this.state?.phase})`));
      }, timeout);
      const h = (s: PublicRoomState) => {
        if (pred(s)) {
          clearTimeout(t);
          this.socket.off(S2C.roomState, h);
          resolve(s);
        }
      };
      this.socket.on(S2C.roomState, h);
    });
  }

  waitPhase(phase: string, round?: number, timeout?: number) {
    return this.waitFor((s) => s.phase === phase && (round === undefined || s.round === round), timeout);
  }

  async waitPrivate(pred: (p: PrivateState) => boolean, timeout = 10_000): Promise<PrivateState> {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const p = [...this.privates].reverse().find(pred);
      if (p) return p;
      await sleep(15);
    }
    throw new Error(`${this.name}: private timeout`);
  }

  close() {
    this.socket.disconnect();
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function makeRoom(url: string, n: number, settings: Record<string, unknown> = {}) {
  const clients = Array.from({ length: n }, (_, i) => new TestClient(url, `P${i + 1}`));
  await clients[0].create(settings);
  for (const c of clients.slice(1)) {
    const r = await c.join(clients[0].code);
    if (!r.ok) throw new Error(`join failed ${r.error}`);
  }
  await Promise.all(clients.map((c) => c.waitFor((s) => s.players.length === n)));
  return clients;
}

/** Host starts, everyone waits for PLANNING of the given round. Returns the destroyer client. */
export async function toPlanning(clients: TestClient[], round = 1) {
  if (round === 1) {
    const r = await clients[0].emit(C2S.startMatch, {});
    if (!r.ok) throw new Error(`start failed ${r.error}`);
  }
  const alive = clients.filter((c) => c.socket.connected);
  await Promise.all(alive.map((c) => c.waitPhase('PLANNING', round)));
  const privs = await Promise.all(alive.map((c) => c.waitPrivate((p) => p.round === round && p.role !== null)));
  const destroyers = alive.filter((_, i) => privs[i].role === 'destroyer');
  return { destroyer: destroyers[0], destroyers };
}

export function pathTo(c: TestClient, target: Cell, maxMoves = 4): Cell[] {
  const s = c.state;
  const from = c.me.position!;
  const p = shortestPath(from, target, { size: s.gridSize, holes: new Set(s.holes) }, maxMoves);
  if (!p) throw new Error(`no path ${from} -> ${target}`);
  return p;
}

export async function lock(c: TestClient, path: Cell[] = [], targets?: Cell[]) {
  return c.emit(C2S.lockPlan, { round: c.state.round, path, ...(targets ? { targets } : {}) });
}
