import {
  C2S,
  RoleManager,
  exteriorCells,
  initialMoveState,
  layoutHoles,
  resolveAttack,
  stepMovement,
  MOVE_CONFIG,
  TICK_MS,
  WORLDS,
  type AckResult,
  type AttackType,
  type MapId,
  type MoveRules,
  type PublicRoomState,
} from '@bb/shared';
import { useGame } from '../store/game';
import type { Transport } from '../net/transport';

/**
 * Polish Lab helpers (dev only). Everything here runs the SAME shared code as the server — attack
 * validation, movement physics + Edge Falling barrier, weighted destroyer selection — on local data.
 */

let timers: ReturnType<typeof setInterval>[] = [];
export function stopLabTools() {
  timers.forEach(clearInterval);
  timers = [];
}

/** Local "server" for target placement: validates with the shared resolveAttack exactly like GameEngine. */
function targetTransport(type: AttackType): Transport {
  return {
    kind: 'practice',
    async request<T>(event: string, payload: unknown): Promise<AckResult<T>> {
      if (event !== C2S.setTargets) return { ok: true, data: null as T };
      const { room } = useGame.getState();
      const p = payload as { anchor: [number, number] | null; rotation: number; cells?: [number, number][] };
      if (!room) return { ok: false, error: 'NOT_IN_ROOM' };
      if (!p.anchor) {
        useGame.setState((s) => ({ priv: s.priv && { ...s.priv, target: null } }));
        return { ok: true, data: null as T };
      }
      const res = resolveAttack(type, p.anchor, p.rotation, { size: room.gridSize, holes: new Set(room.holes) }, p.cells);
      if (!res.ok) return { ok: false, error: 'INVALID_TARGET' };
      useGame.setState((s) => ({ priv: s.priv && { ...s.priv, target: { anchor: p.anchor!, rotation: p.rotation, cells: res.cells } } }));
      return { ok: true, data: null as T };
    },
    send() {},
    close() {},
  };
}

/** Destroyer targeting on a local board; `removeFraction` knocks out random blocks to create invalid areas. */
export function startTargetingLab(base: PublicRoomState, type: AttackType, removeFraction: number) {
  stopLabTools();
  const holes = new Set(base.holes);
  for (let x = 0; x < base.gridSize; x++)
    for (let y = 0; y < base.gridSize; y++) if (Math.random() < removeFraction) holes.add(`${x},${y}`);
  const room: PublicRoomState = {
    ...base,
    phase: 'MOVEMENT',
    phaseEndsAt: null,
    phaseDuration: 0,
    attackType: type,
    holes: [...holes],
    // Dummies off the board so every block is clickable in the preview.
    players: base.players.map((p) => ({ ...p, position: p.id === 'me' ? p.position : null })),
  };
  useGame.setState({
    room,
    transport: targetTransport(type),
    priv: { playerId: 'me', round: room.round, role: 'destroyer', attackType: type, target: null },
    draftTarget: null,
    aimCycle: 0,
    aimCount: null,
    targetSync: 'idle',
    phaseStartLocal: Date.now(),
  });
}

/** Edge Falling preview: a character walks straight out over the outer edge with the setting ON / OFF. */
export function runEdgeLab(base: PublicRoomState, mapId: MapId, edgeFalling: boolean, onDone: (text: string) => void) {
  stopLabTools();
  const size = base.gridSize;
  const holes = layoutHoles(WORLDS[mapId].layout, size);
  const board = { size, holes };
  const rules: MoveRules = {
    speed: MOVE_CONFIG.speeds.normal,
    sprintEnabled: true,
    board,
    barrier: edgeFalling ? null : exteriorCells(size, holes),
  };
  const y = Math.floor(size / 2);
  let x = size - 2;
  while (x > 0 && board.holes.has(`${x},${y}`)) x--;
  let st = initialMoveState(x, y);
  let seq = 0;
  let t = 0;
  const room0: PublicRoomState = { ...base, phase: 'ROLE_ASSIGNMENT', holes: [...holes], settings: { ...base.settings, edgeFalling } };
  timers.push(
    setInterval(() => {
      // Walk out to the right, slightly diagonal (shows sliding along the barrier when OFF).
      st = stepMovement(st, { s: ++seq, x: 1, y: 0.35, r: false }, rules);
      t += TICK_MS;
      const players = room0.players.map((p) => (p.id === 'me' ? { ...p, position: [st.x, st.y] as [number, number], alive: !st.fallen } : { ...p, position: null }));
      useGame.setState({ room: { ...room0, players }, phaseStartLocal: Date.now() });
      if (st.fallen || t > 2500) {
        stopLabTools();
        onDone(edgeFalling ? `ON: ${st.fallen ? 'fell off the edge ✓' : 'did NOT fall ✗'} (x=${st.x.toFixed(2)})` : `OFF: ${st.fallen ? 'FELL ✗' : `stopped at the barrier ✓ x=${st.x.toFixed(2)}, slid to y=${st.y.toFixed(2)}`}`);
      }
    }, TICK_MS),
  );
}

/** Weighted destroyer selection on the real RoleManager (server code) — shares and streaks. */
export function simulateRoles(players: number, picks = 20_000) {
  let a = 12345;
  const rng = (max: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return max <= 1 ? 0 : Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * max);
  };
  const rm = new RoleManager(rng);
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const count = new Map(ids.map((id) => [id, 0]));
  let last = '';
  let streak = 0;
  let maxStreak = 0;
  let repeats = 0;
  for (let r = 1; r <= picks; r++) {
    const d = rm.pickDestroyer(ids, r);
    count.set(d, count.get(d)! + 1);
    if (d === last) {
      streak++;
      repeats++;
    } else streak = 1;
    maxStreak = Math.max(maxStreak, streak);
    last = d;
  }
  const shares = ids.map((id) => (count.get(id)! / picks) * 100);
  return {
    shares: shares.map((s) => s.toFixed(1)).join(' / '),
    maxStreak,
    repeatPct: ((repeats / picks) * 100).toFixed(1),
  };
}
