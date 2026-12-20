import { describe, expect, it } from 'vitest';
import { RoleManager } from './engine/RoleManager';
import { GameBalanceConfig } from './balance';
import { GameEngine } from './engine/GameEngine';
import type { Scheduler, TimerHandle } from './engine/infra';
import type { PublicRoomState } from './types';

/** Gameplay Refinement — weighted random destroyer selection (server only). */
const rngFrom = (seed: number) => {
  let a = seed >>> 0;
  return (max: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return max <= 1 ? 0 : Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * max);
  };
};
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

describe('weighted destroyer selection', () => {
  it('first round: everyone has the same weight', () => {
    const rm = new RoleManager(rngFrom(1));
    for (const id of ids(6)) expect(rm.weight(id)).toBe(1);
  });

  it('waiting raises the weight (1 + wait × 0.75), capped at 6; the destroyer drops back to 1', () => {
    const rm = new RoleManager(() => 0); // always the first eligible player (sorted)
    const players = ids(3);
    rm.pickDestroyer(players, 1); // p0
    expect(rm.weight('p0')).toBe(1);
    expect(rm.weight('p1')).toBe(1 + GameBalanceConfig.roles.waitWeight);
    for (let r = 2; r < 30; r++) rm.pickDestroyer(['p0', 'p1'], r); // p2 sits out but stays alive in our bookkeeping only when passed
    const snap = rm.snapshot();
    expect(snap.get('p2')!.wait).toBe(1); // only counted while alive
    const long = new RoleManager(() => 0);
    for (let r = 1; r <= 20; r++) long.pickDestroyer(['a', 'z'], r);
    expect(long.weight('z')).toBeLessThanOrEqual(GameBalanceConfig.roles.maxWeight);
  });

  it('never more than 2 rounds in a row (100 000 draws for every player count 2–10)', () => {
    for (const n of [2, 3, 4, 5, 6, 8, 10]) {
      const rm = new RoleManager(rngFrom(n));
      const players = ids(n);
      let prev = '';
      let streak = 0;
      let maxStreak = 0;
      const counts = new Map(players.map((p) => [p, 0]));
      for (let r = 1; r <= 100_000; r++) {
        const d = rm.pickDestroyer(players, r);
        counts.set(d, counts.get(d)! + 1);
        streak = d === prev ? streak + 1 : 1;
        prev = d;
        maxStreak = Math.max(maxStreak, streak);
      }
      expect(maxStreak).toBeLessThanOrEqual(GameBalanceConfig.roles.maxConsecutive);
      // Long-run shares stay equal (within 1.5 percentage points of 1/n).
      for (const c of counts.values()) expect(Math.abs(c / 100_000 - 1 / n)).toBeLessThan(0.015);
    }
  });

  it('still random, not a rotation: the longest-waiting player is often NOT the one drawn', () => {
    const rm = new RoleManager(rngFrom(42));
    const players = ids(6);
    let notLongest = 0;
    for (let r = 1; r <= 5000; r++) {
      const snap = rm.snapshot();
      const maxWait = Math.max(...players.map((p) => snap.get(p)?.wait ?? 0));
      const d = rm.pickDestroyer(players, r);
      if ((snap.get(d)?.wait ?? 0) < maxWait) notLongest++;
    }
    expect(notLongest / 5000).toBeGreaterThan(0.3);
  });

  it('eliminated players leave the pool; with one other survivor the streak cap still applies', () => {
    const rm = new RoleManager(rngFrom(7));
    for (let r = 1; r <= 50; r++) expect(['p1', 'p3']).toContain(rm.pickDestroyer(['p1', 'p3'], r));
    const only = new RoleManager(() => 0);
    expect(only.pickDestroyer(['p0', 'p1'], 1)).toBe('p0');
    expect(only.pickDestroyer(['p0', 'p1'], 2)).toBe('p0');
    expect(only.pickDestroyer(['p0', 'p1'], 3)).toBe('p1'); // p0 is excluded after two in a row
  });

  it('counters reset between matches and are never part of any state sent to clients', () => {
    class Sched implements Scheduler {
      t = 0;
      q: { at: number; fn: () => void }[] = [];
      now = () => this.t;
      setTimeout = (fn: () => void, ms: number) => {
        this.q.push({ at: this.t + ms, fn });
        return this.q.length as unknown as TimerHandle;
      };
      clearTimeout = () => {};
      run(ms: number) {
        const end = this.t + ms;
        for (;;) {
          this.q.sort((a, b) => a.at - b.at);
          const n = this.q[0];
          if (!n || n.at > end) break;
          this.q.shift();
          this.t = n.at;
          n.fn();
        }
        this.t = end;
      }
    }
    const sched = new Sched();
    const payloads: string[] = [];
    const e = new GameEngine({
      code: 'ROLE01',
      settings: { gridSize: 6 },
      scheduler: sched,
      rng: rngFrom(3),
      output: { toAll: (s: PublicRoomState) => payloads.push(JSON.stringify(s)), toPlayer: (_id, p) => payloads.push(JSON.stringify(p)), toPlayerMove: () => {} },
    });
    e.addMember('p0', 'A');
    e.addBot('p0');
    e.addBot('p0');
    e.startMatch('p0');
    for (let i = 0; i < 4000 && e.phase !== 'GAME_OVER'; i++) sched.run(100);
    expect([...e.roles.snapshot().values()].some((r) => r.total > 0)).toBe(true);
    expect(e.playAgain('p0')).toBe(e.gameOver?.ceremony ? 'CEREMONY_RUNNING' : null); // the victory ceremony runs first
    if (e.gameOver?.ceremony) sched.run(e.gameOver.ceremony.ms);
    if (e.phase === 'GAME_OVER') expect(e.playAgain('p0')).toBeNull();
    expect(e.roles.snapshot().size).toBe(0);
    for (const p of payloads) expect(p).not.toMatch(/"(weight|wait|streak|lastRound|roundsWithoutDestroyer)"/);
  });
});
