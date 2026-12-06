/**
 * Presentation-only configuration: destruction effect choice and gameplay "moments".
 * NOTHING here changes the rules, timings or outcome of a round — effects and moments only
 * decide what players see and hear. Balance values live in `balance.ts`.
 */
import type { Rng } from './rules';
import type { Cell, Vec2 } from './types';

export const DESTRUCTION_EFFECTS = [
  'classic',
  'thunder',
  'meteor',
  'blackhole',
  'frozen',
  'laser',
  'glitch',
  'collapse',
  'portal',
  'lava',
  'energy',
] as const;
export type DestructionEffectId = (typeof DESTRUCTION_EFFECTS)[number];

export interface RoundEffect {
  id: DestructionEffectId;
  /** Deterministic seed so every client renders the same procedural variation. */
  seed: number;
}

export const PresentationConfig = {
  effects: {
    /** An effect is not picked again while it is among the last N used in this match. */
    noRepeatWindow: 5,
  },
  moments: {
    /** Survivor whose position is within this distance (blocks) of a destroyed block's edge. */
    closeCallDistance: 0.3,
    /** Last-second escape: stood on a block that got destroyed within this window before the freeze. */
    lastSecondWindowMs: 2000,
    /** At most this many moments are announced per round (highest priority first). */
    maxPerRound: 2,
  },
} as const;

/** Picks the next destruction effect: uniform over effects not used in the recent window. */
export function pickEffect(recent: readonly DestructionEffectId[], rng: Rng): RoundEffect {
  const window = recent.slice(-PresentationConfig.effects.noRepeatWindow);
  const pool = DESTRUCTION_EFFECTS.filter((e) => !window.includes(e));
  const options = pool.length ? pool : DESTRUCTION_EFFECTS;
  return { id: options[rng(options.length)], seed: rng(2 ** 30) };
}

export type MomentKind = 'finalSurvivor' | 'finalTwo' | 'multiElim' | 'tripleElim' | 'doubleElim' | 'lastSecond' | 'closeCall' | 'noCasualties';

export interface GameplayMoment {
  kind: MomentKind;
  playerIds: string[];
}

const PRIORITY: MomentKind[] = ['finalSurvivor', 'finalTwo', 'multiElim', 'tripleElim', 'doubleElim', 'lastSecond', 'closeCall', 'noCasualties'];

/** Distance from a point to the nearest edge of a cell (0 when inside it). */
export function distToCell(p: Vec2, c: Cell) {
  const dx = Math.max(0, Math.abs(p[0] - c[0]) - 0.5);
  const dy = Math.max(0, Math.abs(p[1] - c[1]) - 0.5);
  return Math.hypot(dx, dy);
}

export interface MomentInput {
  /** Final positions of players still standing after the collapse (survivors of the round). */
  survivors: Record<string, Vec2>;
  /** Destroyed cells (attack + shrink). */
  destroyed: Cell[];
  /** Number of players eliminated this round (fell during movement or in the collapse). */
  eliminatedCount: number;
  aliveAfter: number;
  aliveBefore: number;
  /** Server-side trail samples of the last seconds of movement (never sent to clients). */
  trails: ReadonlyMap<string, readonly { t: number; x: number; y: number }[]>;
  movementEndedAt: number;
}

/**
 * Server-verified highlight moments of a round. Computed only from the authoritative outcome and
 * the server-side movement trail; published after the reveal. Never says who the destroyer is.
 * Returns ALL detected moments (for stats) and the announced subset.
 */
export function computeMoments(i: MomentInput): { all: GameplayMoment[]; announced: GameplayMoment[] } {
  const cfg = PresentationConfig.moments;
  const all: GameplayMoment[] = [];
  const destroyed = new Set(i.destroyed.map((c) => `${c[0]},${c[1]}`));
  if (i.aliveAfter === 1 && i.aliveBefore > 1) all.push({ kind: 'finalSurvivor', playerIds: Object.keys(i.survivors) });
  else if (i.aliveAfter === 2 && i.aliveBefore > 2) all.push({ kind: 'finalTwo', playerIds: Object.keys(i.survivors) });
  if (i.eliminatedCount >= 4) all.push({ kind: 'multiElim', playerIds: [] });
  else if (i.eliminatedCount === 3) all.push({ kind: 'tripleElim', playerIds: [] });
  else if (i.eliminatedCount === 2) all.push({ kind: 'doubleElim', playerIds: [] });
  if (i.eliminatedCount === 0 && i.aliveAfter > 1) all.push({ kind: 'noCasualties', playerIds: [] });
  const lastSecond: string[] = [];
  const close: string[] = [];
  for (const [id, pos] of Object.entries(i.survivors).sort(([a], [b]) => a.localeCompare(b))) {
    const trail = i.trails.get(id) ?? [];
    const wasOnTarget = trail.some((s) => s.t >= i.movementEndedAt - cfg.lastSecondWindowMs && destroyed.has(`${Math.round(s.x)},${Math.round(s.y)}`));
    if (wasOnTarget) {
      lastSecond.push(id);
      continue;
    }
    if (i.destroyed.some((c) => distToCell(pos, c) < cfg.closeCallDistance)) close.push(id);
  }
  if (lastSecond.length) all.push({ kind: 'lastSecond', playerIds: lastSecond });
  if (close.length) all.push({ kind: 'closeCall', playerIds: close });
  all.sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind));
  return { all, announced: all.slice(0, cfg.maxPerRound) };
}
