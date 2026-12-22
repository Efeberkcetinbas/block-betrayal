/**
 * Final Showdown duel model (server-authoritative; pure + deterministic so tests and the Lab can use it).
 *
 * Two players face each other on one block along the x axis. `a` starts on the -x side, `b` on +x.
 * Each press is assigned to the fixed server-time window it ARRIVES in; a window accepts at most
 * `cap = maxPressRate × windowMs / 1000` presses per player, extra presses are rejected. Accepted presses
 * are committed when the window closes, so the order of arrival INSIDE a window never matters. The
 * press lead L = presses(a) − presses(b) sets the offset = clamp(L / leadToWin, −1, 1): a small lead
 * keeps both near the centre, ±1 pushes the trailing player past the edge (immediate win).
 * At the end of the clock the higher press count wins; an exact tie is a draw.
 *
 * This limits what a macro / auto-clicker can gain (nothing above the cap), but it can NOT detect one.
 */
import { GameBalanceConfig } from './balance';
import type { BrawlEndReason, BrawlOutReason, BrawlState, Cell, ErrorCode, Vec2 } from './types';
import type { TeamId } from './modes';

export const SHOWDOWN = GameBalanceConfig.showdown;
/** Distance between the two characters' centres (they never pass through each other). */
export const DUEL_GAP = 0.66;
/** Contact-point travel for |offset| = 1: the loser's centre ends just past the block edge. */
export const DUEL_TRAVEL = 0.5 - DUEL_GAP / 2 + 0.06;

export type DuelReason = 'push' | 'time' | 'draw' | 'forfeit';
export interface DuelResult {
  winnerId: string | null;
  loserId: string | null;
  reason: DuelReason;
}

export function windowCap(rate: number = SHOWDOWN.maxPressRate, windowMs: number = SHOWDOWN.windowMs) {
  return Math.max(1, Math.floor((rate * windowMs) / 1000));
}

/** Character positions for a contact-point offset (−1 … 1, positive = pushed toward +x). */
export function duelPositions(cell: Cell, offset: number): [Vec2, Vec2] {
  const c = cell[0] + offset * DUEL_TRAVEL;
  return [
    [c - DUEL_GAP / 2, cell[1]],
    [c + DUEL_GAP / 2, cell[1]],
  ];
}

/**
 * The shared press gate (Final Showdown + Block Brawl): seq must strictly increase per player, each fixed
 * server-time window accepts at most `cap` presses; accepted presses wait in `pending` until the window closes.
 */
export function gatePress(s: Side, seq: number, window: number, cap: number): ErrorCode | null {
  if (!Number.isInteger(seq) || seq <= s.lastSeq) return 'BAD_PAYLOAD';
  s.lastSeq = seq;
  if (window !== s.window) {
    s.window = window;
    s.windowCount = 0;
  }
  if (s.windowCount >= cap) {
    s.rejected++;
    return 'RATE_LIMITED';
  }
  s.windowCount++;
  s.pending++;
  return null;
}

export interface Side {
  id: string;
  presses: number;
  pending: number;
  lastSeq: number;
  window: number;
  windowCount: number;
  rejected: number;
}

export class Duel {
  readonly cell: Cell;
  readonly a: Side;
  readonly b: Side;
  readonly cap: number;
  startedAt: number | null = null;
  offset = 0;
  result: DuelResult | null = null;
  private committedWindow = -1;

  constructor(cell: Cell, aId: string, bId: string, readonly windowMs: number = SHOWDOWN.windowMs, rate: number = SHOWDOWN.maxPressRate, readonly leadToWin: number = SHOWDOWN.leadToWin) {
    this.cell = [cell[0], cell[1]];
    const side = (id: string): Side => ({ id, presses: 0, pending: 0, lastSeq: 0, window: -1, windowCount: 0, rejected: 0 });
    this.a = side(aId);
    this.b = side(bId);
    this.cap = windowCap(rate, windowMs);
  }

  side(id: string): Side | null {
    return id === this.a.id ? this.a : id === this.b.id ? this.b : null;
  }

  start(now: number) {
    this.startedAt = now;
  }

  windowAt(now: number) {
    return this.startedAt === null ? -1 : Math.floor((now - this.startedAt) / this.windowMs);
  }

  /**
   * One press from `id` (seq must strictly increase per player; duplicates / replays are rejected).
   * Returns null when the press was accepted into the current window.
   */
  press(id: string, seq: number, now: number): ErrorCode | null {
    const s = this.side(id);
    if (!s) return 'NOT_IN_MATCH';
    if (this.startedAt === null || this.result || now < this.startedAt) return 'WRONG_PHASE';
    return gatePress(s, seq, this.windowAt(now), this.cap);
  }

  /** Commits every window that has closed by `now`; returns true when anything changed. */
  evaluate(now: number, final = false): boolean {
    if (this.startedAt === null || this.result) return false;
    const closed = final ? Number.MAX_SAFE_INTEGER : this.windowAt(now) - 1;
    if (closed <= this.committedWindow && !final) return false;
    this.committedWindow = closed;
    const changed = this.a.pending + this.b.pending > 0;
    this.a.presses += this.a.pending;
    this.b.presses += this.b.pending;
    this.a.pending = 0;
    this.b.pending = 0;
    const lead = this.a.presses - this.b.presses;
    this.offset = Math.max(-1, Math.min(1, lead / this.leadToWin));
    if (this.offset >= 1) this.result = { winnerId: this.a.id, loserId: this.b.id, reason: 'push' };
    else if (this.offset <= -1) this.result = { winnerId: this.b.id, loserId: this.a.id, reason: 'push' };
    return changed;
  }

  /** Clock ran out: commit everything, higher count wins, exact tie = draw. */
  finish(now: number): DuelResult {
    this.evaluate(now, true);
    if (this.result) return this.result;
    const d = this.a.presses - this.b.presses;
    this.result =
      d === 0
        ? { winnerId: null, loserId: null, reason: 'draw' }
        : d > 0
          ? { winnerId: this.a.id, loserId: this.b.id, reason: 'time' }
          : { winnerId: this.b.id, loserId: this.a.id, reason: 'time' };
    return this.result;
  }

  forfeit(leaverId: string): DuelResult {
    const other = leaverId === this.a.id ? this.b.id : this.a.id;
    this.result = { winnerId: other, loserId: leaverId, reason: 'forfeit' };
    return this.result;
  }

  positions(): [Vec2, Vec2] {
    return duelPositions(this.cell, this.offset);
  }
}

// ───────────────────────────────────────── Block Brawl ─────────────────────────────────────────

/**
 * Block Brawl: 2–10 players stranded on one block they cannot walk off. One model for every size:
 *  - RING stage (3+ players): players stand on a ring around the block centre, each facing the centre.
 *    Every closed press window, a player who pressed less than the group mean is pushed outward by
 *    (mean − own) / pushDeficit of the way to the edge (pressing more than the mean wins ground back).
 *    Reaching the edge (progress 1) = pushed off. Every `intervalMs` the weakest of the interval is also
 *    knocked off (ties: interval presses → total presses → a short tie-break window → announced server
 *    random draw). Progress is measured along each player's own direction to the block edge, so every
 *    start position is exactly the same distance from falling (fair for any player count).
 *  - DUEL stage (2 left): the existing Final Showdown `Duel` takes over (same press gate, lead model).
 * The FINAL brawl (everyone alive is in it) decides the match; a LOCAL brawl only decides who of the
 * group survives (exactly one leaves the block alive, so the same group can never brawl again).
 */
export type { BrawlOutReason, BrawlEndReason } from './types';

export interface Fighter extends Side {
  /** Ring direction (radians, grid x/y plane). */
  angle: number;
  /** 0 = start ring, 1 = at the block edge (pushed off). */
  progress: number;
  /** Valid presses in the current elimination interval / tie-break window. */
  interval: number;
  tiebreak: number;
  out: { reason: BrawlOutReason; at: number } | null;
}

export interface BrawlOptions {
  final: boolean;
  durationMs?: number;
  windowMs?: number;
  rate?: number;
  rng: (max: number) => number;
  /**
   * P15 Team Betrayal: the team of each fighter. The brawl ends as soon as every fighter left on the block is on
   * the same team (teammates never have to push each other off), and a duel is only ever between two teams.
   */
  teamOf?: (id: string) => TeamId | null | undefined;
  /**
   * P15 Brawl Royale: a final brawl that must produce a champion — an exact tie at the end is resolved like a
   * local brawl (total presses → tie-break window → announced server draw) instead of a draw.
   */
  decisive?: boolean;
}

/** Brawl clock: final = SHOWDOWN.duelMs; local = 10–15 s by group size (central config). */
export function brawlDurationMs(n: number, final: boolean): number {
  if (final) return SHOWDOWN.duelMs;
  return Math.min(SHOWDOWN.localMaxMs, SHOWDOWN.localBaseMs + Math.max(0, n - 2) * SHOWDOWN.localPerPlayerMs);
}

/** Interval between weakest-player eliminations: enough chances to get from n down to 2 in time. */
export function brawlIntervalMs(n: number, durationMs: number): number | null {
  if (n <= 2) return null;
  return Math.round(Math.min(SHOWDOWN.maxIntervalMs, Math.max(SHOWDOWN.minIntervalMs, (durationMs * SHOWDOWN.elimShare) / (n - 2))));
}

/** Evenly spaced ring directions: 3 = triangle, 4 = the four sides, 5+ = a balanced circle. */
export function ringAngles(n: number): number[] {
  const base = n === 4 ? 0 : -Math.PI / 2;
  return Array.from({ length: n }, (_, i) => base + (2 * Math.PI * i) / n);
}

/** Start radius of the ring and how far past the edge a pushed-off player ends. */
export const RING_RADIUS = 0.3;
const OVERHANG = 0.08;

/** Distance from the block centre to its edge along direction `angle` (square block of size 1). */
export function edgeDistance(angle: number): number {
  return 0.5 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
}

/** Position on the ring for a progress 0…1 (1 = centre just past the block edge in that direction). */
export function ringPosition(cell: Cell, angle: number, progress: number): Vec2 {
  const r = RING_RADIUS + progress * (edgeDistance(angle) + OVERHANG - RING_RADIUS);
  return [cell[0] + Math.cos(angle) * r, cell[1] + Math.sin(angle) * r];
}

/** Presentation-only character scale so n characters fit on one block (1 = normal). */
export function brawlVisualScale(n: number): number {
  if (n <= 2) return 1;
  // Straight-line gap between ring neighbours (chord) vs. a character's width (≈ 0.5 block).
  return Math.min(1, (2 * RING_RADIUS * Math.sin(Math.PI / n)) / 0.5);
}

export class Brawl {
  readonly cell: Cell;
  readonly fighters: Fighter[];
  readonly final: boolean;
  readonly durationMs: number;
  readonly intervalMs: number | null;
  readonly windowMs: number;
  readonly cap: number;
  startedAt: number | null = null;
  endsAt: number | null = null;
  nextElimAt: number | null = null;
  /** Exact tie for the weakest (or at the local time-out): only these players' presses count until `until`. */
  tiebreak: { ids: string[]; until: number; atTimeout: boolean } | null = null;
  duel: Duel | null = null;
  result: { winnerId: string | null; reason: BrawlEndReason } | null = null;
  /**
   * Knock-outs in order. `by` = the player who decided it: only the winner of a two-player DUEL stage
   * (push-off or more presses). Ring-stage outs (group pressure, weakest of an interval, tie-breaks), server
   * draws and forfeits belong to nobody.
   */
  readonly eliminations: { id: string; reason: BrawlOutReason; at: number; by?: string }[] = [];
  /** Team brawl: the team that kept the block. */
  winnerTeam: TeamId | null = null;
  private readonly teamOf: ((id: string) => TeamId | null | undefined) | null;
  private readonly decisive: boolean;
  /** Bumped whenever something visible changes (the server only broadcasts then). */
  rev = 0;
  private committedWindow = -1;
  private rng: (max: number) => number;

  constructor(
    readonly id: string,
    cell: Cell,
    ids: readonly string[],
    opts: BrawlOptions,
  ) {
    this.cell = [cell[0], cell[1]];
    this.final = opts.final;
    this.rng = opts.rng;
    this.teamOf = opts.teamOf ?? null;
    this.decisive = opts.decisive ?? false;
    this.windowMs = opts.windowMs ?? SHOWDOWN.windowMs;
    this.cap = windowCap(opts.rate ?? SHOWDOWN.maxPressRate, this.windowMs);
    this.durationMs = opts.durationMs ?? brawlDurationMs(ids.length, this.final);
    this.intervalMs = brawlIntervalMs(ids.length, this.durationMs);
    const angles = ids.length === 2 ? [Math.PI, 0] : ringAngles(ids.length);
    this.fighters = ids.map((id, i) => ({
      id,
      presses: 0,
      pending: 0,
      lastSeq: 0,
      window: -1,
      windowCount: 0,
      rejected: 0,
      angle: angles[i],
      progress: 0,
      interval: 0,
      tiebreak: 0,
      out: null,
    }));
  }

  fighter(id: string): Fighter | null {
    return this.fighters.find((f) => f.id === id) ?? null;
  }

  active(): Fighter[] {
    return this.fighters.filter((f) => !f.out);
  }

  windowAt(now: number) {
    return this.startedAt === null ? -1 : Math.floor((now - this.startedAt) / this.windowMs);
  }

  start(now: number) {
    this.startedAt = now;
    this.endsAt = now + this.durationMs;
    this.nextElimAt = this.intervalMs ? now + this.intervalMs : null;
    if (this.teamDecided()) return;
    if (this.active().length === 2) this.enterDuel(now);
  }

  /** Team brawl: everyone still on the block is on one team → that team keeps it, the brawl is over. */
  private teamDecided(): boolean {
    if (!this.teamOf || this.result) return !!this.result;
    const act = this.active();
    if (!act.length) return false;
    const t = this.teamOf(act[0].id);
    if (!t || act.some((f) => this.teamOf!(f.id) !== t)) return false;
    this.winnerTeam = t;
    this.result = { winnerId: act.length === 1 ? act[0].id : null, reason: act.length === 1 ? 'last' : 'team' };
    this.rev++;
    return true;
  }

  /** One press. Only active fighters, only while running; same gate as the Final Showdown. */
  press(id: string, seq: number, now: number): ErrorCode | null {
    const f = this.fighter(id);
    if (!f) return 'NOT_IN_MATCH';
    if (this.startedAt === null || this.result || now < this.startedAt) return 'WRONG_PHASE';
    if (f.out) return 'NOT_ALIVE';
    if (this.duel) {
      const r = this.duel.press(id, seq, now);
      if (seq > f.lastSeq) f.lastSeq = seq;
      return r;
    }
    return gatePress(f, seq, this.windowAt(now), this.cap);
  }

  /** Lead-to-win of the duel stage (the existing Final Showdown value). */
  get leadToWin() {
    return this.duel?.leadToWin ?? SHOWDOWN.leadToWin;
  }

  private eliminate(f: Fighter, reason: BrawlOutReason, now: number, by?: string) {
    if (f.out) return;
    this.rev++;
    f.out = { reason, at: now };
    f.progress = Math.max(f.progress, 1.15);
    this.eliminations.push({ id: f.id, reason, at: now, ...(by ? { by } : {}) });
  }

  private enterDuel(now: number) {
    const [p, q] = this.active();
    // Keep the players on the side they are already on: the one further to −x becomes `a`.
    const px = (f: Fighter) => ringPosition(this.cell, f.angle, f.progress)[0];
    const [a, b] = px(p) <= px(q) ? [p, q] : [q, p];
    a.angle = Math.PI;
    b.angle = 0;
    this.duel = new Duel(this.cell, a.id, b.id, this.windowMs, (this.cap * 1000) / this.windowMs);
    this.duel.a.lastSeq = a.lastSeq;
    this.duel.b.lastSeq = b.lastSeq;
    this.duel.start(now);
    this.nextElimAt = null;
    this.rev++;
  }

  /** Total valid presses of a fighter (ring + duel stage). */
  total(id: string): number {
    const f = this.fighter(id);
    if (!f) return 0;
    const d = this.duel?.side(id);
    return f.presses + (d ? d.presses + d.pending : 0) + f.pending;
  }

  /** Advance to `now`: commit windows, push-offs, interval eliminations, duel, time-out. Returns new eliminations. */
  tick(now: number): { id: string; reason: BrawlOutReason; at: number }[] {
    const before = this.eliminations.length;
    if (this.startedAt === null || this.result) return [];
    const hadResult = !!this.result;
    if (this.duel) this.tickDuel(now);
    else this.tickRing(now);
    if (!this.result) this.teamDecided();
    if (!this.result) {
      const act = this.active();
      if (act.length === 1) this.result = { winnerId: act[0].id, reason: 'last' };
      else if (act.length === 2 && !this.duel) this.enterDuel(now);
    }
    if (!this.result && this.endsAt !== null && now >= this.endsAt + SHOWDOWN.lateGraceMs) this.timeout(now);
    if (!hadResult && this.result) this.rev++;
    return this.eliminations.slice(before);
  }

  private tickRing(now: number) {
    const closed = this.windowAt(now) - 1;
    if (closed > this.committedWindow) {
      this.committedWindow = closed;
      const act = this.active();
      const w = act.map((f) => f.pending);
      if (w.some((x) => x > 0)) this.rev++;
      const mean = w.reduce((a, b) => a + b, 0) / Math.max(1, act.length);
      act.forEach((f, i) => {
        f.presses += w[i];
        f.interval += w[i];
        f.tiebreak += w[i];
        f.pending = 0;
        f.progress = Math.max(0, f.progress + (mean - w[i]) / SHOWDOWN.pushDeficit);
      });
      // Pushed off (never the whole group: the best presser always keeps or wins ground).
      for (const f of act) if (f.progress >= 1 && this.active().length > 1) this.eliminate(f, 'push', now);
    }
    // Tie-break window for the weakest.
    if (this.tiebreak && !this.tiebreak.atTimeout && now >= this.tiebreak.until) {
      const tied = this.tiebreak.ids.map((id) => this.fighter(id)!).filter((f) => !f.out);
      this.tiebreak = null;
      if (tied.length) this.knockWeakest(tied, now, true);
      this.nextElimAt = this.intervalMs ? now + this.intervalMs : null;
      return;
    }
    if (!this.tiebreak && this.nextElimAt !== null && now >= this.nextElimAt && this.active().length > 2) {
      const act = this.active();
      const minI = Math.min(...act.map((f) => f.interval));
      let low = act.filter((f) => f.interval === minI);
      if (low.length > 1) {
        const minT = Math.min(...low.map((f) => f.presses));
        low = low.filter((f) => f.presses === minT);
      }
      if (low.length > 1) {
        low.forEach((f) => (f.tiebreak = 0));
        this.tiebreak = { ids: low.map((f) => f.id), until: now + SHOWDOWN.tiebreakMs, atTimeout: false };
        return;
      }
      this.knockWeakest(low, now, false);
      this.nextElimAt = this.intervalMs ? now + this.intervalMs : null;
    }
  }

  /** Eliminate the weakest of `cands` (after a tie-break window: by its presses, then a server draw). */
  private knockWeakest(cands: Fighter[], now: number, afterTiebreak: boolean) {
    let low = cands;
    if (afterTiebreak) {
      const m = Math.min(...low.map((f) => f.tiebreak));
      low = low.filter((f) => f.tiebreak === m);
    }
    const out = low.length === 1 ? low[0] : low[this.rng(low.length)];
    this.eliminate(out, low.length === 1 ? (afterTiebreak ? 'tiebreak' : 'weakest') : 'random', now);
    for (const f of this.active()) f.interval = 0;
  }

  private tickDuel(now: number) {
    const d = this.duel!;
    if (d.evaluate(now)) this.rev++;
    if (d.result?.reason === 'push') {
      this.eliminate(this.fighter(d.result.loserId!)!, 'push', now, d.result.winnerId ?? undefined);
      this.result = { winnerId: d.result.winnerId, reason: 'push' };
      return;
    }
    if (this.tiebreak?.atTimeout && now >= this.tiebreak.until) {
      const [a, b] = [this.fighter(d.a.id)!, this.fighter(d.b.id)!];
      d.evaluate(now, true);
      const da = d.a.presses - a.tiebreak;
      const db = d.b.presses - b.tiebreak;
      this.tiebreak = null;
      if (da !== db) this.decide(da > db ? a : b, da > db ? b : a, 'time', now);
      else {
        const loser = this.rng(2) === 0 ? a : b;
        this.decide(loser === a ? b : a, loser, 'random', now);
      }
    }
  }

  private decide(winner: Fighter, loser: Fighter, reason: BrawlEndReason, now: number) {
    // Duel stage only: the winner decided it unless it was a server draw.
    this.eliminate(loser, reason === 'random' ? 'random' : 'time', now, reason === 'random' ? undefined : winner.id);
    this.result = { winnerId: winner.id, reason };
  }

  /** The clock ran out. */
  private timeout(now: number) {
    if (this.tiebreak?.atTimeout) return; // local tie-break still running
    const act = this.active();
    if (this.duel) {
      const d = this.duel;
      d.evaluate(now, true);
      const [a, b] = [this.fighter(d.a.id)!, this.fighter(d.b.id)!];
      const diff = d.a.presses - d.b.presses;
      if (diff !== 0) return this.decide(diff > 0 ? a : b, diff > 0 ? b : a, 'time', now);
      if (this.final && !this.decisive) {
        // Final: the existing Final Showdown rule — an exact tie at the hard end is a draw.
        this.result = { winnerId: null, reason: 'draw' };
        return;
      }
      // Local: total presses of the whole brawl, then a short tie-break window, then a server draw.
      const ta = this.total(a.id);
      const tb = this.total(b.id);
      if (ta !== tb) return this.decide(ta > tb ? a : b, ta > tb ? b : a, 'time', now);
      a.tiebreak = d.a.presses;
      b.tiebreak = d.b.presses;
      this.tiebreak = { ids: [a.id, b.id], until: now + SHOWDOWN.tiebreakMs, atTimeout: true };
      this.endsAt = this.tiebreak.until;
      return;
    }
    // Ring stage at the end of the clock (3+ left): best total presses wins, everyone else is out.
    const best = Math.max(...act.map((f) => f.presses + f.pending));
    const top = act.filter((f) => f.presses + f.pending === best);
    if (this.teamOf) {
      // Team brawl: the team with the most presses left on the block keeps it (teammates stay together).
      const sum = new Map<string, number>();
      for (const f of act) sum.set(String(this.teamOf(f.id)), (sum.get(String(this.teamOf(f.id))) ?? 0) + f.presses + f.pending);
      const ranked = [...sum.entries()].sort((a, b) => b[1] - a[1]);
      const tie = ranked.length > 1 && ranked[0][1] === ranked[1][1];
      const keep = tie ? (ranked[this.rng(2)][0] as TeamId) : (ranked[0][0] as TeamId);
      for (const f of act) if (String(this.teamOf(f.id)) !== keep) this.eliminate(f, tie ? 'random' : 'time', now);
      this.winnerTeam = keep;
      const left = this.active();
      this.result = { winnerId: left.length === 1 ? left[0].id : null, reason: tie ? 'random' : 'team' };
      return;
    }
    let winner: Fighter | null = top[0];
    if (top.length > 1) winner = this.final && !this.decisive ? null : top[this.rng(top.length)];
    for (const f of act) if (f !== winner && !(winner === null && top.includes(f))) this.eliminate(f, 'time', now);
    this.result = winner ? { winnerId: winner.id, reason: top.length > 1 ? 'random' : 'time' } : { winnerId: null, reason: 'draw' };
  }

  /** Safety net (the server phase timer ran out first): end now with the normal time-out rules. */
  forceEnd(now: number) {
    if (this.result || this.startedAt === null) return;
    if (this.tiebreak) {
      const atTimeout = this.tiebreak.atTimeout;
      this.tiebreak = null;
      if (!atTimeout) this.nextElimAt = null;
    }
    this.timeout(now);
    if (!this.result) {
      // A local exact tie that would have needed another tie-break window: announced server draw.
      const act = this.active();
      const w = act[this.rng(act.length)];
      for (const f of act) if (f !== w) this.eliminate(f, 'random', now);
      this.result = { winnerId: w?.id ?? null, reason: 'random' };
      this.tiebreak = null;
    }
    this.rev++;
  }

  /** Total committed valid presses (public). */
  committed(id: string): number {
    const f = this.fighter(id);
    if (!f) return 0;
    const d = this.duel?.side(id);
    return f.presses + (d ? d.presses : 0);
  }

  /** Public state (everything here is visible to everyone; pending window presses are not sent). */
  state(): BrawlState {
    const d = this.duel;
    return {
      id: this.id,
      final: this.final,
      cell: [this.cell[0], this.cell[1]],
      fighters: this.fighters.map((f) => ({ id: f.id, presses: this.committed(f.id), progress: Math.round(Math.min(f.progress, 1.15) * 1000) / 1000, angle: Math.round(f.angle * 1000) / 1000, out: f.out ? { ...f.out } : null })),
      stage: d ? 'duel' : 'ring',
      duel: d ? { a: d.a.id, b: d.b.id, presses: [d.a.presses, d.b.presses], offset: d.offset } : null,
      leadToWin: this.leadToWin,
      maxPressRate: (this.cap * 1000) / this.windowMs,
      startedAt: this.startedAt,
      endsAt: this.endsAt,
      nextElimAt: this.tiebreak && !this.tiebreak.atTimeout ? this.tiebreak.until : this.nextElimAt,
      tiebreak: this.tiebreak ? { ids: [...this.tiebreak.ids], until: this.tiebreak.until } : null,
      result: this.result ? { ...this.result } : null,
      ...(this.winnerTeam ? { winnerTeam: this.winnerTeam } : {}),
    };
  }

  /** A participant left for good. */
  forfeit(id: string, now: number) {
    const f = this.fighter(id);
    if (!f || f.out || this.result) return;
    this.eliminate(f, 'forfeit', now);
    if (this.duel && this.duel.side(id)) {
      const other = this.active()[0];
      this.result = { winnerId: other?.id ?? null, reason: 'forfeit' };
      return;
    }
    if (this.teamDecided()) return;
    const act = this.active();
    if (act.length === 1) this.result = { winnerId: act[0].id, reason: 'forfeit' };
    else if (act.length === 2 && this.startedAt !== null) this.enterDuel(now);
  }

  /** Current server positions (out fighters stay just past the edge in their direction). */
  positions(): Map<string, Vec2> {
    const out = new Map<string, Vec2>();
    if (this.duel) {
      const [pa, pb] = this.duel.positions();
      out.set(this.duel.a.id, pa);
      out.set(this.duel.b.id, pb);
    } else if (this.fighters.length === 2) {
      // A 2-player brawl before its clock starts: already in the duel stance (no jump at the start).
      const [pa, pb] = duelPositions(this.cell, 0);
      out.set(this.fighters[0].id, pa);
      out.set(this.fighters[1].id, pb);
    }
    for (const f of this.fighters) if (!out.has(f.id)) out.set(f.id, ringPosition(this.cell, f.angle, Math.min(f.progress, 1.15)));
    return out;
  }
}
