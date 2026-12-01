import { create } from 'zustand';
import {
  C2S,
  MOVE_CONFIG,
  type AckResult,
  type BoardInfo,
  type Cell,
  type JoinResult,
  type PrivateState,
  type PublicRoomState,
  type RoomSettings,
} from '@bb/shared';
import { getT } from '../i18n';
import { LocalTransport } from '../net/localTransport';
import { SocketTransport, sessionStore } from '../net/socketTransport';
import { resolveServerUrl, type ConnStatus, type Transport, type TransportHandlers } from '../net/transport';
import { audio } from '../audio/AudioManager';
import { movement } from '../game/movement';
import { useSettings } from './settings';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'success';
}

interface GameState {
  transport: Transport | null;
  mode: 'online' | 'practice' | null;
  status: ConnStatus | 'idle';
  statusSince: number;
  room: PublicRoomState | null;
  priv: PrivateState | null;
  playerId: string | null;
  clockOffset: number;
  /** Local timestamp at which the current phase started (for synced animations). */
  phaseStartLocal: number;
  /** Destroyer only: locally selected target(s), synced to the server. */
  draftTargets: Cell[];
  toasts: Toast[];
  busy: boolean;
  connectError: 'not_configured' | 'failed' | null;

  ensureOnline(): Promise<boolean>;
  createRoom(settings?: Partial<RoomSettings>): Promise<void>;
  joinRoom(code: string): Promise<boolean>;
  quickPlay(): Promise<void>;
  startPractice(bots: number, settings: Partial<RoomSettings>): void;
  leave(): Promise<void>;
  request<T = null>(event: string, payload?: unknown, quiet?: boolean): Promise<AckResult<T>>;
  toast(text: string, kind?: Toast['kind']): void;
  cancelConnect(): void;

  board(): BoardInfo | null;
  canTarget(): boolean;
  /** Mouse/tap on a block: ONLY used by the destroyer to pick the target. */
  clickCell(cell: Cell): void;
  clearTargets(): void;
}

let toastId = 0;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let connectWaiters: ((ok: boolean) => void)[] = [];

export const useGame = create<GameState>((set, get) => {
  const handlers: TransportHandlers = {
    onState(s) {
      const prev = get().room;
      const offset = get().mode === 'practice' ? 0 : s.serverNow - Date.now();
      const phaseChanged = !prev || prev.phase !== s.phase || prev.round !== s.round || prev.matchId !== s.matchId;
      const elapsed = s.phaseEndsAt ? s.phaseDuration - (s.phaseEndsAt - s.serverNow) : 0;
      set({
        room: s,
        clockOffset: offset,
        ...(phaseChanged ? { phaseStartLocal: Date.now() - Math.max(0, elapsed) } : {}),
      });
      if (phaseChanged) onPhase(prev, s);
      syncMovement();
    },
    onPrivate(p) {
      const prev = get().priv;
      const newRound = !prev || prev.round !== p.round || (prev.role === null && p.role !== null);
      set({ priv: p, playerId: p.playerId });
      if (newRound) set({ draftTargets: [...p.targets] });
      syncMovement();
    },
    onMove(m) {
      movement.onSnapshot(m);
    },
    onStatus(status) {
      set({ status, statusSince: Date.now() });
      if (status === 'connected') {
        set({ connectError: null });
        connectWaiters.forEach((w) => w(true));
        connectWaiters = [];
      }
      if (status === 'failed') {
        set({ connectError: 'failed' });
        connectWaiters.forEach((w) => w(false));
        connectWaiters = [];
      }
    },
    onKicked() {
      get().toast(getT().kicked, 'error');
      set({ room: null, priv: null, playerId: null });
    },
  };

  const onResumed = (r: JoinResult | null) => {
    if (r) set({ playerId: r.playerId });
    else if (get().room && get().mode === 'online') {
      set({ room: null, priv: null, playerId: null });
      get().toast(getT().errors.BAD_TOKEN, 'error');
    }
  };

  function onPhase(prev: PublicRoomState | null, s: PublicRoomState) {
    const me = s.players.find((p) => p.id === get().playerId);
    switch (s.phase) {
      case 'COUNTDOWN':
        audio.play('countdown');
        break;
      case 'ROLE_ASSIGNMENT':
        // Same sound for every role so nobody in the same room can hear who the destroyer is.
        audio.play('role');
        set({ draftTargets: [] });
        break;
      case 'MOVEMENT':
        audio.play('go');
        break;
      case 'REVEAL':
        audio.play('confirm');
        break;
      case 'DESTRUCTION':
        audio.play('crack');
        setTimeout(() => audio.play('crumble'), 900);
        break;
      case 'ELIMINATION': {
        const fallen = [...(s.reveal?.fellDuringMove ?? []), ...(s.destruction?.eliminated ?? [])];
        if (fallen.length) audio.play('fall');
        if (me && fallen.includes(me.id)) setTimeout(() => audio.play('eliminated'), 300);
        break;
      }
      case 'GAME_OVER':
        if (s.gameOver?.winnerId === get().playerId) audio.play('victory');
        else audio.play('gameover');
        break;
    }
    if (prev?.mapId !== s.mapId || (prev?.phase === 'LOBBY') !== (s.phase === 'LOBBY')) audio.setWorld(s.phase === 'LOBBY' ? null : s.mapId);
  }

  const scheduleSync = () => {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      const { room, draftTargets, priv } = get();
      if (!room || room.phase !== 'MOVEMENT' || priv?.role !== 'destroyer') return;
      get().request(C2S.setTargets, { round: room.round, targets: draftTargets }, true);
    }, 120);
  };

  /** Starts/stops local prediction when the secret movement phase begins/ends. */
  function syncMovement() {
    const { room, playerId, transport, priv } = get();
    const me = room?.players.find((p) => p.id === playerId);
    const should = !!room && !!transport && room.phase === 'MOVEMENT' && !!me?.inMatch && !!me.alive && !!me.position && priv?.round === room.round && priv.role !== null;
    if (should) {
      movement.start(
        room!.round,
        me!.position![0],
        me!.position![1],
        {
          speed: MOVE_CONFIG.speeds[room!.settings.moveSpeed] ?? MOVE_CONFIG.speeds.normal,
          sprintEnabled: room!.settings.sprint,
          board: { size: room!.gridSize, holes: new Set(room!.holes) },
        },
        transport!,
      );
    } else if (movement.active && (!room || room.phase !== 'MOVEMENT')) {
      movement.stop();
    }
  }
  movement.onStep = () => audio.play('step');

  const join = async (fn: () => Promise<AckResult<JoinResult>>) => {
    set({ busy: true });
    try {
      if (!(await get().ensureOnline())) return false;
      const r = await fn();
      if (!r.ok) {
        get().toast(getT().errors[r.error] ?? r.error, 'error');
        return false;
      }
      sessionStore.set({ token: r.data.token, code: r.data.code });
      set({ playerId: r.data.playerId, mode: 'online' });
      history.replaceState(null, '', `${location.pathname}?room=${r.data.code}`);
      return true;
    } finally {
      set({ busy: false });
    }
  };

  return {
    transport: null,
    mode: null,
    status: 'idle',
    statusSince: Date.now(),
    room: null,
    priv: null,
    playerId: null,
    clockOffset: 0,
    phaseStartLocal: Date.now(),
    draftTargets: [],
    toasts: [],
    busy: false,
    connectError: null,

    ensureOnline() {
      const { transport } = get();
      if (transport?.kind === 'online' && (transport as SocketTransport).connected) return Promise.resolve(true);
      if (!transport || transport.kind !== 'online') {
        transport?.close();
        const url = resolveServerUrl();
        if (!url) {
          set({ connectError: 'not_configured', status: 'failed' });
          return Promise.resolve(false);
        }
        set({ connectError: null, mode: 'online', room: null, priv: null });
        set({ transport: new SocketTransport(url, handlers, onResumed) });
      }
      return new Promise((resolve) => {
        connectWaiters.push(resolve);
        setTimeout(() => {
          if (connectWaiters.includes(resolve)) {
            connectWaiters = connectWaiters.filter((w) => w !== resolve);
            set({ connectError: 'failed' });
            resolve(false);
          }
        }, 75_000);
      });
    },

    cancelConnect() {
      get().transport?.close();
      connectWaiters.forEach((w) => w(false));
      connectWaiters = [];
      set({ transport: null, status: 'idle', connectError: null, mode: null, busy: false });
    },

    async createRoom(settings) {
      const name = useSettings.getState().name;
      await join(() => get().transport!.request<JoinResult>(C2S.createRoom, { name, settings }));
    },

    async joinRoom(code) {
      const name = useSettings.getState().name;
      return join(() => get().transport!.request<JoinResult>(C2S.joinRoom, { code: code.trim().toUpperCase(), name }));
    },

    async quickPlay() {
      const name = useSettings.getState().name;
      await join(() => get().transport!.request<JoinResult>(C2S.quickPlay, { name }));
    },

    startPractice(bots, settings) {
      get().transport?.close();
      sessionStore.clear();
      set({ mode: 'practice', room: null, priv: null, transport: null, connectError: null });
      const t = new LocalTransport(handlers, useSettings.getState().name, bots, settings);
      set({ transport: t, playerId: t.playerId });
      t.request(C2S.startMatch, {});
    },

    async leave() {
      const { transport } = get();
      if (transport) await transport.request(C2S.leaveRoom, {});
      if (transport?.kind === 'practice') transport.close();
      sessionStore.clear();
      history.replaceState(null, '', location.pathname);
      movement.stop();
      set({ room: null, priv: null, playerId: null, draftTargets: [], ...(transport?.kind === 'practice' ? { transport: null, mode: null, status: 'idle' as const } : {}) });
      audio.setWorld(null);
    },

    async request<T = null>(event: string, payload: unknown = {}, quiet = false): Promise<AckResult<T>> {
      const t = get().transport;
      if (!t) return { ok: false, error: 'NOT_IN_ROOM' };
      const r = await t.request<T>(event, payload);
      if (!r.ok && !quiet) get().toast(getT().errors[r.error] ?? r.error, 'error');
      return r;
    },

    toast(text, kind = 'info') {
      const id = ++toastId;
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
      setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), 3200);
    },

    board() {
      const r = get().room;
      return r ? { size: r.gridSize, holes: new Set(r.holes) } : null;
    },

    canTarget() {
      const { room, priv } = get();
      return !!room && room.phase === 'MOVEMENT' && priv?.role === 'destroyer' && priv.round === room.round;
    },

    clickCell(cell) {
      const s = get();
      if (!s.canTarget()) return;
      const board = s.board()!;
      const next = toggleTarget(s.draftTargets, cell, s.priv!.maxTargets, board);
      if (next) {
        set({ draftTargets: next });
        audio.play('select');
        scheduleSync();
      } else audio.play('deny');
    },

    clearTargets() {
      if (!get().canTarget()) return;
      set({ draftTargets: [] });
      scheduleSync();
    },
  };
});

/** Select / change / toggle target blocks (replaces with a new block when only one is allowed). */
function toggleTarget(targets: Cell[], cell: Cell, max: number, board: BoardInfo): Cell[] | null {
  if (cell[0] < 0 || cell[1] < 0 || cell[0] >= board.size || cell[1] >= board.size || board.holes.has(`${cell[0]},${cell[1]}`)) return null;
  const i = targets.findIndex((t) => t[0] === cell[0] && t[1] === cell[1]);
  if (i >= 0) return targets.filter((_, j) => j !== i);
  if (max <= 1) return [cell];
  if (targets.length >= max) return [...targets.slice(1), cell];
  return [...targets, cell];
}

/** Current server-synchronized time in ms. */
export const serverNow = () => Date.now() + useGame.getState().clockOffset;
