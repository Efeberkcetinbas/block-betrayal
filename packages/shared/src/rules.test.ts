import { describe, expect, it } from 'vitest';
import {
  computeSpawns,
  gridSizeForPlayers,
  planningSecondsForRound,
  reachable,
  resolveDestruction,
  sanitizeName,
  shortestPath,
  targetsForRound,
  validatePath,
  validateTargets,
} from './rules';
import { layoutHoles, MAP_IDS, WORLDS } from './maps';
import { settingsPatchSchema } from './schemas';
import { GameEngine } from './engine/GameEngine';
import type { Scheduler, TimerHandle } from './engine/infra';
import type { Cell, PrivateState, PublicRoomState } from './types';

const board = (size = 5, holes: string[] = []) => ({ size, holes: new Set(holes) });
let seed = 1;
const rng = (n: number) => {
  seed = (seed * 16807) % 2147483647;
  return seed % n;
};

describe('path rules', () => {
  it('accepts up to maxMoves orthogonal steps and staying still', () => {
    expect(validatePath([2, 2], [], board(), 4)).toEqual({ ok: true });
    expect(validatePath([2, 2], [[2, 1], [2, 0], [3, 0], [4, 0]], board(), 4)).toEqual({ ok: true });
    expect(validatePath([2, 2], [[2, 3], [2, 2]], board(), 4)).toEqual({ ok: true }); // revisits are allowed
  });
  it('rejects diagonals, jumps, out of bounds, holes and too many moves', () => {
    expect(validatePath([2, 2], [[3, 3]], board(), 4)).toEqual({ ok: false, error: 'INVALID_PATH' });
    expect(validatePath([2, 2], [[2, 4]], board(), 4)).toEqual({ ok: false, error: 'INVALID_PATH' });
    expect(validatePath([0, 0], [[-1, 0]], board(), 4)).toEqual({ ok: false, error: 'INVALID_PATH' });
    expect(validatePath([2, 2], [[2, 1]], board(5, ['2,1']), 4)).toEqual({ ok: false, error: 'INVALID_PATH' });
    expect(validatePath([2, 2], [[2, 1], [2, 0], [3, 0], [4, 0], [4, 1]], board(), 4)).toEqual({ ok: false, error: 'TOO_MANY_MOVES' });
    expect(validatePath([2, 2], [[2.5, 2]] as unknown as Cell[], board(), 4)).toEqual({ ok: false, error: 'INVALID_PATH' });
  });
  it('validates targets', () => {
    expect(validateTargets([[1, 1]], board(), 1)).toEqual({ ok: true });
    expect(validateTargets([[1, 1], [2, 2]], board(), 1)).toEqual({ ok: false, error: 'TOO_MANY_TARGETS' });
    expect(validateTargets([[1, 1]], board(5, ['1,1']), 1)).toEqual({ ok: false, error: 'INVALID_TARGET' });
    expect(validateTargets([[1, 1], [1, 1]], board(), 2)).toEqual({ ok: false, error: 'INVALID_TARGET' });
  });
  it('only final positions on a target are eliminated', () => {
    expect(resolveDestruction({ a: [1, 1], b: [1, 1], c: [2, 1] }, [[1, 1]])).toEqual(['a', 'b']);
    expect(resolveDestruction({ a: [0, 0] }, [[1, 1]])).toEqual([]);
  });
  it('finds shortest paths around holes', () => {
    const p = shortestPath([0, 0], [2, 0], board(5, ['1,0']), 4)!;
    expect(p).toHaveLength(4);
    expect(validatePath([0, 0], p, board(5, ['1,0']), 4)).toEqual({ ok: true });
    expect(shortestPath([0, 0], [4, 4], board(), 4)).toBeNull();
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
    expect(planningSecondsForRound(12, 8, true)).toBeLessThan(12);
    expect(planningSecondsForRound(12, 8, false)).toBe(12);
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
  const setup = (n: number, settings = {}) => {
    const sched = new FakeScheduler();
    const pub: PublicRoomState[] = [];
    const priv: Record<string, PrivateState[]> = {};
    const e = new GameEngine({
      code: 'TEST01',
      settings: { gridSize: 5, ...settings },
      scheduler: sched,
      rng,
      output: { toAll: (s) => pub.push(s), toPlayer: (id, s) => (priv[id] ??= []).push(s) },
    });
    for (let i = 0; i < n; i++) e.addMember(`p${i}`, `Player${i}`);
    return { e, sched, pub, priv };
  };

  it('keeps exactly one timer per room through a whole match', () => {
    const { e, sched } = setup(3);
    e.startMatch('p0');
    for (let i = 0; i < 400 && e.phase !== 'GAME_OVER'; i++) {
      expect(sched.pending).toBeLessThanOrEqual(1);
      sched.advance(500);
    }
    expect(['GAME_OVER', 'PLANNING', 'ROLE_ASSIGNMENT', 'LOCKED', 'REVEAL', 'DESTRUCTION', 'ELIMINATION', 'ROUND_RESULT']).toContain(e.phase);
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

  it('a planning round with no input uses stay-put plans and a random auto target', () => {
    const { e, sched, pub } = setup(3);
    e.startMatch('p0');
    sched.advance(3000 + 2600); // countdown + role assignment
    expect(e.phase).toBe('PLANNING');
    const before = pub[pub.length - 1].players.map((p) => p.position);
    sched.advance(12_000);
    expect(e.phase).toBe('LOCKED');
    sched.advance(3600);
    const reveal = pub[pub.length - 1];
    expect(reveal.phase).toBe('REVEAL');
    expect(reveal.players.map((p) => p.position)).toEqual(before);
    expect(e.destroyerHistory[0].autoTarget).toBe(true);
  });
});
