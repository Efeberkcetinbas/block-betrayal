import { describe, expect, it } from 'vitest';
import { Brawl, DUEL_GAP, RING_RADIUS, SHOWDOWN, brawlDurationMs, brawlIntervalMs, brawlVisualScale, edgeDistance, ringAngles, ringPosition } from './showdown';
import { GameEngine } from './engine/GameEngine';
import type { Scheduler, TimerHandle } from './engine/infra';
import type { PublicRoomState } from './types';

/** Block Brawl (Party Royale P1): one model for 2–10 players stranded on one block. */

const seeded = (seed = 1) => {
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

/** Drives a brawl: `rate(id, t)` = presses per second; returns the eliminations in order. */
function play(b: Brawl, rate: (id: string, t: number) => number, until = 60_000) {
  const seq = new Map<string, number>();
  const acc = new Map<string, number>();
  b.start(0);
  const outs: { id: string; reason: string; at: number }[] = [];
  for (let t = 0; t <= until && !b.result; t += 50) {
    for (const f of b.active()) {
      const a = (acc.get(f.id) ?? 0) + rate(f.id, t) * 0.05;
      const n = Math.floor(a);
      acc.set(f.id, a - n);
      for (let i = 0; i < n; i++) {
        const s = (seq.get(f.id) ?? 0) + 1;
        seq.set(f.id, s);
        b.press(f.id, s, t);
      }
    }
    outs.push(...b.tick(t));
  }
  return outs;
}

describe('Block Brawl layouts', () => {
  it('2 = face to face, 3 = triangle, 4 = the four sides, 5+ = a balanced circle; nobody overlaps', () => {
    expect(ringAngles(3).map((a) => Math.round((a * 180) / Math.PI))).toEqual([-90, 30, 150]);
    expect(ringAngles(4).map((a) => Math.round((a * 180) / Math.PI))).toEqual([0, 90, 180, 270]);
    for (let n = 3; n <= 10; n++) {
      const ang = ringAngles(n);
      for (let i = 0; i < n; i++) expect(((ang[(i + 1) % n] - ang[i] + 2 * Math.PI) % (2 * Math.PI)) * n).toBeCloseTo(2 * Math.PI, 6); // evenly spaced
      const pos = ang.map((a) => ringPosition([0, 0], a, 0));
      // On the block, and with the brawl-only visual scale no two characters overlap (character ≈ 0.5 wide).
      for (const [x, y] of pos) expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(0.5);
      let minD = Infinity;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) minD = Math.min(minD, Math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1]));
      expect(minD).toBeGreaterThanOrEqual(0.5 * brawlVisualScale(n) * 0.95);
    }
    const two = new Brawl('t', [3, 3], ids(2), { final: true, rng: seeded() });
    const [a, b] = [...two.positions().values()];
    expect(b[0] - a[0]).toBeCloseTo(DUEL_GAP, 6); // already in the duel stance
  });

  it('fair starts: every fighter needs exactly the same progress (= the same press deficit) to fall, for every count', () => {
    for (let n = 2; n <= 10; n++) {
      const b = new Brawl('f', [0, 0], ids(n), { final: true, rng: seeded() });
      for (const f of b.fighters) {
        // progress 0 = start ring, progress 1 = just past the edge IN THAT DIRECTION (normalized per direction).
        const [x1, y1] = ringPosition([0, 0], f.angle, 1);
        expect(Math.hypot(x1, y1)).toBeGreaterThan(edgeDistance(f.angle));
        const [x0, y0] = ringPosition([0, 0], f.angle, 0);
        expect(Math.hypot(x0, y0)).toBeCloseTo(RING_RADIUS, 9);
        expect(f.progress).toBe(0);
      }
    }
  });
});

describe('Block Brawl rules', () => {
  it('clock and elimination intervals come from the central config and leave enough chances for every count', () => {
    expect(brawlDurationMs(2, true)).toBe(SHOWDOWN.duelMs);
    for (let n = 2; n <= 10; n++) {
      const local = brawlDurationMs(n, false);
      expect(local).toBeGreaterThanOrEqual(10_000);
      expect(local).toBeLessThanOrEqual(15_000);
      for (const d of [local, SHOWDOWN.duelMs]) {
        const iv = brawlIntervalMs(n, d);
        if (n <= 2) expect(iv).toBeNull();
        else expect((n - 2) * iv!).toBeLessThan(d); // n−2 eliminations fit before the clock ends
      }
    }
  });

  it('same press gate as the Final Showdown: cap per window, rising seq, phase, fighters only, no presses once out', () => {
    const b = new Brawl('g', [1, 1], ids(4), { final: false, rng: seeded() });
    expect(b.press('p0', 1, 0)).toBe('WRONG_PHASE');
    b.start(0);
    const r = Array.from({ length: 6 }, (_, i) => b.press('p0', i + 1, 10));
    expect(r.filter((x) => x === null)).toHaveLength(b.cap);
    expect(r.filter((x) => x === 'RATE_LIMITED')).toHaveLength(6 - b.cap);
    expect(b.press('p0', 3, 20)).toBe('BAD_PAYLOAD'); // replayed seq
    expect(b.press('spectator', 1, 20)).toBe('NOT_IN_MATCH');
    b.forfeit('p1', 30);
    expect(b.press('p1', 99, 40)).toBe('NOT_ALIVE');
  });

  it('ring stage: pressing less than the group pushes you toward the edge, pressing more wins ground back; too far = pushed off', () => {
    const b = new Brawl('r', [2, 2], ids(4), { final: true, rng: seeded() });
    const outs = play(b, (id, t) => (t > 6000 ? 0 : id === 'p0' ? 2 : id === 'p3' ? 14 : 9), 4000);
    const f = (id: string) => b.fighter(id)!;
    expect(f('p0').progress).toBeGreaterThan(f('p1').progress);
    expect(f('p3').progress).toBe(0);
    expect(outs.find((o) => o.id === 'p0')?.reason).toBe('push'); // the slow one went over the edge before the first interval
    expect(outs[0].at).toBeLessThan(b.intervalMs!);
  });

  it('every interval the weakest of that interval is knocked off; ties → total presses → tie-break window → announced draw', () => {
    // Weakest by interval presses.
    const a = new Brawl('w', [2, 2], ids(5), { final: true, rng: seeded() });
    const o1 = play(a, (id) => ({ p0: 9, p1: 10, p2: 11, p3: 12, p4: 13 })[id]!, a.intervalMs! + 300);
    expect(o1.map((o) => [o.id, o.reason])).toEqual([['p0', 'weakest']]);
    // Exact tie on interval and total presses → a tie-break window, then the one who pressed less in it.
    const b = new Brawl('t', [2, 2], ids(3), { final: true, rng: seeded() });
    const iv = b.intervalMs!;
    const o2 = play(b, (id, t) => (t < iv ? (id === 'p2' ? 12 : 8) : id === 'p0' ? 4 : id === 'p1' ? 9 : 10), iv + SHOWDOWN.tiebreakMs + 300);
    expect(o2.map((o) => [o.id, o.reason])).toEqual([['p0', 'tiebreak']]);
    // Still tied after the tie-break window → server draw, announced as reason "random".
    const c = new Brawl('x', [2, 2], ids(3), { final: true, rng: seeded(5) });
    const o3 = play(c, (id) => (id === 'p2' ? 12 : 8), iv + SHOWDOWN.tiebreakMs + 300);
    expect(o3).toHaveLength(1);
    expect(o3[0].reason).toBe('random');
    expect(['p0', 'p1']).toContain(o3[0].id);
  });

  it('two left → the existing Final Showdown duel takes over (push-off ends it); totals carry over', () => {
    const b = new Brawl('d', [2, 2], ids(3), { final: true, rng: seeded() });
    play(b, (id) => ({ p0: 4, p1: 12, p2: 8 })[id]!, b.intervalMs! + 200);
    expect(b.duel).not.toBeNull();
    expect(b.state().stage).toBe('duel');
    const before = b.committed('p1');
    play2(b, (id) => (id === 'p1' ? 15 : 3));
    expect(b.result).toEqual({ winnerId: 'p1', reason: 'push' });
    expect(b.committed('p1')).toBeGreaterThan(before);
    expect(b.eliminations.map((e) => e.id).sort()).toEqual(['p0', 'p2']);
  });

  it('time-out: final duel tie = draw (existing rule); local duel tie → totals → tie-break → announced draw; ring time-out → best presser', () => {
    const tie = (final: boolean, seed: number) => {
      const b = new Brawl('z', [2, 2], ids(2), { final, rng: seeded(seed), durationMs: 2000 });
      play(b, () => 6, 10_000);
      return b;
    };
    expect(tie(true, 1).result).toEqual({ winnerId: null, reason: 'draw' });
    const local = tie(false, 3);
    expect(local.result!.reason).toBe('random');
    expect(local.result!.winnerId).not.toBeNull();
    expect(local.eliminations).toHaveLength(1);
    const ring = new Brawl('y', [2, 2], ids(4), { final: false, rng: seeded(), durationMs: 1000 });
    play(ring, (id) => ({ p0: 8, p1: 9, p2: 14, p3: 10 })[id]!, 5000);
    expect(ring.result).toEqual({ winnerId: 'p2', reason: 'time' });
  });

  it('2–10 fighters with different press rates: always exactly one winner (or a final draw), everyone else out exactly once', () => {
    for (let n = 2; n <= 10; n++)
      for (const final of [true, false]) {
        const rng = seeded(n * 7 + (final ? 1 : 0));
        const b = new Brawl(`s${n}`, [4, 4], ids(n), { final, rng });
        const rates = new Map(ids(n).map((id) => [id, 5 + rng(10)]));
        const outs = play(b, (id) => rates.get(id)!, 70_000);
        expect(b.result).not.toBeNull();
        const out = new Set(outs.map((o) => o.id));
        expect(out.size).toBe(outs.length); // nobody eliminated twice
        if (b.result!.winnerId) {
          expect(outs).toHaveLength(n - 1);
          expect(out.has(b.result!.winnerId)).toBe(false);
        } else expect(final).toBe(true);
        if (!final) expect(b.result!.winnerId).not.toBeNull(); // a local brawl always produces exactly one survivor
      }
  });

  it('a fighter who leaves for good forfeits (ring → duel at 2, duel → the other wins)', () => {
    const b = new Brawl('l', [1, 1], ids(3), { final: true, rng: seeded() });
    b.start(0);
    b.forfeit('p2', 100);
    expect(b.duel).not.toBeNull();
    b.forfeit('p0', 200);
    expect(b.result).toEqual({ winnerId: 'p1', reason: 'forfeit' });
  });
});

/** Continue an already started brawl. */
function play2(b: Brawl, rate: (id: string) => number) {
  const start = b.startedAt!;
  const seq = new Map(b.fighters.map((f) => [f.id, f.lastSeq]));
  let t = (b.duel?.startedAt ?? start) + 50;
  const acc = new Map<string, number>();
  for (; t < start + 60_000 && !b.result; t += 50) {
    for (const f of b.active()) {
      const a = (acc.get(f.id) ?? 0) + rate(f.id) * 0.05;
      const n = Math.floor(a);
      acc.set(f.id, a - n);
      for (let i = 0; i < n; i++) {
        const s = (seq.get(f.id) ?? 0) + 1;
        seq.set(f.id, s);
        b.press(f.id, s, t);
      }
    }
    b.tick(t);
  }
}

// ───────────────────────────── engine ─────────────────────────────

class Sched implements Scheduler {
  t = 1000;
  q: { at: number; fn: () => void; id: number; dead?: boolean }[] = [];
  private n = 0;
  now = () => this.t;
  setTimeout = (fn: () => void, ms: number) => {
    const id = ++this.n;
    this.q.push({ at: this.t + ms, fn, id });
    return id as unknown as TimerHandle;
  };
  clearTimeout = (h: TimerHandle) => {
    const e = this.q.find((x) => x.id === (h as unknown as number));
    if (e) e.dead = true;
  };
  run(ms: number) {
    const end = this.t + ms;
    for (;;) {
      this.q = this.q.filter((x) => !x.dead);
      this.q.sort((a, b) => a.at - b.at || a.id - b.id);
      const nx = this.q[0];
      if (!nx || nx.at > end) break;
      this.q.shift();
      this.t = nx.at;
      nx.fn();
    }
    this.t = end;
  }
  until(pred: () => boolean, max = 200_000, step = 20) {
    for (let i = 0; i < max / step && !pred(); i++) this.run(step);
    if (!pred()) throw new Error('condition not reached');
  }
}

function engine(humans: number, bots = 0) {
  const sched = new Sched();
  const pub: PublicRoomState[] = [];
  const e = new GameEngine({
    code: 'BRAWL1',
    scheduler: sched,
    rng: seeded(42),
    output: { toAll: (s) => pub.push(s), toPlayer: () => {}, toPlayerMove: () => {} },
    timings: { countdown: 100, roleAssignment: 100, freeze: 50, reveal: 50, danger: 50, collapse: 50, roundResult: 100 },
    settings: { moveSeconds: 1, botDifficulty: 'normal', maxPlayers: 10 },
  });
  for (let i = 0; i < humans; i++) e.addMember(`h${i}`, `H${i}`);
  for (let i = 0; i < bots; i++) e.addBot('h0');
  return { e, sched, pub, last: () => pub[pub.length - 1] };
}

/** During ROUND_RESULT of round 1: only `keep` stands; `at` places alive players (others eliminated). */
function arrange(e: GameEngine, sched: Sched, keep: string[], at: Record<string, [number, number]>) {
  e.startMatch(e.hostId!);
  sched.until(() => e.phase === 'ROUND_RESULT');
  const k = new Set(keep);
  e.board.holes.clear();
  for (let x = 0; x < e.board.size; x++) for (let y = 0; y < e.board.size; y++) if (!k.has(`${x},${y}`)) e.board.holes.add(`${x},${y}`);
  for (const m of e.members.values()) {
    const pos = at[m.id];
    m.alive = !!pos;
    m.eliminatedRound = pos ? null : 1;
    m.position = pos ?? null;
  }
}
const around = (cx: number, cy: number, k: number, n: number): [number, number] => [cx + 0.2 * Math.cos((2 * Math.PI * k) / n), cy + 0.2 * Math.sin((2 * Math.PI * k) / n)];

describe('Block Brawl in the engine', () => {
  it('10 players stranded on the last reachable block → one FINAL brawl, eliminated in order, one champion, ranked by elimination order', () => {
    const { e, sched, last } = engine(1, 9);
    const all = [...e.members.keys()];
    arrange(e, sched, ['3,3', '0,0'], Object.fromEntries(all.map((id, i) => [id, around(3, 3, i, 10)])));
    sched.until(() => e.phase !== 'ROUND_RESULT');
    expect(e.phase).toBe('FINAL_COUNTDOWN');
    expect(e.current).toBeNull(); // no destroyer, no attack, no round timer
    const b = last().brawls[0];
    expect(b).toMatchObject({ final: true, stage: 'ring', cell: [3, 3] });
    expect(b.fighters).toHaveLength(10);
    sched.until(() => e.phase === 'GAME_OVER');
    const go = last().gameOver!;
    expect(go.winnerId).not.toBeNull();
    expect(go.brawls).toHaveLength(1);
    expect(go.brawls![0].eliminated).toHaveLength(9);
    // Ranking: the champion first, then reverse elimination order (later out = better place, no shared places).
    const order = [go.winnerId!, ...go.brawls![0].eliminated.map((x) => x.id).reverse()];
    expect(go.rankings.slice(0, 10).map((r) => r.playerId)).toEqual(order);
    expect(new Set(go.rankings.slice(0, 10).map((r) => r.place)).size).toBe(10);
  });

  it('local brawl: 3 stranded while others live elsewhere → brawl (not the match end), one survivor, then the normal match goes on', () => {
    const { e, sched, last } = engine(1, 4);
    const [a, b, c, d, f] = [...e.members.keys()];
    arrange(e, sched, ['3,3', '0,0', '1,0', '6,6'], { [a]: around(3, 3, 0, 3), [b]: around(3, 3, 1, 3), [c]: around(3, 3, 2, 3), [d]: [0, 0], [f]: [6, 6] });
    const round = e.round;
    sched.until(() => e.phase !== 'ROUND_RESULT');
    expect(e.phase).toBe('FINAL_COUNTDOWN');
    expect(last().brawls.map((x) => x.final)).toEqual([false]);
    sched.until(() => e.phase === 'FINAL_RESULT');
    const res = last().brawls[0].result!;
    expect(res.winnerId).not.toBeNull();
    const survivors = [a, b, c].filter((id) => e.members.get(id)!.alive);
    expect(survivors).toEqual([res.winnerId]);
    sched.until(() => e.phase !== 'FINAL_RESULT');
    expect(e.phase).toBe('ROLE_ASSIGNMENT'); // normal play again, with a destroyer among the 3 remaining
    expect(e.round).toBe(round + 2);
    expect(e.current?.destroyerId && [res.winnerId, d, f].includes(e.current.destroyerId)).toBeTruthy();
    expect(last().brawls).toEqual([]);
  });

  it('two stranded groups → two parallel local brawls with unique ids; both resolve; no group is locked into brawling again', () => {
    const { e, sched, last } = engine(1, 5);
    const [a, b, c, d, f, g] = [...e.members.keys()];
    arrange(e, sched, ['1,1', '5,5', '0,6', '1,6'], {
      [a]: around(1, 1, 0, 2),
      [b]: around(1, 1, 1, 2),
      [c]: around(5, 5, 0, 3),
      [d]: around(5, 5, 1, 3),
      [f]: around(5, 5, 2, 3),
      [g]: [0, 6],
    });
    sched.until(() => e.phase === 'FINAL_COUNTDOWN');
    const brawls = last().brawls;
    expect(brawls).toHaveLength(2);
    expect(new Set(brawls.map((x) => x.id)).size).toBe(2);
    expect(brawls.every((x) => !x.final)).toBe(true);
    // A fighter cannot press into the other brawl.
    sched.until(() => e.phase === 'FINAL_DUEL');
    expect(e.push(a, brawls[1].id, 1)).toBe('NOT_IN_MATCH');
    expect(e.push(g, brawls[0].id, 1)).toBe('NOT_IN_MATCH'); // alive elsewhere: waits, cannot press
    sched.until(() => e.phase === 'ROLE_ASSIGNMENT');
    expect([a, b].filter((id) => e.members.get(id)!.alive)).toHaveLength(1);
    expect([c, d, f].filter((id) => e.members.get(id)!.alive)).toHaveLength(1);
    // Next round transition: each survivor is alone on its block → no new brawl.
    expect(e.strandedGroups()).toEqual([]);
  });

  it('local brawls are evaluated after the round result, not at the end of the secret movement (no attack cancelling)', () => {
    const { e, sched } = engine(1, 2);
    const [a, b, c] = [...e.members.keys()];
    arrange(e, sched, ['3,3', '3,4', '0,0'], { [a]: around(3, 3, 0, 2), [b]: around(3, 3, 1, 2), [c]: [0, 0] });
    sched.until(() => e.phase === 'ROLE_ASSIGNMENT');
    e.board.holes.add('3,4'); // a and b are now stranded together, c lives elsewhere
    sched.until(() => e.phase !== 'MOVEMENT' && e.phase !== 'ROLE_ASSIGNMENT');
    expect(e.phase).toBe('FREEZE'); // the attack still happens
    sched.until(() => e.phase === 'ROUND_RESULT');
    sched.until(() => e.phase !== 'ROUND_RESULT');
    if (e.members.get(a)!.alive && e.members.get(b)!.alive) expect(e.phase).toBe('FINAL_COUNTDOWN');
  });

  it('Edge Falling OFF does not stop the brawl push-offs; disconnect forfeits; spectators cannot press', () => {
    const { e, sched, last } = engine(3, 0);
    e.updateSettings('h0', { edgeFalling: false });
    arrange(e, sched, ['3,3'], { h0: around(3, 3, 0, 3), h1: around(3, 3, 1, 3), h2: around(3, 3, 2, 3) });
    sched.until(() => e.phase === 'FINAL_DUEL');
    const id = last().brawls[0].id;
    e.removeMember('h2');
    expect(last().brawls[0].fighters.find((f) => f.id === 'h2')?.out?.reason).toBe('forfeit');
    let s = 0;
    while (e.phase === 'FINAL_DUEL') {
      for (let i = 0; i < 3; i++) e.push('h0', id, ++s);
      sched.run(SHOWDOWN.windowMs);
    }
    expect(last().brawls[0].result).toEqual({ winnerId: 'h0', reason: 'push' });
    expect(e.members.get('h1')!.alive).toBe(false);
  });
});
