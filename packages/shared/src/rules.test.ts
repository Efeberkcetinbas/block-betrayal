import { describe, expect, it } from 'vitest';
import {
  computeSpawns,
  gridSizeForPlayers,
  reachable,
  resolveDestruction,
  sanitizeName,
  shortestPath,
} from './rules';
import { ATTACK_TYPES, ROTATIONS, attackCells, attackSize, resolveAttack, validPlacements } from './attacks';
import { computeMoveSeconds, isMatchOverByLimit, pickAttackType, shouldStartSuddenDeath, shrinkRing } from './tempo';
import { GameBalanceConfig } from './balance';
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
    // equal within the 1e-5 state quantum
    expect(Math.hypot(diag.vx, diag.vy)).toBeCloseTo(Math.hypot(straight.vx, straight.vy), 4);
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

  it('never tunnels through a hole even at sprint speed (sub-stepped integration)', () => {
    // A one-block-wide hole column at x=3; sprinting straight across must fall in.
    const holes = Array.from({ length: 8 }, (_, y) => `3,${y}`);
    const st = run(repeat(40, 1, 0, true), initialMoveState(1, 3.5), rules({ board: board(8, holes) }));
    expect(st.fallen).toBe(true);
    expect(st.x).toBeLessThan(3.7);
  });

  it('state is quantized identically on both sides (no reconciliation jitter from rounding)', () => {
    const st = run(repeat(7, 0.37, 0.81, true));
    for (const v of [st.x, st.y, st.vx, st.vy, st.stamina]) expect(Math.round(v * 1e5) / 1e5).toBe(v);
  });

  it('finds walkable paths for bots', () => {
    const p = shortestPath([0, 0], [2, 0], board(5, ['1,0']), 4)!;
    expect(p).toHaveLength(4);
    expect(reachable([2, 2], board(), 1).size).toBe(5);
  });
});

describe('attack shapes', () => {
  it('every shape has the declared size in every rotation', () => {
    for (const type of ATTACK_TYPES)
      for (let r = 0; r < 4; r++) expect(new Set(attackCells(type, [3, 3], r).map((c) => c.join())).size).toBe(attackSize(type));
  });
  it('rotation changes the orientation (double, triple, diagonal)', () => {
    expect(attackCells('double', [2, 2], 0)).not.toEqual(attackCells('double', [2, 2], 1));
    expect(attackCells('triple', [2, 2], 0)).not.toEqual(attackCells('triple', [2, 2], 1));
    expect(attackCells('diagonal', [2, 2], 0)).not.toEqual(attackCells('diagonal', [2, 2], 1));
    expect(ROTATIONS.single).toBe(1);
    expect(ROTATIONS.cross).toBe(1);
  });
  it('flexible targets: the shape is a maximum; placements only need one standing block on the board', () => {
    expect(resolveAttack('single', [1, 1], 0, board()).ok).toBe(true);
    expect(resolveAttack('single', [1, 1], 0, board(5, ['1,1']))).toMatchObject({ ok: false, reason: 'NOT_STANDING' });
    // Arms leaving the board are simply not part of the target.
    expect(resolveAttack('cross', [0, 0], 0, board())).toMatchObject({ ok: true, cells: [[0, 0], [1, 0], [0, 1]] });
    expect(resolveAttack('cross', [2, 2], 0, board())).toMatchObject({ ok: true });
    expect(resolveAttack('square', [4, 4], 0, board())).toMatchObject({ ok: true, cells: [[4, 4]] });
    // A double next to a destroyed block destroys the one standing block.
    expect(resolveAttack('double', [1, 1], 0, board(5, ['2,1']))).toMatchObject({ ok: true, cells: [[1, 1]] });
    // Entirely off the board or entirely destroyed: invalid.
    expect(resolveAttack('double', [1, 1], 0, board(5, ['1,1', '2,1']))).toMatchObject({ ok: false });
    expect(resolveAttack('single', [-1, 0], 0, board())).toMatchObject({ ok: false });
  });
  it('validPlacements only lists legal placements', () => {
    for (const type of ATTACK_TYPES) {
      const all = validPlacements(type, board(6, ['2,2']));
      expect(all.length).toBeGreaterThan(0);
      for (const p of all) expect(resolveAttack(type, p.anchor, p.rotation, board(6, ['2,2'])).ok).toBe(true);
    }
  });
  it('classic mode is always a single block; mixed and sudden death follow the weights', () => {
    for (let i = 0; i < 50; i++) expect(pickAttackType('classic', false, rng)).toBe('single');
    const sd = new Set(Array.from({ length: 200 }, () => pickAttackType('classic', true, rng)));
    expect(sd.has('single')).toBe(false); // sudden death = bigger attacks
    const mixed = new Set(Array.from({ length: 400 }, () => pickAttackType('mixed', false, rng)));
    expect(mixed.size).toBe(ATTACK_TYPES.length);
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
  it('dynamic round time follows GameBalanceConfig (alive players, space, stalls, sudden death)', () => {
    const ctx = { alive: 8, board: board(8), stallRounds: 0, matchSeconds: 10, round: 1, suddenDeath: false };
    expect(computeMoveSeconds(ctx)).toBe(12);
    expect(computeMoveSeconds({ ...ctx, alive: 5 })).toBe(9);
    expect(computeMoveSeconds({ ...ctx, alive: 3 })).toBe(6);
    expect(computeMoveSeconds({ ...ctx, alive: 2 })).toBe(6);
    expect(computeMoveSeconds({ ...ctx, stallRounds: 3 })).toBe(11);
    expect(computeMoveSeconds({ ...ctx, matchSeconds: 999, stallRounds: 3, alive: 3 })).toBe(GameBalanceConfig.roundTime.minSeconds);
    expect(computeMoveSeconds({ ...ctx, suddenDeath: true })).toBe(GameBalanceConfig.roundTime.suddenDeathSeconds);
    expect(computeMoveSeconds(ctx, 15)).toBe(15); // host override
    expect(shouldStartSuddenDeath(ctx)).toBe(false);
    expect(shouldStartSuddenDeath({ ...ctx, stallRounds: GameBalanceConfig.suddenDeath.afterStallRounds })).toBe(true);
    expect(shouldStartSuddenDeath({ ...ctx, matchSeconds: GameBalanceConfig.suddenDeath.afterMatchSeconds })).toBe(true);
    expect(isMatchOverByLimit(GameBalanceConfig.match.maxRounds, 0)).toBe(true);
    expect(isMatchOverByLimit(3, 30)).toBe(false);
  });

  it('shrinks the outer ring only while enough blocks remain', () => {
    const ring = shrinkRing(board(8), 2);
    expect(ring).toHaveLength(28);
    for (const [x, y] of ring) expect(x === 0 || y === 0 || x === 7 || y === 7).toBe(true);
    expect(shrinkRing(board(4), 2)).toEqual([]); // would leave fewer than 4 blocks per player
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
    sched.advance(e.current!.moveSeconds * 1000);
    expect(e.phase).toBe('FREEZE');
    expect(pub[pub.length - 1].reveal).toBeNull(); // positions stay secret during the freeze
    sched.advance(DEFAULT_TIMINGS.freeze);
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
    for (let t = 0; t < (cur.moveSeconds * 1000) / 50 - 1; t++) {
      sched.advance(50);
      for (const [id, m] of cur.movers) {
        const p = last.get(id)!;
        expect(Math.hypot(m.state.x - p[0], m.state.y - p[1])).toBeLessThanOrEqual(MOVE_CONFIG.speeds.normal * MOVE_CONFIG.sprintMultiplier * 0.05 + 3e-5); // + quantum
      }
      last = new Map([...cur.movers].map(([id, m]) => [id, [m.state.x, m.state.y]]));
    }
    sched.advance(200 + DEFAULT_TIMINGS.freeze);
    const rev = pub[pub.length - 1].reveal!;
    const moved = [...start].filter(([id, p]) => id.startsWith('bot') && Math.hypot(rev.finals[id][0] - p[0], rev.finals[id][1] - p[1]) > 0.3);
    expect(moved.length).toBeGreaterThan(0);
  });

  const toMovement = (sched: FakeScheduler) => sched.advance(DEFAULT_TIMINGS.countdown + DEFAULT_TIMINGS.roleAssignment);

  it('runs FREEZE → REVEAL → DANGER → COLLAPSE → ROUND_RESULT with the configured timings; secrets gated per phase', () => {
    const { e, sched, pub } = setup(3);
    e.startMatch('p0');
    toMovement(sched);
    const seen: string[] = [];
    let guard = 0;
    while (e.phase !== 'ROUND_RESULT' && guard++ < 400) {
      sched.advance(50);
      const last = pub[pub.length - 1];
      if (seen[seen.length - 1] !== last.phase) {
        seen.push(last.phase);
        if (last.phase === 'MOVEMENT' || last.phase === 'FREEZE') {
          expect(last.reveal).toBeNull();
          expect(last.destruction).toBeNull();
        }
        if (last.phase === 'REVEAL') expect(last.destruction).toBeNull(); // targets only from DANGER
        if (last.phase === 'DANGER') expect(last.destruction!.targets.length).toBeGreaterThan(0);
      }
    }
    expect(seen).toEqual(['MOVEMENT', 'FREEZE', 'REVEAL', 'DANGER', 'COLLAPSE', 'ROUND_RESULT']);
    // The destroyer identity never appears in public state before GAME_OVER.
    expect(JSON.stringify(pub.filter((p) => p.phase !== 'GAME_OVER').map((p) => p.history))).not.toContain('destroyer');
  });

  it('dynamic round length depends on alive players (2 players → 6 s)', () => {
    const { e, sched } = setup(2);
    e.startMatch('p0');
    toMovement(sched);
    expect(e.current!.moveSeconds).toBe(6);
  });

  it('the destroyer places a shape, can move it, and is eliminated by their own attack', () => {
    const { e, sched, priv } = setup(3, { attackMode: 'classic' });
    e.startMatch('p0');
    toMovement(sched);
    const d = e.current!.destroyerId;
    const me = e.current!.movers.get(d)!.state;
    const cell: [number, number] = [Math.round(me.x), Math.round(me.y)];
    expect(e.setTarget(d, e.round, [0, 0], 0)).toBeNull();
    expect(e.setTarget(d, e.round, cell, 0)).toBeNull(); // clicking again moves it
    const other = [...e.current!.movers.keys()].find((id) => id !== d)!;
    expect(e.setTarget(other, e.round, [1, 1], 0)).toBe('NOT_DESTROYER');
    expect(e.setTarget(d, e.round, [99, 0], 0)).toBe('INVALID_TARGET');
    expect(priv[d][priv[d].length - 1].target?.cells).toEqual([cell]);
    sched.advance(e.current!.moveSeconds * 1000 + DEFAULT_TIMINGS.freeze + DEFAULT_TIMINGS.reveal + DEFAULT_TIMINGS.danger + DEFAULT_TIMINGS.collapse + 10);
    expect(e.phase).toBe('ROUND_RESULT');
    expect(e.members.get(d)!.alive).toBe(false);
    expect(e.stats.get(d)!.selfHits).toBe(1);
    expect(e.history[0].eliminated).toContain(d);
  });

  it('target lock rejects changes during the last seconds', () => {
    const { e, sched } = setup(3, { targetLock: true });
    e.startMatch('p0');
    toMovement(sched);
    const d = e.current!.destroyerId;
    expect(e.setTarget(d, e.round, [2, 2], 0)).toBeNull();
    sched.advance((e.current!.moveSeconds - GameBalanceConfig.attacks.lockLastSeconds) * 1000 + 50);
    expect(e.setTarget(d, e.round, [1, 1], 0)).toBe('TARGET_LOCKED');
  });

  it('sudden death starts after stalled rounds, shortens rounds, uses big attacks and announces the shrink a round ahead', () => {
    const { e, sched, pub } = setup(1, { gridSize: 8, attackMode: 'classic' }, 1);
    e.startMatch('p0');
    let sawSd = false;
    for (let i = 0; i < 4000 && e.phase !== 'GAME_OVER'; i++) {
      sched.advance(100);
      const last = pub[pub.length - 1];
      if (last.phase === 'ROLE_ASSIGNMENT' && last.suddenDeath && !sawSd) {
        sawSd = true;
        // Big attacks: whatever was drawn has weight in the sudden-death table for this many players
        // (with 2 alive the duel table deliberately allows single, so "not single" was never guaranteed).
        const w = last.aliveCount <= 2 ? GameBalanceConfig.attacks.suddenDeathDuelWeights : GameBalanceConfig.attacks.suddenDeathWeights;
        expect(w[last.attackType]).toBeGreaterThan(0);
        expect(last.shrink.length).toBeGreaterThan(0); // announced before anyone moves
      }
      if (last.phase === 'MOVEMENT' && last.suddenDeath) expect(e.current!.moveSeconds).toBe(GameBalanceConfig.roundTime.suddenDeathSeconds);
    }
    expect(e.phase).toBe('GAME_OVER');
    const go = e.gameOver!;
    expect(go.durationMs).toBeGreaterThan(0);
    expect(go.rankings).toHaveLength(2);
    for (const r of go.rankings) expect(r.stats).toBeDefined();
    if (!go.draw) expect(go.rankings[0].playerId).toBe(go.winnerId);
    if (e.history.length >= GameBalanceConfig.suddenDeath.afterStallRounds) expect(sawSd || e.history.some((h) => h.eliminated.length)).toBe(true);
  });
});
