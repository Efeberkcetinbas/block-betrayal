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
import type { Cell, ErrorCode, Vec2 } from './types';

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

export function windowCap(rate = SHOWDOWN.maxPressRate, windowMs = SHOWDOWN.windowMs) {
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

interface Side {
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

  constructor(cell: Cell, aId: string, bId: string, readonly windowMs = SHOWDOWN.windowMs, rate = SHOWDOWN.maxPressRate, readonly leadToWin = SHOWDOWN.leadToWin) {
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
    if (!Number.isInteger(seq) || seq <= s.lastSeq) return 'BAD_PAYLOAD';
    s.lastSeq = seq;
    const w = this.windowAt(now);
    if (w !== s.window) {
      s.window = w;
      s.windowCount = 0;
    }
    if (s.windowCount >= this.cap) {
      s.rejected++;
      return 'RATE_LIMITED';
    }
    s.windowCount++;
    s.pending++;
    return null;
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
