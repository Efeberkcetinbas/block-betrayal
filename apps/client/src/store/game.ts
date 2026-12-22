import { processGameOver } from './rewards';
import { create } from 'zustand';
import { type Scheduler, modifierMove, edgeFallingFor,
  loadoutIds,
  killFxOfLook,
  publicLook,
  C2S,
  MOVE_CONFIG,
  pickPlacement,
  attackSize,
  exteriorCells,
  layoutHoles,
  WORLDS,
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
import { audio, type MusicState } from '../audio/AudioManager';
import { movement } from '../game/movement';
import { useSettings } from './settings';
import { useProfile } from './profile';
import { cameraFx } from '../three/effects/CameraEffectController';

/** Must match COLLAPSE_BREAK_AT in three/Board (seconds into COLLAPSE when blocks break). */
const COLLAPSE_BREAK_MS = 320;

/** Which music layer fits the current moment (crossfaded by the audio engine). */
export function musicFor(s: PublicRoomState | null, playerId: string | null): MusicState {
  if (!s) return 'menu';
  switch (s.phase) {
    case 'LOBBY':
      return 'lobby';
    case 'COUNTDOWN':
      return 'matchStart';
    case 'FREEZE':
    case 'REVEAL':
    case 'DANGER':
    case 'COLLAPSE':
      return 'reveal';
    case 'FINAL_COUNTDOWN':
    case 'FINAL_DUEL':
      return 'showdown';
    case 'FINAL_RESULT': {
      const b = s.brawls.find((x) => x.fighters.some((f) => f.id === playerId)) ?? s.brawls[0];
      const r = b?.result;
      if (!r || r.winnerId === null) return 'showdown';
      if (!b.fighters.some((f) => f.id === playerId)) return s.players.find((p) => p.id === playerId)?.inMatch && !b.final ? 'showdown' : 'victory';
      return r.winnerId === playerId ? 'victory' : 'defeat';
    }
    case 'GAME_OVER': {
      const me = s.players.find((p) => p.id === playerId);
      if (s.gameOver?.winnerId === playerId || !me?.inMatch) return 'victory';
      return 'defeat';
    }
    default:
      if (s.suddenDeath) return 'suddenDeath';
      if (s.aliveCount === 2) return 'finalTwo';
      return 'round';
  }
}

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
  /** Destroyer only: locally selected attack placement, synced to the server. */
  /** The destroyer's current choice: shape placement + the exact blocks it will destroy (sent to the server). */
  draftTarget: { anchor: Cell; rotation: number; cells: Cell[]; cell?: Cell; point?: [number, number] | null } | null;
  /** Server acknowledgement of the current draft ('pending' until the server accepted it). */
  targetSync: 'idle' | 'pending' | 'ok' | 'error';
  /** R key / rotate button: steps through the valid placements covering the pointed block. */
  aimCycle: number;
  /** Blocks the destroyer wants to use (1 … attack capacity); null = full capacity. */
  aimCount: number | null;
  hoverCell: Cell | null;
  /** Exact pointer position on the board in fractional grid coordinates (picks the neighbour side). */
  hoverPoint: [number, number] | null;
  /** Local time of the last placement (confirm animation). */
  targetConfirmAt: number;
  toasts: Toast[];
  /** Local time each player last emoted (lobby / game over; presentation). */
  emotes: Record<string, number>;
  busy: boolean;
  connectError: 'not_configured' | 'failed' | null;

  ensureOnline(): Promise<boolean>;
  createRoom(settings?: Partial<RoomSettings>): Promise<void>;
  joinRoom(code: string): Promise<boolean>;
  quickPlay(): Promise<void>;
  /** `scheduler`: Polish Lab only (fast-forwarded local matches); default = real time. */
  startPractice(bots: number, settings: Partial<RoomSettings>, scheduler?: Scheduler): void;
  leave(): Promise<void>;
  request<T = null>(event: string, payload?: unknown, quiet?: boolean): Promise<AckResult<T>>;
  toast(text: string, kind?: Toast['kind']): void;
  cancelConnect(): void;

  board(): BoardInfo | null;
  canTarget(): boolean;
  targetLocked(): boolean;
  /** Mouse/tap on a block: ONLY used by the destroyer to place the attack. */
  clickCell(cell: Cell, point?: [number, number] | null): void;
  setHover(cell: Cell | null, point?: [number, number] | null): void;
  /** R: rotate the attack shape (also rotates an already placed target). */
  rotateAim(): void;
  /** −1 / +1: use fewer / more blocks of the attack capacity (Z/X, −/+, mobile buttons). */
  changeAimCount(delta: number): void;
  /** The block count currently in use (aimCount or the full capacity). */
  aimN(): number;
  clearTarget(): void;
}

let toastId = 0;
const cellsKey = (cs: readonly Cell[]) => cs.map((c) => `${c[0]},${c[1]}`).sort().join('|');
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let connectWaiters: ((ok: boolean) => void)[] = [];

/**
 * Cosmetics: sends my equipped loadout (catalog ids) whenever it differs from what the server shows for
 * me — only in the lobby / after a match (the server refuses changes mid-match). Presentation only.
 */
let cosmeticPending = '';
function syncCosmetics() {
  const g = useGame.getState();
  const room = g.room;
  if (!room || !g.transport || !g.playerId) return;
  const me = room.players.find((p) => p.id === g.playerId);
  if (!me || (me.inMatch && room.phase !== 'LOBBY' && room.phase !== 'GAME_OVER')) return;
  const want = loadoutIds(useProfile.getState().loadout);
  const key = want.join('|');
  // Public looks omit the kill effect slot; my own kill effect comes back in my private state.
  const shown = publicLook(me.look ?? []).join('|') === publicLook(want).join('|') && (g.priv?.killFx ?? null) === killFxOfLook(want);
  if (shown || cosmeticPending === key) return;
  cosmeticPending = key;
  void g.transport.request(C2S.setCosmetics, { look: want }).then(() => {
    cosmeticPending = '';
  });
}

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
      syncCosmetics();
      processGameOver(s, get().playerId, get().mode === 'practice');
      if (s.emotes?.length) {
        const cur = get().emotes;
        const next = { ...cur };
        let changed = false;
        for (const e of s.emotes) {
          const local = e.at - offset;
          if (!cur[e.playerId] || local - cur[e.playerId] > 500) {
            next[e.playerId] = local;
            changed = true;
          }
        }
        if (changed) set({ emotes: next });
      }
    },
    onPrivate(p) {
      const prev = get().priv;
      const newRound = !prev || prev.round !== p.round || (prev.role === null && p.role !== null);
      set({ priv: p, playerId: p.playerId });
      if (newRound) set({ draftTarget: p.target ? { anchor: p.target.anchor, rotation: p.target.rotation, cells: p.target.cells } : null, aimCycle: 0, aimCount: null, targetSync: 'idle' });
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
    audio.setMusicState(musicFor(s, get().playerId));
    switch (s.phase) {
      case 'COUNTDOWN':
        cameraFx.clear();
        break;
      case 'ROLE_ASSIGNMENT':
        // Same sound for every role so nobody in the same room can hear who the destroyer is.
        audio.play('role');
        if (s.suddenDeath && !prev?.suddenDeath) setTimeout(() => audio.play('suddenDeath'), 350);
        set({ draftTarget: null, aimCycle: 0, aimCount: null, hoverCell: null, hoverPoint: null, targetSync: 'idle' });
        break;
      case 'MOVEMENT':
        audio.play('roundStart');
        break;
      case 'FREEZE':
        audio.heartbeat(false);
        audio.play('freeze');
        break;
      case 'REVEAL':
        audio.play('materialize');
        break;
      case 'DANGER':
        audio.heartbeat(true);
        break;
      case 'COLLAPSE': {
        // The destruction effect plays its own layered sound at the break.
        audio.heartbeat(false);
        const victims = s.destruction?.eliminated ?? [];
        setTimeout(() => {
          if (victims.length) audio.play(victims.length > 1 ? 'multiElim' : 'fall');
        }, COLLAPSE_BREAK_MS);
        break;
      }
      case 'ROUND_RESULT': {
        const last = s.history[s.history.length - 1];
        const fallen = last ? [...last.eliminated, ...last.fellDuringMove] : [];
        if (me && fallen.includes(me.id)) audio.play('eliminated');
        else if (s.aliveCount === 2 && (prev?.aliveCount ?? 0) > 2) audio.play('finalRound');
        else if (me?.alive && me.inMatch) audio.play('survived');
        if (s.moments.length) setTimeout(() => audio.play('moment'), 450);
        break;
      }
      case 'FINAL_COUNTDOWN':
        audio.heartbeat(false);
        audio.play('showdown');
        break;
      case 'FINAL_DUEL':
        audio.play('fight');
        break;
      case 'FINAL_RESULT': {
        audio.showdownIntensity = 0;
        const id = get().playerId;
        const b = s.brawls.find((x) => x.fighters.some((f) => f.id === id)) ?? s.brawls[0];
        const r = b?.result;
        if (r?.winnerId) {
          setTimeout(() => audio.play('fall'), 150);
          if (r.winnerId === id) setTimeout(() => audio.play('winner'), 700);
          else if (id && b.fighters.some((f) => f.id === id)) setTimeout(() => audio.play('eliminated'), 700);
        } else audio.play('draw');
        break;
      }
      case 'GAME_OVER':
        audio.heartbeat(false);
        if (prev?.phase === 'FINAL_RESULT') break; // the showdown result already played its sting
        if (s.gameOver?.draw) audio.play('draw');
        else if (s.gameOver?.winnerId === get().playerId) audio.play('winner');
        else audio.play('gameover');
        break;
    }
    if (prev?.mapId !== s.mapId || (prev?.phase === 'LOBBY') !== (s.phase === 'LOBBY')) audio.setWorld(s.phase === 'LOBBY' ? null : s.mapId);
  }

  const scheduleSync = () => {
    if (syncTimer) clearTimeout(syncTimer);
    set({ targetSync: 'pending' });
    syncTimer = setTimeout(async () => {
      const { room, draftTarget, priv } = get();
      if (!room || room.phase !== 'MOVEMENT' || priv?.role !== 'destroyer') return;
      const sent = draftTarget;
      // The exact blocks shown in the preview are sent; the server validates the same set with the same function.
      const r = await get().request(C2S.setTargets, sent ? { round: room.round, anchor: sent.anchor, rotation: sent.rotation, cells: sent.cells } : { round: room.round, anchor: null, rotation: 0 }, true);
      if (get().draftTarget !== sent) return; // a newer placement is on its way
      if (r.ok) return set({ targetSync: 'ok' });
      // Rejected (lock, round over, rate limit…): never pretend a target is set — fall back to what
      // the server actually holds and tell the player.
      const held = get().priv?.target;
      set({ draftTarget: held ? { anchor: held.anchor, rotation: held.rotation, cells: held.cells } : null, targetSync: 'error' });
      audio.play('deny');
      get().toast(getT().errors[r.error] ?? getT().errors.INVALID_TARGET, 'error');
    }, 80);
  };

  /** Starts/stops local prediction when the secret movement phase begins/ends. */
  function syncMovement() {
    const { room, playerId, transport, priv } = get();
    const me = room?.players.find((p) => p.id === playerId);
    const should = !!room && !!transport && room.phase === 'MOVEMENT' && !!me?.inMatch && !!me.alive && !!me.position && priv?.round === room.round && priv.role !== null;
    if (should) {
      // Random Madness: the round's public rule changes speed / stamina / Edge Falling exactly as on the server.
      const mod = room!.roundInfo?.modifier ?? null;
      const mv = modifierMove(mod);
      const edge = edgeFallingFor(room!.settings.edgeFalling !== false, mod);
      movement.start(
        room!.round,
        me!.position![0],
        me!.position![1],
        {
          speed: (MOVE_CONFIG.speeds[room!.settings.moveSpeed] ?? MOVE_CONFIG.speeds.normal) * mv.speedMul,
          sprintEnabled: room!.settings.sprint,
          board: { size: room!.gridSize, holes: new Set(room!.holes) },
          // Same barrier as the server: derived from the map's deterministic ORIGINAL layout.
          barrier: !edge ? exteriorCells(room!.gridSize, layoutHoles(WORLDS[room!.mapId].layout, room!.gridSize)) : null,
          ...(mv.staminaMax !== undefined ? { staminaMax: mv.staminaMax } : {}),
        },
        transport!,
      );
    } else if (movement.active && (!room || room.phase !== 'MOVEMENT')) {
      movement.stop();
    }
  }
  movement.onStep = () => audio.play('step');
  movement.onSprintStart = () => audio.play('sprint');
  movement.onSprintDenied = () => audio.play('sprintEmpty');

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
    draftTarget: null,
    aimCycle: 0,
    aimCount: null,
    targetSync: 'idle',
    hoverPoint: null,
    hoverCell: null,
    targetConfirmAt: 0,
    toasts: [],
    emotes: {},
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

    startPractice(bots, settings, scheduler) {
      get().transport?.close();
      sessionStore.clear();
      set({ mode: 'practice', room: null, priv: null, transport: null, connectError: null });
      const t = new LocalTransport(handlers, useSettings.getState().name, bots, settings, scheduler);
      set({ transport: t, playerId: t.playerId });
      void t.request(C2S.setCosmetics, { look: loadoutIds(useProfile.getState().loadout) });
      t.request(C2S.startMatch, {});
    },

    async leave() {
      const { transport } = get();
      if (transport) await transport.request(C2S.leaveRoom, {});
      if (transport?.kind === 'practice') transport.close();
      sessionStore.clear();
      history.replaceState(null, '', location.pathname);
      movement.stop();
      set({ room: null, priv: null, playerId: null, draftTarget: null, ...(transport?.kind === 'practice' ? { transport: null, mode: null, status: 'idle' as const } : {}) });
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

    targetLocked() {
      const lock = get().room?.targetLockAt;
      return lock != null && serverNow() >= lock;
    },

    clickCell(cell, point = null) {
      const s = get();
      if (!s.canTarget() || !s.priv?.attackType) return;
      if (s.targetLocked()) {
        audio.play('deny');
        return s.toast(getT().errors.TARGET_LOCKED, 'error');
      }
      // Same shared geometry + validation as the server (1 … capacity standing blocks inside the shape).
      const pick = pickPlacement(s.priv.attackType, cell, point, s.board()!, s.aimCycle, s.aimN());
      if (!pick) {
        audio.play('deny');
        return s.toast(getT().noValidArea, 'error');
      }
      audio.play(s.draftTarget ? 'targetMove' : 'target');
      set({ draftTarget: { anchor: pick.anchor, rotation: pick.rotation, cells: pick.cells, cell, point }, targetConfirmAt: Date.now() });
      scheduleSync();
    },

    setHover(cell, point = null) {
      const h = get().hoverCell;
      const p = get().hoverPoint;
      const sameCell = h === cell || (h && cell && h[0] === cell[0] && h[1] === cell[1]);
      // Re-render only when the preferred side can change (pointer crossed into another quarter).
      const q = (v: [number, number] | null) => (v ? `${Math.round(v[0] * 2)},${Math.round(v[1] * 2)}` : '');
      if (sameCell && q(p) === q(point ?? null)) return;
      set({ hoverCell: cell, hoverPoint: point ?? null, ...(sameCell ? {} : { aimCycle: 0 }) });
    },

    rotateAim() {
      const s = get();
      if (!s.canTarget() || !s.priv?.attackType) return;
      const aimCycle = s.aimCycle + 1;
      set({ aimCycle });
      audio.play('select');
      const d = s.draftTarget;
      if (d?.cell && !s.targetLocked()) {
        const pick = pickPlacement(s.priv.attackType, d.cell, d.point ?? null, s.board()!, aimCycle, s.aimN());
        if (pick && cellsKey(pick.cells) !== cellsKey(d.cells)) {
          set({ draftTarget: { ...d, anchor: pick.anchor, rotation: pick.rotation, cells: pick.cells }, targetConfirmAt: Date.now() });
          scheduleSync();
        }
      }
    },

    aimN() {
      const s = get();
      // P15: several destroyers share a budget — the server tells me my own cap (never more than the shape).
      const cap = s.priv?.attackType ? Math.min(attackSize(s.priv.attackType), s.priv.attackCap ?? Infinity) : 1;
      return Math.max(1, Math.min(cap, s.aimCount ?? cap));
    },

    changeAimCount(delta) {
      const s = get();
      if (!s.canTarget() || !s.priv?.attackType) return;
      const cap = Math.min(attackSize(s.priv.attackType), s.priv.attackCap ?? Infinity);
      const n = Math.max(1, Math.min(cap, s.aimN() + delta));
      if (n === s.aimN()) return audio.play('deny');
      set({ aimCount: n === cap ? null : n, aimCycle: 0 });
      audio.play('select');
      const d = s.draftTarget;
      if (d?.cell && !s.targetLocked()) {
        const pick = pickPlacement(s.priv.attackType, d.cell, d.point ?? null, s.board()!, 0, n);
        if (pick && cellsKey(pick.cells) !== cellsKey(d.cells)) {
          set({ draftTarget: { ...d, anchor: pick.anchor, rotation: pick.rotation, cells: pick.cells }, targetConfirmAt: Date.now() });
          scheduleSync();
        }
      }
    },

    clearTarget() {
      if (!get().canTarget() || get().targetLocked()) return;
      set({ draftTarget: null });
      scheduleSync();
    },
  };
});

/** Current server-synchronized time in ms. */
export const serverNow = (): number => Date.now() + useGame.getState().clockOffset;

// Equipping something in the Avatar Studio / Locker while in a room's lobby updates the server right away.
useProfile.subscribe((p, prev) => {
  if (p.loadout !== prev.loadout) syncCosmetics();
});
