import { describe, expect, it } from 'vitest';
import {
  computeSpawns,
  gridSizeForPlayers,
  moveSecondsForRound,
  reachable,
  resolveDestruction,
  sanitizeName,
  shortestPath,
  targetsForRound,
  validateTargets,
} from './rules';
import { MOVE_CONFIG, initialMoveState, isSupported, normalizeInput, stepMovement, type MoveRules } from './movement';
import { layoutHoles, MAP_IDS, WORLDS } from './maps';
import { settingsPatchSchema } from './schemas';
import { GameEngine } from './engine/GameEngine';
import type { Scheduler, TimerHandle } from './engine/infra';
import type { MoveSnapshot, PrivateState, PublicRoomState } from './types';
import { DEFAULT_TIMINGS } from './constants';

const board = (size = 5, holes: string[] = []) => ({ size, holes: new Set(holes) });
let seed = 1;
const rng = (n: number) => {
  seed = (seed * 16807) % 2147483647;
  return seed % n;
};

describe('movement physics (shared by server, client prediction and bots)', () => {
  const rules = (over: Partial<MoveRules> = {}): MoveRules => ({ speed: MOVE_CONFIG.speeds.normal, sprintEnabled: true, board: board(8), ...over });
  const run = (inputs: [number, number, boolean][], start = initialMoveState(3.5, 3.5), r = rules()) => {
    let st = start;
    inputs.forEach(([x, y, sp], i) => (st = stepMovement(st, { s: i + 1, x, y, r: sp }, r)));
    return st;
  };
  const repeat = (n: number, x: number, y: number, sp = false) => Array.from({ length: n }, () => [x, y, sp] as [number, number, boolean]);

  it('accelerates smoothly, reaches walking speed and stops smoothly', () => {
    const one = run(repeat(1, 1, 0));
    expect(Math.hypot(one.vx, one.vy)).toBeGreaterThan(0);
    expect(Math.hypot(one.vx, one.vy)).toBeLessThan(MOVE_CONFIG.speeds.normal);
    const full = run(repeat(10, 1, 0));
    expect(full.vx).toBeCloseTo(MOVE_CONFIG.speeds.normal, 5);
    const stopping = run([...repeat(10, 1, 0), [0, 0, false]]);
    expect(stopping.vx).toBeGreaterThan(0); // decelerates, does not snap
    const stopped = run([...repeat(10, 1, 0), ...repeat(6, 0, 0)]);
    expect(stopped.vx).toBe(0);
  });

  it('normalises diagonals: never faster than straight lines', () => {
    const straight = run(repeat(20, 1, 0));
    const diag = run(repeat(20, 1, 1));
    expect(Math.hypot(diag.vx, diag.vy)).toBeCloseTo(Math.hypot(straight.vx, straight.vy), 6);
    const [nx, ny] = normalizeInput(1, 1);
    expect(nx).toBeCloseTo(Math.SQRT1_2, 12);
    expect(ny).toBeCloseTo(Math.SQRT1_2, 12);
    expect(normalizeInput(Number.NaN, 0)).toEqual([0, 0]);
  });

  it('sprint is 1.5× for at most 3 s of stamina, regenerates after a short delay, and can be disabled', () => {
    const sprint = run(repeat(10, 1, 0, true), initialMoveState(0.5, 3.5), rules({ board: board(30) }));
    expect(sprint.vx).toBeCloseTo(MOVE_CONFIG.speeds.normal * MOVE_CONFIG.sprintMultiplier, 5);
    const tick = 1 / MOVE_CONFIG.tickRate;
    const drained = run(repeat(Math.ceil(MOVE_CONFIG.staminaMax / tick) + 4, 1, 0, true), initialMoveState(0.5, 3.5), rules({ board: board(40) }));
    expect(drained.stamina).toBeLessThanOrEqual(tick);
    expect(drained.vx).toBeLessThanOrEqual(MOVE_CONFIG.speeds.normal * MOVE_CONFIG.sprintMultiplier);
    const empty = { ...drained, stamina: 0, regenDelay: MOVE_CONFIG.staminaRegenDelay };
    const wide = rules({ board: board(40) });
    const waiting = run(repeat(Math.floor(MOVE_CONFIG.staminaRegenDelay / tick) - 1, 0, 0), empty, wide);
    expect(waiting.stamina).toBe(0);
    const regen = run(repeat(Math.round((MOVE_CONFIG.staminaRegenDelay + 1) / tick), 0, 0), empty, wide);
    expect(regen.stamina).toBeCloseTo(MOVE_CONFIG.staminaRegenPerSec, 1);
    const disabled = run(repeat(20, 1, 0, true), initialMoveState(0.5, 3.5), rules({ sprintEnabled: false, board: board(30) }));
    expect(disabled.vx).toBeCloseTo(MOVE_CONFIG.speeds.normal, 5);
    expect(disabled.stamina).toBe(MOVE_CONFIG.staminaMax);
  });

  it('falls off the platform edge or into holes; small gaps between blocks never matter', () => {
    expect(isSupported(0.5, 3, board(8))).toBe(true); // seam between two blocks
    expect(isSupported(-0.6, 3, board(8))).toBe(true); // footprint still touches block 0
    expect(isSupported(-0.65, 3, board(8))).toBe(false);
    expect(isSupported(3, 3, board(8, ['3,3']))).toBe(false);
    expect(isSupported(2.55, 3, board(8, ['3,3']))).toBe(true); // touching the neighbour keeps you up
    const off = run(repeat(60, -1, 0), initialMoveState(1, 3));
    expect(off.fallen).toBe(true);
    const frozen = stepMovement(off, { s: 99, x: 1, y: 0, r: false }, rules());
    expect(frozen).toBe(off); // no movement after falling
  });

  it('is deterministic (prediction == server)', () => {
    const seq = [...repeat(7, 1, 0.3, true), ...repeat(5, -0.2, 1), ...repeat(9, 0, 0)];
    expect(run(seq)).toEqual(run(seq));
  });

  it('resolveDestruction uses the footprint after the targets are removed', () => {
    const after = board(6, ['2,2']);
    expect(resolveDestruction({ a: [2, 2], b: [2.1, 1.9], c: [2.55, 2], d: [4, 4] }, after)).toEqual(['a', 'b']);
  });

  it('validates targets', () => {
    expect(validateTargets([[1, 1]], board(), 1)).toEqual({ ok: true });
    expect(validateTargets([[1, 1], [2, 2]], board(), 1)).toEqual({ ok: false, error: 'TOO_MANY_TARGETS' });
    expect(validateTargets([[1, 1]], board(5, ['1,1']), 1)).toEqual({ ok: false, error: 'INVALID_TARGET' });
    expect(validateTargets([[1, 1], [1, 1]], board(), 2)).toEqual({ ok: false, error: 'INVALID_TARGET' });
  });

  it('finds walkable paths for bots', () => {
    const p = shortestPath([0, 0], [2, 0], board(5, ['1,0']), 4)!;
    expect(p).toHaveLength(4);
    expect(reachable([2, 2], board(), 1).size).toBe(5);
  });
});

describe('maps, spawns and settings', () => {
  it('provides six worlds and grid sizes per player count', () => {
    expect(MAP_IDS).toEqual(['grass', 'lava', 'frozen', 'cyber', 'desert', 'space']);
    expect([2, 4, 7, 10].map(gridSizeForPlayers)).toEqual([5, 6, 7, 8]);
    for (const id of MAP_IDS) expect(settingsPatchSchema.safeParse({ map: id }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ map: 'moon' }).success).toBe(false);
  });
  it('spawns everyone on distinct walkable cells, spread apart', () => {
    for (const id of MAP_IDS) {
      for (const size of [5, 6, 7, 8]) {
        const holes = layoutHoles(WORLDS[id].layout, size);
        const spawns = computeSpawns({ size, holes }, 10, rng);
        expect(new Set(spawns.map((c) => c.join())).size).toBe(10);
        for (const c of spawns) expect(holes.has(c.join())).toBe(false);
      }
    }
    const two = computeSpawns(board(7), 2, rng);
    expect(Math.abs(two[0][0] - two[1][0]) + Math.abs(two[0][1] - two[1][1])).toBeGreaterThanOrEqual(10);
  });
  it('sudden death adds targets and shortens planning only when enabled', () => {
    expect(targetsForRound(10, false)).toBe(1);
    expect(targetsForRound(5, true)).toBe(1);
    expect(targetsForRound(6, true)).toBe(2);
    expect(targetsForRound(30, true)).toBe(4);
    expect(moveSecondsForRound(12, 8, true)).toBeLessThan(12);
    expect(moveSecondsForRound(12, 8, false)).toBe(12);
  });
  it('sanitizes nicknames', () => {
    expect(sanitizeName('  Efe  ')).toBe('Efe');
    expect(sanitizeName('<b>x</b>')).toBe('bx/b');
    expect(sanitizeName('a')).toBeNull();
    expect(sanitizeName('x'.repeat(17))).toBeNull();
    expect(sanitizeName(5)).toBeNull();
  });
});

/** Manual scheduler: deterministic engine tests without real time. */
class FakeScheduler implements Scheduler {
  t = 0;
  private q: { at: number; fn: () => void; id: number }[] = [];
  private n = 0;
  now = () => this.t;
  setTimeout = (fn: () => void, ms: number) => {
    const id = ++this.n;
    this.q.push({ at: this.t + ms, fn, id });
    return id as unknown as TimerHandle;
  };
  clearTimeout = (h: TimerHandle) => {
    this.q = this.q.filter((x) => x.id !== (h as unknown as number));
  };
  advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      this.q.sort((a, b) => a.at - b.at);
      const next = this.q[0];
      if (!next || next.at > end) break;
      this.q.shift();
      this.t = next.at;
      next.fn();
    }
    this.t = end;
  }
  get pending() {
    return this.q.length;
  }
}

describe('GameEngine (deterministic)', () => {
  const setup = (n: number, settings = {}, bots = 0) => {
    const sched = new FakeScheduler();
    const pub: PublicRoomState[] = [];
    const priv: Record<string, PrivateState[]> = {};
    const moves: Record<string, MoveSnapshot[]> = {};
    const e = new GameEngine({
      code: 'TEST01',
      settings: { gridSize: 5, ...settings },
      scheduler: sched,
      rng,
      output: {
        toAll: (s) => pub.push(s),
        toPlayer: (id, s) => (priv[id] ??= []).push(s),
        toPlayerMove: (id, m) => (moves[id] ??= []).push(m),
      },
    });
    for (let i = 0; i < n; i++) e.addMember(`p${i}`, `Player${i}`);
    for (let i = 0; i < bots; i++) e.addBot('p0');
    return { e, sched, pub, priv, moves };
  };

  it('one phase timer per room; the simulation tick only exists during MOVEMENT', () => {
    const { e, sched } = setup(1, {}, 3);
    e.startMatch('p0');
    for (let i = 0; i < 2000 && e.phase !== 'GAME_OVER'; i++) {
      expect(sched.pending).toBeLessThanOrEqual(e.phase === 'MOVEMENT' ? 2 : 1);
      sched.advance(250);
    }
    expect(sched.pending).toBeLessThanOrEqual(1);
  });

  it('auto-starts when every human is ready and transfers host', () => {
    const { e } = setup(2);
    expect(e.hostId).toBe('p0');
    e.setLobbyReady('p0', true);
    expect(e.phase).toBe('LOBBY');
    e.setLobbyReady('p1', true);
    expect(e.phase).toBe('COUNTDOWN');
    e.removeMember('p0');
    expect(e.hostId).toBe('p1');
  });

  it('without input players stay put, a random target is chosen, and live positions only go to their owner', () => {
    const { e, sched, pub, moves } = setup(3);
    e.startMatch('p0');
    sched.advance(DEFAULT_TIMINGS.countdown + DEFAULT_TIMINGS.roleAssignment);
    expect(e.phase).toBe('MOVEMENT');
    const before = pub[pub.length - 1].players.map((p) => p.position);
    e.applyMoveInputs('p1', 1, [{ s: 1, x: 1, y: 0, r: false }]);
    sched.advance(e.settings.moveSeconds * 1000);
    expect(e.phase).toBe('REVEAL');
    const reveal = pub[pub.length - 1];
    expect(reveal.players.find((p) => p.id === 'p0')!.position).toEqual(before[0]);
    expect(e.destroyerHistory[0].autoTarget).toBe(true);
    // Every snapshot each player received was their own (one stream per player id).
    expect(Object.keys(moves).sort()).toEqual(['p0', 'p1', 'p2']);
    expect(moves.p1.some((m) => m.seq === 1)).toBe(true);
    expect(moves.p0.every((m) => m.seq === 0)).toBe(true);
  });

  it('bots move with the shared physics during the round (no teleports)', () => {
    const { e, sched, pub } = setup(1, { gridSize: 7 }, 4);
    e.startMatch('p0');
    sched.advance(DEFAULT_TIMINGS.countdown + DEFAULT_TIMINGS.roleAssignment);
    const start = new Map(pub[pub.length - 1].players.map((p) => [p.id, p.position!]));
    const cur = e.current!;
    let last = new Map([...cur.movers].map(([id, m]) => [id, [m.state.x, m.state.y]]));
    for (let t = 0; t < (e.settings.moveSeconds * 1000) / 50 - 1; t++) {
      sched.advance(50);
      for (const [id, m] of cur.movers) {
        const p = last.get(id)!;
        expect(Math.hypot(m.state.x - p[0], m.state.y - p[1])).toBeLessThanOrEqual(MOVE_CONFIG.speeds.normal * MOVE_CONFIG.sprintMultiplier * 0.05 + 1e-9);
      }
      last = new Map([...cur.movers].map(([id, m]) => [id, [m.state.x, m.state.y]]));
    }
    sched.advance(200);
    const rev = pub[pub.length - 1].reveal!;
    const moved = [...start].filter(([id, p]) => id.startsWith('bot') && Math.hypot(rev.finals[id][0] - p[0], rev.finals[id][1] - p[1]) > 0.3);
    expect(moved.length).toBeGreaterThan(0);
  });
});
