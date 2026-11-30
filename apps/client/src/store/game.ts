import { create } from 'zustand';
import {
  C2S,
  finalCell,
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
import { clickCell, stepDir, toggleTarget } from '../game/planning';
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
  draftPath: Cell[];
  draftTargets: Cell[];
  targetMode: boolean;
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

  // planning
  board(): BoardInfo | null;
  myStart(): Cell | null;
  canPlan(): boolean;
  clickCell(cell: Cell): void;
  move(dir: Cell): void;
  undo(): void;
  clearPlan(): void;
  setTargetMode(on: boolean): void;
  lockPlan(): Promise<void>;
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
    },
    onPrivate(p) {
      const prev = get().priv;
      const newRound = !prev || prev.round !== p.round || (prev.role === null && p.role !== null);
      set({ priv: p, playerId: p.playerId });
      if (newRound || p.locked) set({ draftPath: [...p.path], draftTargets: [...p.targets] });
      if (newRound) set({ targetMode: false });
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
        set({ draftPath: [], draftTargets: [], targetMode: false });
        break;
      case 'LOCKED':
        audio.play('confirm');
        break;
      case 'DESTRUCTION':
        audio.play('crack');
        setTimeout(() => audio.play('crumble'), 900);
        break;
      case 'ELIMINATION': {
        const fallen = s.destruction?.eliminated ?? [];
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
      const { room, draftPath, draftTargets, priv } = get();
      if (!room || room.phase !== 'PLANNING' || !priv || priv.locked) return;
      get().request(C2S.setPlan, { round: room.round, path: draftPath, ...(priv.role === 'destroyer' ? { targets: draftTargets } : {}) }, true);
    }, 140);
  };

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
    draftPath: [],
    draftTargets: [],
    targetMode: false,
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
      set({ room: null, priv: null, playerId: null, draftPath: [], draftTargets: [], ...(transport?.kind === 'practice' ? { transport: null, mode: null, status: 'idle' as const } : {}) });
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

    myStart() {
      const { room, playerId } = get();
      return room?.players.find((p) => p.id === playerId)?.position ?? null;
    },

    canPlan() {
      const { room, priv } = get();
      return !!room && room.phase === 'PLANNING' && !!priv && priv.role !== null && !priv.locked && priv.round === room.round;
    },

    clickCell(cell) {
      const s = get();
      if (!s.canPlan()) return;
      const board = s.board()!;
      const room = s.room!;
      if (s.targetMode && s.priv?.role === 'destroyer') {
        const next = toggleTarget(s.draftTargets, cell, s.priv.maxTargets, board);
        if (next) {
          set({ draftTargets: next });
          audio.play('select');
          scheduleSync();
        } else audio.play('deny');
        return;
      }
      const start = s.myStart();
      if (!start) return;
      const next = clickCell(start, s.draftPath, cell, board, room.settings.maxMoves);
      if (next) {
        set({ draftPath: next });
        audio.play('select');
        scheduleSync();
      } else audio.play('deny');
    },

    move(dir) {
      const s = get();
      if (!s.canPlan()) return;
      const board = s.board()!;
      if (s.targetMode && s.priv?.role === 'destroyer') {
        // Keyboard target cursor: move the (last) target from its current cell or from the route end.
        const base = s.draftTargets[s.draftTargets.length - 1] ?? finalCell(s.myStart()!, s.draftPath);
        const n: Cell = [base[0] + dir[0], base[1] + dir[1]];
        if (n[0] < 0 || n[1] < 0 || n[0] >= board.size || n[1] >= board.size || board.holes.has(`${n[0]},${n[1]}`)) return audio.play('deny');
        set({ draftTargets: [...s.draftTargets.slice(0, -1), n] });
        audio.play('select');
        scheduleSync();
        return;
      }
      const start = s.myStart();
      if (!start) return;
      const next = stepDir(start, s.draftPath, dir, board, s.room!.settings.maxMoves);
      if (next) {
        set({ draftPath: next });
        audio.play('step');
        scheduleSync();
      } else audio.play('deny');
    },

    undo() {
      const s = get();
      if (!s.canPlan()) return;
      if (s.targetMode && s.draftTargets.length) set({ draftTargets: s.draftTargets.slice(0, -1) });
      else set({ draftPath: s.draftPath.slice(0, -1) });
      audio.play('select');
      scheduleSync();
    },

    clearPlan() {
      const s = get();
      if (!s.canPlan()) return;
      set({ draftPath: [], ...(s.targetMode ? { draftTargets: [] } : {}) });
      audio.play('select');
      scheduleSync();
    },

    setTargetMode(on) {
      if (get().priv?.role !== 'destroyer') return;
      set({ targetMode: on });
      audio.play('select');
    },

    async lockPlan() {
      const s = get();
      if (!s.canPlan()) return;
      if (syncTimer) clearTimeout(syncTimer);
      const r = await s.request(C2S.lockPlan, {
        round: s.room!.round,
        path: s.draftPath,
        ...(s.priv?.role === 'destroyer' ? { targets: s.draftTargets } : {}),
      });
      if (r.ok) {
        audio.play('confirm');
        set({ targetMode: false });
      }
    },
  };
});

/** Current server-synchronized time in ms. */
export const serverNow = () => Date.now() + useGame.getState().clockOffset;
