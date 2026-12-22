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

export interface RoundTimeConfig {
  byAlive: readonly { maxAlive: number; seconds: number }[];
  suddenDeathSeconds: number;
  minSeconds: number;
  stallRoundsForFaster: number;
  crampedBlocksPerPlayer: number;
  lateMatchSeconds: number;
}
export interface SuddenDeathTiming {
  afterStallRounds: number;
  afterMatchSeconds: number;
  afterRound: number;
}
export interface MatchLimit {
  maxRounds: number;
  maxMatchSeconds: number;
}

/**
 * Dynamic movement length (seconds) — fewer players, less space or a stalled match ⇒ faster rounds.
 * `cfg`: a mode's own table (P15 Speed); default = Classic's GameBalanceConfig.roundTime.
 */
export function computeMoveSeconds(ctx: TempoContext, fixed = 0, cfg: RoundTimeConfig = B.roundTime): number {
  if (ctx.suddenDeath) return cfg.suddenDeathSeconds;
  if (fixed > 0) return fixed;
  const base = cfg.byAlive.find((b) => ctx.alive <= b.maxAlive)?.seconds ?? cfg.byAlive[cfg.byAlive.length - 1].seconds;
  let s = base;
  if (ctx.stallRounds >= cfg.stallRoundsForFaster) s -= 1;
  if (walkableCells(ctx.board).length / Math.max(1, ctx.alive) < cfg.crampedBlocksPerPlayer) s -= 1;
  if (ctx.matchSeconds > cfg.lateMatchSeconds) s -= 1;
  return Math.max(cfg.minSeconds, s);
}

export function shouldStartSuddenDeath(ctx: TempoContext, cfg: SuddenDeathTiming = B.suddenDeath): boolean {
  return ctx.stallRounds >= cfg.afterStallRounds || ctx.matchSeconds >= cfg.afterMatchSeconds || ctx.round >= cfg.afterRound;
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

export function isMatchOverByLimit(round: number, matchSeconds: number, cfg: MatchLimit = B.match): boolean {
  return round >= cfg.maxRounds || matchSeconds >= cfg.maxMatchSeconds;
}
