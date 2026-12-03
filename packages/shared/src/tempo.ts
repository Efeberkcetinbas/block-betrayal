/**
 * Match tempo: dynamic round length, sudden death and platform shrinking.
 * Pure functions driven by GameBalanceConfig so they can be unit-tested and simulated.
 */
import { GameBalanceConfig } from './balance';
import { pickWeighted, type AttackMode, type AttackType } from './attacks';
import { walkableCells, type BoardInfo, type Rng } from './rules';
import type { Cell } from './types';

const B = GameBalanceConfig;

export interface TempoContext {
  alive: number;
  board: BoardInfo;
  /** Rounds in a row without any elimination. */
  stallRounds: number;
  matchSeconds: number;
  round: number;
  suddenDeath: boolean;
}

/** Dynamic movement length (seconds) — fewer players, less space or a stalled match ⇒ faster rounds. */
export function computeMoveSeconds(ctx: TempoContext, fixed = 0): number {
  if (ctx.suddenDeath) return B.roundTime.suddenDeathSeconds;
  if (fixed > 0) return fixed;
  const base = B.roundTime.byAlive.find((b) => ctx.alive <= b.maxAlive)?.seconds ?? B.roundTime.byAlive[B.roundTime.byAlive.length - 1].seconds;
  let s = base;
  if (ctx.stallRounds >= B.roundTime.stallRoundsForFaster) s -= 1;
  if (walkableCells(ctx.board).length / Math.max(1, ctx.alive) < B.roundTime.crampedBlocksPerPlayer) s -= 1;
  if (ctx.matchSeconds > B.roundTime.lateMatchSeconds) s -= 1;
  return Math.max(B.roundTime.minSeconds, s);
}

export function shouldStartSuddenDeath(ctx: TempoContext): boolean {
  return (
    ctx.stallRounds >= B.suddenDeath.afterStallRounds ||
    ctx.matchSeconds >= B.suddenDeath.afterMatchSeconds ||
    ctx.round >= B.suddenDeath.afterRound
  );
}

export function pickAttackType(mode: AttackMode, suddenDeath: boolean, rng: Rng, alive = 3): AttackType {
  if (suddenDeath) return pickWeighted(alive <= 2 ? B.attacks.suddenDeathDuelWeights : B.attacks.suddenDeathWeights, rng);
  if (mode === 'classic') return 'single';
  return pickWeighted(alive <= 2 ? B.attacks.suddenDeathDuelWeights : B.attacks.mixedWeights, rng);
}

/**
 * The outermost ring of the remaining platform (by distance from the board center).
 * Announced a full round ahead of collapsing, so everyone can walk to safety.
 * Never removes so much that fewer than `minBlocksPerPlayer × alive` blocks remain.
 */
export function shrinkRing(board: BoardInfo, alive: number): Cell[] {
  const cells = walkableCells(board);
  if (!cells.length) return [];
  const c = (board.size - 1) / 2;
  const ring = (p: Cell) => Math.max(Math.abs(p[0] - c), Math.abs(p[1] - c));
  const outer = Math.max(...cells.map(ring));
  const candidates = cells.filter((p) => ring(p) >= outer - 0.01);
  const keep = B.suddenDeath.minBlocksPerPlayer * Math.max(1, alive);
  if (cells.length - candidates.length < keep) return [];
  return candidates;
}

export function isMatchOverByLimit(round: number, matchSeconds: number): boolean {
  return round >= B.match.maxRounds || matchSeconds >= B.match.maxMatchSeconds;
}
