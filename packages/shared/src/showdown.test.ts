import { describe, expect, it } from 'vitest';
import { DUEL_GAP, Duel, SHOWDOWN, duelPositions, windowCap } from './showdown';
import { GameEngine } from './engine/GameEngine';
import type { Scheduler, TimerHandle } from './engine/infra';
import type { PublicRoomState, PrivateState } from './types';

const sd = (s: PublicRoomState) => s.brawls[0];
const bid = (e: GameEngine) => e.brawls[0]?.id ?? 'none';

/** Gameplay Refinement — Final Showdown (server-authoritative push duel). */

describe('duel model', () => {
  it('starts centred with equal edge distance; characters never overlap or pass each other', () => {
    const [a, b] = duelPositions([3, 3], 0);
    expect(3 - 0.5 - (a[0] - 0)).toBeCloseTo(-(3 + 0.5 - b[0]) + 0, 9); // mirror
    expect(a[0] - (3 - 0.5)).toBeCloseTo(3 + 0.5 - b[0], 9);
    for (let o = -1; o <= 1.0001; o += 0.05) {
      const [p, q] = duelPositions([3, 3], o);
      expect(q[0] - p[0]).toBeCloseTo(DUEL_GAP, 9);
    }
    // |offset| = 1 → the pushed player's centre is past the block edge (falls); the pusher stays on it.
    const [l, r] = duelPositions([3, 3], 1);
    expect(r[0]).toBeGreaterThan(3.5);
    expect(l[0]).toBeLessThan(3.5);
    const [l2, r2] = duelPositions([3, 3], -1);
    expect(l2[0]).toBeLessThan(2.5);
    expect(r2[0]).toBeGreaterThan(2.5);
  });

  it('same press cap for every input device: maxPressRate × window, extra presses rejected', () => {
    expect(windowCap()).toBe(Math.floor((SHOWDOWN.maxPressRate * SHOWDOWN.windowMs) / 1000));
    const d = new Duel([2, 2], 'a', 'b');
    d.start(0);
    let seq = 0;
    const results = Array.from({ length: 10 }, () => d.press('a', ++seq, 50));
    expect(results.filter((r) => r === null)).toHaveLength(d.cap);
    expect(results.filter((r) => r === 'RATE_LIMITED')).toHaveLength(10 - d.cap);
    // 1000 presses spread over 2 s from a "macro" still count at most rate × time.
    const m = new Duel([2, 2], 'a', 'b');
    m.start(0);
    for (let i = 1; i <= 1000; i++) m.press('a', i, i * 2);
    m.finish(2000);
    expect(m.a.presses).toBeLessThanOrEqual(SHOWDOWN.maxPressRate * 2 + m.cap);
  });

  it('rejects duplicate / replayed seq, presses before the start, after the result and from non-duellists', () => {
    const d = new Duel([2, 2], 'a', 'b');
    expect(d.press('a', 1, 0)).toBe('WRONG_PHASE'); // not started
    d.start(100);
    expect(d.press('a', 1, 99)).toBe('WRONG_PHASE');
    expect(d.press('a', 1, 110)).toBeNull();
    expect(d.press('a', 1, 120)).toBe('BAD_PAYLOAD'); // duplicate
    expect(d.press('a', 0, 130)).toBe('BAD_PAYLOAD'); // replay
    expect(d.press('x', 5, 130)).toBe('NOT_IN_MATCH');
    d.forfeit('b');
    expect(d.press('a', 2, 140)).toBe('WRONG_PHASE');
  });

  it('presses commit only when their window closes; order inside a window never matters', () => {
    const run = (order: 'ab' | 'ba') => {
      const d = new Duel([2, 2], 'a', 'b');
      d.start(0);
      const seqs = { a: 0, b: 0 };
      const hit = (id: 'a' | 'b', t: number) => d.press(id, ++seqs[id], t);
      for (const t of [10, 60, 150]) {
        if (order === 'ab') {
          hit('a', t);
          hit('b', t + 1);
        } else {
          hit('b', t);
          hit('a', t + 1);
        }
      }
      expect(d.a.presses + d.b.presses).toBe(0); // nothing committed inside the window
      d.evaluate(200);
      return [d.a.presses, d.b.presses, d.offset];
    };
    expect(run('ab')).toEqual(run('ba'));
    expect(run('ab')).toEqual([3, 3, 0]);
  });

  it('a small lead stays near the centre; a lead of leadToWin pushes off immediately', () => {
    const d = new Duel([2, 2], 'a', 'b');
    d.start(0);
    let sa = 0;
    let sb = 0;
    let t = 0;
    // a: cap per window, b: one less → lead +1 per window.
    while (!d.result && t < 30_000) {
      for (let i = 0; i < d.cap; i++) d.press('a', ++sa, t + 5 + i);
      for (let i = 0; i < d.cap - 1; i++) d.press('b', ++sb, t + 5 + i);
      t += d.windowMs;
      d.evaluate(t);
      if (d.a.presses - d.b.presses === 3) expect(Math.abs(d.offset)).toBeLessThan(0.15);
    }
    expect(d.result).toEqual({ winnerId: 'a', loserId: 'b', reason: 'push' });
    expect(d.a.presses - d.b.presses).toBe(SHOWDOWN.leadToWin);
  });

  it('time-out: higher valid count wins, an exact tie is a draw (never two winners)', () => {
    const tie = new Duel([2, 2], 'a', 'b');
    tie.start(0);
    tie.press('a', 1, 10);
    tie.press('b', 1, 10);
    expect(tie.finish(30_000)).toEqual({ winnerId: null, loserId: null, reason: 'draw' });
    const win = new Duel([2, 2], 'a', 'b');
    win.start(0);
    win.press('b', 1, 10);
    win.press('b', 2, 20);
    win.press('a', 1, 30);
    expect(win.finish(30_000)).toEqual({ winnerId: 'b', loserId: 'a', reason: 'time' });
  });

  it('fairness: the same press rhythm with 80 ms more latency ends with the same count (fixed windows + late grace)', () => {
    const play = (latency: number) => {
      const d = new Duel([2, 2], 'a', 'b');
      d.start(0);
      let seq = 0;
      // 12 presses/s for the whole 30 s clock, as SENT by the client.
      for (let sent = 40; sent < SHOWDOWN.duelMs; sent += 1000 / 12) {
        const arrive = sent + latency;
        if (arrive <= SHOWDOWN.duelMs + SHOWDOWN.lateGraceMs) d.press('a', ++seq, arrive);
      }
      d.finish(SHOWDOWN.duelMs + SHOWDOWN.lateGraceMs);
      return d.a.presses;
    };
    expect(play(80)).toBe(play(0));
    expect(play(110)).toBe(play(0));
  });
});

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
  until(pred: () => boolean, max = 120_000, step = 10) {
    for (let i = 0; i < max / step && !pred(); i++) this.run(step);
    if (!pred()) throw new Error('condition not reached');
  }
}

function setup(opts: { bots?: number; humans?: number; difficulty?: 'easy' | 'normal' | 'hard' } = {}) {
  const sched = new Sched();
  const pub: PublicRoomState[] = [];
  const priv: PrivateState[] = [];
  let r = 7;
  const e = new GameEngine({
    code: 'FINAL1',
    scheduler: sched,
    rng: (max) => ((r = (r * 1103515245 + 12345) >>> 0), max <= 1 ? 0 : (r >>> 8) % max),
    output: { toAll: (s) => pub.push(s), toPlayer: (_id, s) => priv.push(s), toPlayerMove: () => {} },
    timings: { countdown: 100, roleAssignment: 100, freeze: 50, reveal: 50, danger: 50, collapse: 50, roundResult: 100 },
    settings: { moveSeconds: 1, botDifficulty: opts.difficulty ?? 'normal' },
  });
  const humans = opts.humans ?? 2;
  for (let i = 0; i < humans; i++) e.addMember(`h${i}`, `Human${i}`);
  for (let i = 0; i < (opts.bots ?? 0); i++) e.addBot('h0');
  return { e, sched, pub, priv };
}

/** Plays round 1 normally, then leaves exactly one block with both given players on it. */
function forceLastBlock(e: GameEngine, sched: Sched, duellists: string[]) {
  e.startMatch('h0');
  sched.until(() => e.phase === 'ROUND_RESULT');
  const cell: [number, number] = [3, 3];
  e.board.holes.clear();
  for (let x = 0; x < e.board.size; x++) for (let y = 0; y < e.board.size; y++) if (x !== cell[0] || y !== cell[1]) e.board.holes.add(`${x},${y}`);
  for (const m of e.members.values()) {
    const on = duellists.includes(m.id);
    m.alive = on;
    m.eliminatedRound = on ? null : 1;
    m.position = on ? [cell[0] + (m.id === duellists[0] ? -0.2 : 0.2), cell[1]] : null;
  }
  return cell;
}

describe('Final Showdown in the engine', () => {
  it('replaces the next round: FINAL_COUNTDOWN, no destroyer / targeting / attack, both duellists public', () => {
    const { e, sched, pub, priv } = setup({ humans: 3 });
    forceLastBlock(e, sched, ['h0', 'h1']);
    expect(e.showdownReady()).toBe(true);
    const round = e.round;
    sched.until(() => e.phase !== 'ROUND_RESULT');
    expect(e.phase).toBe('FINAL_COUNTDOWN');
    expect(e.round).toBe(round + 1);
    expect(e.current).toBeNull();
    const s = pub[pub.length - 1];
    expect(sd(s)).toMatchObject({ final: true, fighters: [{ id: 'h0' }, { id: 'h1' }], endsAt: null, result: null });
    expect(s.destruction).toBeNull();
    for (const id of ['h0', 'h1', 'h2']) expect(e.privateState(id).role).toBeNull();
    expect(priv.slice(-3).every((p) => p.role === null && p.target === null)).toBe(true);
    const [pa, pb] = [s.players.find((p) => p.id === 'h0')!.position!, s.players.find((p) => p.id === 'h1')!.position!];
    expect(pb[0] - pa[0]).toBeCloseTo(DUEL_GAP, 6);
    expect(pa[0] - 2.5).toBeCloseTo(3.5 - pb[0], 6); // equal edge distance
    // Presses during the intro are stale.
    expect(e.push('h0', bid(e), 1)).toBe('WRONG_PHASE');
    expect(e.applyMoveInputs('h0', e.round, [{ s: 1, x: 1, y: 0, r: true }])).toBe('WRONG_PHASE');
  });

  it('only duellists of THIS match may press; push-off ends the duel at once with exactly one winner', () => {
    const { e, sched, pub } = setup({ humans: 3 });
    forceLastBlock(e, sched, ['h0', 'h1']);
    sched.until(() => e.phase === 'FINAL_DUEL');
    expect(e.push('h2', bid(e), 1)).toBe('NOT_IN_MATCH'); // eliminated / spectator
    expect(e.push('h0', 'stale-1', 1)).toBe('WRONG_ROUND'); // stale / unknown brawl id
    let seq = 0;
    const start = sched.t;
    while (e.phase === 'FINAL_DUEL' && sched.t - start < 20_000) {
      for (let i = 0; i < 3; i++) e.push('h0', bid(e), ++seq);
      sched.run(SHOWDOWN.windowMs);
    }
    expect(e.phase).toBe('FINAL_RESULT');
    const s = pub[pub.length - 1];
    expect(sd(s).result).toEqual({ winnerId: 'h0', reason: 'push' });
    expect(sd(s).duel!.offset).toBe(1);
    expect(e.members.get('h1')!.alive).toBe(false);
    // A lead of 24 at 15 presses/s against an idle opponent takes about 1.6 s, never instantly.
    expect(sched.t - start).toBeGreaterThan(1400);
    sched.until(() => e.phase === 'GAME_OVER');
    const go = pub[pub.length - 1].gameOver!;
    expect(go.winnerId).toBe('h0');
    expect(go.draw).toBe(false);
    expect(go.final).toMatchObject({ winnerId: 'h0', reason: 'push' });
    expect(go.rankings.find((r) => r.playerId === 'h1')!.place).toBe(2);
    expect(go.rankings.find((r) => r.playerId === 'h2')!.place).toBe(3);
  });

  it('time-out with a small lead: higher count wins; equal counts = draw; the clock is 30 s', () => {
    for (const lead of [1, 0]) {
      const { e, sched, pub } = setup();
      forceLastBlock(e, sched, ['h0', 'h1']);
      sched.until(() => e.phase === 'FINAL_DUEL');
      expect(e.phaseEndsAt! - sched.t).toBeGreaterThanOrEqual(SHOWDOWN.duelMs + SHOWDOWN.lateGraceMs); // safety net only
      const duelEndsAt = sd(pub[pub.length - 1]).endsAt!;
      expect(duelEndsAt - sched.t).toBe(SHOWDOWN.duelMs);
      let s0 = 0;
      let s1 = 0;
      // Both well below the cap (≈ 7/s), so every press is valid.
      for (let i = 0; i < 10 + lead; i++) {
        sched.run(140);
        e.push('h0', bid(e), ++s0);
        if (i < 10) e.push('h1', bid(e), ++s1);
      }
      sched.until(() => e.phase !== 'FINAL_DUEL', 40_000);
      const res = sd(pub[pub.length - 1]).result!;
      if (lead) expect(res).toEqual({ winnerId: 'h0', reason: 'time' });
      else expect(res).toEqual({ winnerId: null, reason: 'draw' });
      sched.until(() => e.phase === 'GAME_OVER');
      const go = pub[pub.length - 1].gameOver!;
      expect(go.draw).toBe(!lead);
      expect(go.winnerId).toBe(lead ? 'h0' : null);
    }
  });

  it('a duellist who leaves for good forfeits; the hard-limit draw is replaced by the showdown', () => {
    const { e, sched, pub } = setup();
    forceLastBlock(e, sched, ['h0', 'h1']);
    sched.until(() => e.phase === 'FINAL_DUEL');
    e.setConnected('h1', false); // disconnect: the clock keeps running
    const ends = e.phaseEndsAt;
    sched.run(1000);
    expect(e.phase).toBe('FINAL_DUEL');
    expect(e.phaseEndsAt).toBe(ends);
    e.removeMember('h1'); // reconnect grace expired
    expect(e.phase).toBe('FINAL_RESULT');
    expect(sd(pub[pub.length - 1]).result).toEqual({ winnerId: 'h0', reason: 'forfeit' });
    sched.until(() => e.phase === 'GAME_OVER');
    expect(pub[pub.length - 1].gameOver!.final).toMatchObject({ winnerId: 'h0', reason: 'forfeit' });

    const t = setup();
    forceLastBlock(t.e, t.sched, ['h0', 'h1']);
    t.e.round = 9999; // beyond maxRounds → would have been a limit draw
    t.sched.until(() => t.e.phase !== 'ROUND_RESULT');
    expect(t.e.phase).toBe('FINAL_COUNTDOWN');
  });

  it('bots duel through the same press path (practice mode); 3 stranded = 3-player final; a reachable 2nd block = none', () => {
    const { e, sched, pub } = setup({ humans: 1, bots: 1, difficulty: 'hard' });
    const bot = [...e.members.values()].find((m) => m.isBot)!.id;
    forceLastBlock(e, sched, ['h0', bot]);
    sched.until(() => e.phase === 'FINAL_RESULT', 60_000);
    expect(sd(pub[pub.length - 1]).result!.winnerId).toBe(bot); // idle human loses to a pressing bot

    const n = setup({ humans: 3 });
    forceLastBlock(n.e, n.sched, ['h0', 'h1']);
    n.e.members.get('h2')!.alive = true;
    n.e.members.get('h2')!.position = [3, 3];
    expect(n.e.showdownReady()).toBe(true); // Block Brawl: everyone alive stranded together → 3-player final
    n.e.members.get('h2')!.alive = false;
    n.e.board.holes.delete('3,4');
    expect(n.e.showdownReady()).toBe(false);
  });
});

/**
 * Plays round 1, then (during ROUND_RESULT) leaves exactly the `keep` blocks standing and puts the given
 * players at the given positions (everyone else eliminated).
 */
function arrange(e: GameEngine, sched: Sched, keep: string[], at: Record<string, [number, number]>) {
  e.startMatch('h0');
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
const nextPhase = (e: GameEngine, sched: Sched) => {
  sched.until(() => e.phase !== 'ROUND_RESULT');
  return e.phase;
};

describe('Final Showdown trigger: reachability, not the number of blocks (Final Showdown fix)', () => {
  it('scenario 1: last block on the map, both on it → showdown', () => {
    const { e, sched } = setup();
    arrange(e, sched, ['3,3'], { h0: [2.8, 3], h1: [3.2, 3] });
    expect(nextPhase(e, sched)).toBe('FINAL_COUNTDOWN');
  });

  it('scenario 2: five blocks left, but the duel block is cut off from the others → showdown on THAT block', () => {
    const { e, sched, pub } = setup();
    arrange(e, sched, ['1,1', '5,5', '5,6', '6,5', '3,3'], { h0: [2.8, 3], h1: [3.2, 3] });
    expect(nextPhase(e, sched)).toBe('FINAL_COUNTDOWN');
    expect(sd(pub[pub.length - 1]).cell).toEqual([3, 3]);
    expect(e.board.holes.has('1,1')).toBe(false); // the other blocks are untouched
  });

  it('scenario 3: a reachable neighbour (orthogonal OR diagonal — corners are walkable) → normal round', () => {
    for (const extra of ['4,3', '3,4', '2,3', '4,4', '2,2']) {
      const { e, sched } = setup();
      arrange(e, sched, ['3,3', extra], { h0: [2.8, 3], h1: [3.2, 3] });
      expect(nextPhase(e, sched)).toBe('ROLE_ASSIGNMENT');
    }
  });

  it('scenario 4: two players on two different isolated blocks → normal round', () => {
    const { e, sched } = setup();
    arrange(e, sched, ['1,1', '5,5'], { h0: [1, 1], h1: [5, 5] });
    expect(nextPhase(e, sched)).toBe('ROLE_ASSIGNMENT');
  });

  it('scenario 5 (Block Brawl update): three players stranded on one block, nobody else alive → 3-player FINAL brawl', () => {
    const { e, sched, pub } = setup({ humans: 3 });
    arrange(e, sched, ['3,3'], { h0: [2.8, 3], h1: [3.2, 3], h2: [3, 3.2] });
    expect(nextPhase(e, sched)).toBe('FINAL_COUNTDOWN');
    expect(sd(pub[pub.length - 1])).toMatchObject({ final: true, stage: 'ring' });
    expect(sd(pub[pub.length - 1]).fighters).toHaveLength(3);
  });

  it('checked when the secret movement ends, BEFORE the pending attack: the last other player walks off → final, no destruction', () => {
    const { e, sched, pub } = setup({ humans: 3 });
    // h0 + h1 share a 2-block island (not stranded), h2 is alone elsewhere.
    arrange(e, sched, ['3,3', '3,4', '0,0'], { h0: [2.8, 3], h1: [3.2, 3], h2: [0, 0] });
    expect(nextPhase(e, sched)).toBe('ROLE_ASSIGNMENT');
    // (Test hook) the island loses its second block before anyone moves; h2 then walks off during the secret move.
    e.board.holes.add('3,4');
    sched.until(() => e.phase === 'MOVEMENT');
    const round = e.round;
    let seq = 0;
    for (let i = 0; i < 30 && e.phase === 'MOVEMENT'; i++) {
      sched.run(50);
      e.applyMoveInputs('h2', round, [{ s: ++seq, x: 0, y: 1, r: false }]);
    }
    sched.until(() => e.phase !== 'MOVEMENT');
    expect(e.phase).toBe('FINAL_COUNTDOWN');
    expect(e.members.get('h2')!.alive).toBe(false);
    expect(e.board.holes.has('3,3')).toBe(false); // the duel block was NOT destroyed by the pending attack
    expect(e.board.holes.has('0,0')).toBe(false);
    const s = pub[pub.length - 1];
    expect(s.destruction).toBeNull();
    expect(new Set(sd(s).fighters.map((f) => f.id))).toEqual(new Set(['h0', 'h1']));
    expect(e.history[e.history.length - 1]).toMatchObject({ round, blocksDestroyed: 0, fellDuringMove: ['h2'] });
  });

  it('Edge Falling OFF: the loser is still pushed off the block', () => {
    const { e, sched, pub } = setup();
    e.updateSettings('h0', { edgeFalling: false });
    arrange(e, sched, ['3,3', '0,6'], { h0: [2.8, 3], h1: [3.2, 3] });
    expect(nextPhase(e, sched)).toBe('FINAL_COUNTDOWN');
    sched.until(() => e.phase === 'FINAL_DUEL');
    let seq = 0;
    while (e.phase === 'FINAL_DUEL') {
      for (let i = 0; i < 3; i++) e.push('h1', bid(e), ++seq);
      sched.run(SHOWDOWN.windowMs);
    }
    expect(sd(pub[pub.length - 1]).result).toEqual({ winnerId: 'h1', reason: 'push' });
    expect(e.members.get('h0')!.alive).toBe(false);
    expect(e.settings.edgeFalling).toBe(false);
  });

  it('starts at most once per match', () => {
    const { e, sched } = setup();
    arrange(e, sched, ['3,3'], { h0: [2.8, 3], h1: [3.2, 3] });
    expect(nextPhase(e, sched)).toBe('FINAL_COUNTDOWN');
    expect(e.showdownReady()).toBe(false); // already used in this match, even though the condition still holds
  });
});

