import { io, type Socket } from 'socket.io-client';
import {
  exteriorCells,
  layoutHoles,
  WORLDS,
  C2S,
  MOVE_CONFIG,
  S2C,
  TICK_MS,
  initialMoveState,
  stepMovement,
  type AckResult,
  type Cell,
  type JoinResult,
  type MoveInput,
  type MoveRules,
  type MoveSnapshot,
  type MoveState,
  type PhaseTimings,
  type PrivateState,
  type PublicRoomState,
  type Vec2,
  type RoomPatch,
  LookCache,
  PROTOCOL_VERSION,
  applyRoomPatch,
} from '@bb/shared';
import { createGameServer, type GameServer } from '../../apps/server/src/createServer';

export const FAST: Partial<PhaseTimings> = {
  countdown: 150,
  roleAssignment: 120,
  freeze: 40,
  reveal: 60,
  danger: 50,
  collapse: 80,
  roundResult: 80,
  gameOverAutoLobby: 60_000,
};

export async function startServer(opts: Parameters<typeof createGameServer>[0] = {}) {
  const server = createGameServer({ timings: FAST, rateLimit: { capacity: 500, refillPerSec: 500 }, ...opts });
  const port = await server.listen(0);
  return { server, url: `http://127.0.0.1:${port}` };
}

/** Test-only shortcut for movement length (the schema minimum for players is 5 s). */
export function setMoveSeconds(server: GameServer, code: string, secs: number) {
  server.rooms.get(code)!.settings.moveSeconds = secs;
}

export interface Received {
  event: string;
  payload: unknown;
  at: number;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A real Socket.IO client that plays like the browser: it sends fixed-tick INPUTS in real
 * time and predicts its own position with the shared physics.
 */
export class TestClient {
  socket: Socket;
  states: PublicRoomState[] = [];
  privates: PrivateState[] = [];
  moves: MoveSnapshot[] = [];
  received: Received[] = [];
  playerId = '';
  token = '';
  code = '';
  seq = 0;
  predicted: MoveState | null = null;
  private looks = new LookCache();
  private wire: PublicRoomState | null = null;
  /** P15.19: room patches received (brawl windows). */
  patches = 0;

  constructor(
    readonly url: string,
    readonly name: string,
    /** Handshake protocol (default: the current one); 1 = a pre-P15 client (no `v` sent). */
    readonly protocol: number = PROTOCOL_VERSION,
  ) {
    // Like the real client (P15): the protocol version in the handshake.
    this.socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, ...(protocol > 1 ? { query: { v: String(protocol) } } : {}) });
    this.attach();
  }

  private attach() {
    this.socket.onAny((event, payload) => this.received.push({ event, payload, at: Date.now() }));
    this.socket.on(S2C.roomState, (s: PublicRoomState) => {
      this.wire = structuredClone(s);
      // Like the real client (P14.12): restore unchanged looks (lookSame) before anything else reads the state.
      this.pushState(this.looks.fillInPlace(s));
    });
    // P15.19: brawl patches are rebuilt exactly like the real client does (base = the last message as received).
    this.socket.on(S2C.roomPatch, (p: RoomPatch) => {
      this.patches++;
      if (!this.wire) throw new Error(`${this.name}: patch without a base`);
      this.wire = applyRoomPatch(this.wire, p);
      this.pushState(this.looks.fill(this.wire));
    });
    this.socket.on(S2C.privateState, (p: PrivateState) => this.privates.push(p));
    this.socket.on(S2C.moveState, (m: MoveSnapshot) => {
      this.moves.push(m);
      this.seq = Math.max(this.seq, m.seq);
    });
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

  async reconnect() {
    this.socket.disconnect();
    this.socket = io(this.url, { transports: ['websocket'], forceNew: true, reconnection: false, ...(this.protocol > 1 ? { query: { v: String(this.protocol) } } : {}) });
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

  get lastMove() {
    return this.moves[this.moves.length - 1];
  }

  rules(): MoveRules {
    const s = this.state;
    return {
      speed: MOVE_CONFIG.speeds[s.settings.moveSpeed],
      sprintEnabled: s.settings.sprint,
      board: { size: s.gridSize, holes: new Set(s.holes) },
      barrier: s.settings.edgeFalling === false ? exteriorCells(s.gridSize, layoutHoles(WORLDS[s.mapId].layout, s.gridSize)) : null,
    };
  }

  /** Reset prediction at the start of a movement phase. */
  beginMove() {
    const p = this.me.position!;
    this.predicted = initialMoveState(p[0], p[1]);
  }

  input(x: number, y: number, r = false): MoveInput {
    return { s: ++this.seq, x, y, r };
  }

  /** Send inputs (fire-and-forget like the browser) and predict locally. */
  send(inputs: MoveInput[]) {
    if (!this.predicted) this.beginMove();
    for (const i of inputs) this.predicted = stepMovement(this.predicted!, i, this.rules());
    this.socket.emit(C2S.moveInput, { round: this.state.round, inputs });
  }

  /** Hold a direction for N ticks in real time (2 inputs every 100 ms, like the client). */
  async hold(x: number, y: number, ticks: number, sprint = false) {
    for (let t = 0; t < ticks; t += 2) {
      this.send([this.input(x, y, sprint), ...(t + 1 < ticks ? [this.input(x, y, sprint)] : [])]);
      await sleep(TICK_MS * 2);
    }
  }

  /** Walk to a point (block units) using real-time inputs; stops on it. */
  async walkTo(target: Vec2, opts: { sprint?: boolean; timeout?: number } = {}) {
    if (!this.predicted) this.beginMove();
    const deadline = Date.now() + (opts.timeout ?? 8000);
    while (Date.now() < deadline) {
      const p = this.predicted!;
      if (p.fallen) return;
      const dx = target[0] - p.x;
      const dy = target[1] - p.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.04 && Math.hypot(p.vx, p.vy) < 0.05) return;
      const batch: MoveInput[] = [];
      for (let i = 0; i < 2; i++) {
        const q = i === 0 ? p : stepMovement(p, batch[0], this.rules());
        const ex = target[0] - q.x;
        const ey = target[1] - q.y;
        const dd = Math.hypot(ex, ey);
        batch.push(dd < 0.04 ? this.input(0, 0) : this.input((ex / dd) * Math.min(1, dd / 0.35), (ey / dd) * Math.min(1, dd / 0.35), opts.sprint ?? false));
      }
      this.send(batch);
      await sleep(TICK_MS * 2);
    }
    throw new Error(`${this.name}: walkTo timeout`);
  }

  /** Wait until the server acknowledged everything we sent. */
  async settle(timeout = 3000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (this.lastMove && (this.lastMove.seq >= this.seq || this.lastMove.fallen)) return this.lastMove;
      await sleep(20);
    }
    throw new Error(`${this.name}: settle timeout`);
  }

  /** Every room state (full or rebuilt from a patch), in order, with looks restored. */
  private stateListeners = new Set<(s: PublicRoomState) => void>();
  private pushState(s: PublicRoomState) {
    this.states.push(s);
    for (const l of [...this.stateListeners]) l(s);
  }

  waitFor(pred: (s: PublicRoomState) => boolean, timeout = 15_000): Promise<PublicRoomState> {
    return new Promise((resolve, reject) => {
      if (this.state && pred(this.state)) return resolve(this.state);
      const t = setTimeout(() => {
        this.stateListeners.delete(h);
        reject(new Error(`${this.name}: timeout waiting (last phase ${this.state?.phase})`));
      }, timeout);
      const h = (s: PublicRoomState) => {
        if (pred(s)) {
          clearTimeout(t);
          this.stateListeners.delete(h);
          resolve(s);
        }
      };
      this.stateListeners.add(h);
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

/** Host starts (round 1); everyone waits for MOVEMENT of `round`. Returns the destroyer client. */
export async function toMovement(clients: TestClient[], round = 1, start = round === 1) {
  if (start) {
    const r = await clients[0].emit(C2S.startMatch, {});
    if (!r.ok) throw new Error(`start failed ${r.error}`);
  }
  const alive = clients.filter((c) => c.socket.connected);
  await Promise.all(alive.map((c) => c.waitPhase('MOVEMENT', round)));
  const privs = await Promise.all(alive.map((c) => c.waitPrivate((p) => p.round === round && p.role !== null)));
  for (const c of alive) c.beginMove();
  const destroyers = alive.filter((_, i) => privs[i].role === 'destroyer');
  return { destroyer: destroyers[0], destroyers };
}

/** Place (or move) the destroyer's attack: anchor + rotation. `null` clears it. */
export function setTarget(c: TestClient, anchor: Cell | null, rotation = 0) {
  return c.emit(C2S.setTargets, { round: c.state.round, anchor, rotation });
}

/** Back-compat helper for single-block attacks (classic mode). */
export function setTargets(c: TestClient, targets: Cell[]) {
  return setTarget(c, targets[0] ?? null, 0);
}

/** Center of the block a position is on. */
export const cellOf = (p: Vec2): Cell => [Math.round(p[0]), Math.round(p[1])];
