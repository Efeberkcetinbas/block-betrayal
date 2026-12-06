import { describe, expect, it } from 'vitest';
import { DESTRUCTION_EFFECTS, PresentationConfig, computeMoments, distToCell, pickEffect, type DestructionEffectId } from './presentation';
import { DEFAULT_TIMINGS } from './constants';
import { TICK_MS } from './movement';
import { GameEngine } from './engine/GameEngine';
import type { Scheduler, TimerHandle } from './engine/infra';
import type { PublicRoomState } from './types';

let seed = 7;
const rng = (n: number) => {
  seed = (seed * 16807) % 2147483647;
  return seed % n;
};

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
}

describe('destruction effect choice (presentation only)', () => {
  it('rotates: an effect never repeats within the no-repeat window', () => {
    const recent: DestructionEffectId[] = [];
    for (let i = 0; i < 300; i++) {
      const e = pickEffect(recent, rng);
      expect(recent.slice(-PresentationConfig.effects.noRepeatWindow)).not.toContain(e.id);
      expect(Number.isInteger(e.seed)).toBe(true);
      recent.push(e.id);
    }
    // Every effect shows up.
    expect(new Set(recent).size).toBe(DESTRUCTION_EFFECTS.length);
  });
});

describe('gameplay moments (server-verified)', () => {
  const base = { eliminatedCount: 0, aliveAfter: 4, aliveBefore: 4, trails: new Map(), movementEndedAt: 10_000 };
  it('close call: a survivor standing right at the edge of a destroyed block', () => {
    expect(distToCell([3.62, 3], [3, 3])).toBeCloseTo(0.12, 5);
    const m = computeMoments({ ...base, survivors: { a: [3.62, 3], b: [5, 5] }, destroyed: [[3, 3]] });
    expect(m.all).toContainEqual({ kind: 'closeCall', playerIds: ['a'] });
  });
  it('last second escape: stood on a destroyed block inside the window, not before it', () => {
    const trails = new Map([
      ['late', [{ t: 9_200, x: 3, y: 3 }, { t: 9_900, x: 4.5, y: 3 }]],
      ['early', [{ t: 7_000, x: 3, y: 3 }, { t: 9_900, x: 5, y: 3 }]],
    ]);
    const m = computeMoments({ ...base, survivors: { late: [4.6, 3], early: [5, 3] }, destroyed: [[3, 3]], trails });
    expect(m.all.find((x) => x.kind === 'lastSecond')?.playerIds).toEqual(['late']);
  });
  it('elimination counts, final two and the per-round limit', () => {
    expect(computeMoments({ ...base, survivors: { a: [0, 0], b: [4, 4] }, destroyed: [[2, 2]], eliminatedCount: 2, aliveAfter: 2, aliveBefore: 4 }).all.map((x) => x.kind)).toEqual(['finalTwo', 'doubleElim']);
    expect(computeMoments({ ...base, survivors: { a: [0, 0] }, destroyed: [], eliminatedCount: 3, aliveAfter: 1, aliveBefore: 4 }).all[0].kind).toBe('finalSurvivor');
    const many = computeMoments({ ...base, survivors: { a: [3.6, 3], b: [2.4, 3], c: [9, 9] }, destroyed: [[3, 3]], eliminatedCount: 4, aliveAfter: 3, aliveBefore: 7 });
    expect(many.announced.length).toBeLessThanOrEqual(PresentationConfig.moments.maxPerRound);
    expect(many.announced[0].kind).toBe('multiElim');
  });
});

describe('engine integration', () => {
  const setup = (n: number, fxSeed?: number) => {
    const sched = new FakeScheduler();
    const pub: PublicRoomState[] = [];
    const e = new GameEngine({
      code: 'FX0001',
      settings: { gridSize: 6, moveSeconds: 0 },
      scheduler: sched,
      rng,
      output: { toAll: (s) => pub.push(s), toPlayer: () => {}, toPlayerMove: () => {} },
    });
    if (fxSeed !== undefined) (e as unknown as { fxSeed: number }).fxSeed = fxSeed;
    for (let i = 0; i < n; i++) e.addMember(`p${i}`, `P${i}`);
    return { e, sched, pub };
  };

  it('the effect is chosen at the freeze but only published from REVEAL; moments only at ROUND_RESULT', () => {
    const { e, sched, pub } = setup(3);
    e.startMatch('p0');
    for (let i = 0; i < 400 && e.phase !== 'ROUND_RESULT'; i++) sched.advance(50);
    for (const s of pub) {
      if (['LOBBY', 'COUNTDOWN', 'ROLE_ASSIGNMENT', 'MOVEMENT', 'FREEZE'].includes(s.phase)) expect(s.effect).toBeNull();
      if (s.phase !== 'ROUND_RESULT') expect(s.moments).toEqual([]);
    }
    const reveal = pub.find((s) => s.phase === 'REVEAL')!;
    expect(DESTRUCTION_EFFECTS).toContain(reveal.effect!.id);
    // Same effect object in every later phase of the round (every client gets the same one).
    for (const s of pub.filter((x) => ['DANGER', 'COLLAPSE', 'ROUND_RESULT'].includes(x.phase))) expect(s.effect).toEqual(reveal.effect);
    expect(pub[pub.length - 1].history[0].effect).toBe(reveal.effect!.id);
  });

  it('effects never change the game: different effect choices → identical rounds, eliminations and winner', () => {
    const play = (fxSeed: number) => {
      seed = 99;
      const { e, sched } = setup(1, fxSeed);
      for (let i = 0; i < 3; i++) e.addBot('p0');
      e.startMatch('p0');
      for (let i = 0; i < 6000 && e.phase !== 'GAME_OVER'; i++) sched.advance(100);
      return {
        effects: e.history.map((h) => h.effect),
        outcome: JSON.stringify({ h: e.history.map((h) => [h.round, h.attackType, h.eliminated, h.fellDuringMove, h.blocksDestroyed]), w: e.gameOver?.winnerId, r: e.gameOver?.rounds }),
      };
    };
    const a = play(1);
    const b = play(987654);
    expect(a.effects).not.toEqual(b.effects); // the presentation differed…
    expect(a.outcome).toBe(b.outcome); // …the game did not.
  });

  it('last-second escape is detected from the server trail (and counted as a close call)', () => {
    const { e, sched, pub } = setup(3);
    e.startMatch('p0');
    sched.advance(DEFAULT_TIMINGS.countdown + DEFAULT_TIMINGS.roleAssignment);
    expect(e.phase).toBe('MOVEMENT');
    const cur = e.current!;
    const d = cur.destroyerId;
    const runner = [...cur.movers.keys()].find((id) => id !== d)!;
    const st = cur.movers.get(runner)!.state;
    const cell: [number, number] = [Math.round(st.x), Math.round(st.y)];
    expect(e.setTarget(d, e.round, cell, 0)).toBeNull();
    // Walk toward the board centre during the last ~0.8 s only.
    const dx = 2.5 - st.x;
    const dy = 2.5 - st.y;
    const len = Math.hypot(dx, dy) || 1;
    const ticks = Math.round((cur.moveSeconds * 1000) / TICK_MS);
    let s = 0;
    for (let i = 0; i < ticks - 1; i++) {
      const walking = i >= ticks - 17;
      e.applyMoveInputs(runner, e.round, [{ s: ++s, x: walking ? dx / len : 0, y: walking ? dy / len : 0, r: walking }]);
      sched.advance(TICK_MS);
    }
    for (let i = 0; i < 200 && e.phase !== 'ROUND_RESULT'; i++) sched.advance(50);
    const res = pub[pub.length - 1];
    expect(res.phase).toBe('ROUND_RESULT');
    expect(res.players.find((p) => p.id === runner)!.alive).toBe(true);
    const escape = res.moments.find((m) => m.kind === 'lastSecond');
    expect(escape?.playerIds).toContain(runner);
    expect((e as unknown as { stats: Map<string, { closeCalls: number }> }).stats.get(runner)!.closeCalls).toBe(1);
    // The trail itself never leaves the server.
    expect(JSON.stringify(pub)).not.toContain('"trails"');
  });
});
