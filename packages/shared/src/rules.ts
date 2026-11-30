/**
 * Pure game rules. No I/O, no timers, no randomness except through an injected RNG.
 * Used by the authoritative server engine, the offline practice engine and the client
 * (for local previews only — the client is never trusted).
 */
import {
  NAME_MAX,
  NAME_MIN,
  SUDDEN_DEATH_EVERY,
  SUDDEN_DEATH_MAX_TARGETS,
  SUDDEN_DEATH_MIN_PLANNING,
  SUDDEN_DEATH_START_ROUND,
} from './constants';
import type { Cell, ErrorCode } from './types';

export type Rng = (maxExclusive: number) => number;

export const cellKey = (c: Cell): string => `${c[0]},${c[1]}`;
export const parseKey = (k: string): Cell => {
  const [x, y] = k.split(',').map(Number);
  return [x, y];
};
export const sameCell = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1];
export const manhattan = (a: Cell, b: Cell) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
export const isAdjacent = (a: Cell, b: Cell) => manhattan(a, b) === 1;
export const inBounds = (c: Cell, size: number) =>
  Number.isInteger(c[0]) && Number.isInteger(c[1]) && c[0] >= 0 && c[1] >= 0 && c[0] < size && c[1] < size;

export const DIRS: readonly Cell[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export interface BoardInfo {
  size: number;
  holes: ReadonlySet<string>;
}

export const isWalkable = (c: Cell, board: BoardInfo) => inBounds(c, board.size) && !board.holes.has(cellKey(c));

export type RuleCheck = { ok: true } | { ok: false; error: ErrorCode };

/**
 * A path is the list of cells a player steps onto, excluding the start cell.
 * An empty path means "stay where you are".
 */
export function validatePath(start: Cell, path: readonly Cell[], board: BoardInfo, maxMoves: number): RuleCheck {
  if (!Array.isArray(path)) return { ok: false, error: 'INVALID_PATH' };
  if (path.length > maxMoves) return { ok: false, error: 'TOO_MANY_MOVES' };
  let prev = start;
  for (const step of path) {
    if (!isWalkable(step, board)) return { ok: false, error: 'INVALID_PATH' };
    if (!isAdjacent(prev, step)) return { ok: false, error: 'INVALID_PATH' };
    prev = step;
  }
  return { ok: true };
}

export const finalCell = (start: Cell, path: readonly Cell[]): Cell => (path.length ? path[path.length - 1] : start);

export function validateTargets(targets: readonly Cell[], board: BoardInfo, maxTargets: number): RuleCheck {
  if (targets.length > maxTargets) return { ok: false, error: 'TOO_MANY_TARGETS' };
  const seen = new Set<string>();
  for (const t of targets) {
    if (!isWalkable(t, board)) return { ok: false, error: 'INVALID_TARGET' };
    const k = cellKey(t);
    if (seen.has(k)) return { ok: false, error: 'INVALID_TARGET' };
    seen.add(k);
  }
  return { ok: true };
}

/** Everyone whose FINAL cell is a destroyed target falls. Passing over a target is safe. */
export function resolveDestruction(finals: Record<string, Cell>, targets: readonly Cell[]): string[] {
  const t = new Set(targets.map(cellKey));
  return Object.entries(finals)
    .filter(([, c]) => t.has(cellKey(c)))
    .map(([id]) => id)
    .sort();
}

/** Breadth-first distances from a cell over walkable blocks. */
export function reachable(from: Cell, board: BoardInfo, maxSteps: number): Map<string, number> {
  const dist = new Map<string, number>([[cellKey(from), 0]]);
  let frontier: Cell[] = [from];
  for (let d = 1; d <= maxSteps && frontier.length; d++) {
    const next: Cell[] = [];
    for (const c of frontier) {
      for (const [dx, dy] of DIRS) {
        const n: Cell = [c[0] + dx, c[1] + dy];
        const k = cellKey(n);
        if (dist.has(k) || !isWalkable(n, board)) continue;
        dist.set(k, d);
        next.push(n);
      }
    }
    frontier = next;
  }
  return dist;
}

/** Shortest walkable path from -> to (excluding `from`), or null if longer than maxSteps. */
export function shortestPath(from: Cell, to: Cell, board: BoardInfo, maxSteps: number): Cell[] | null {
  if (sameCell(from, to)) return [];
  if (!isWalkable(to, board)) return null;
  const prev = new Map<string, Cell | null>([[cellKey(from), null]]);
  let frontier: Cell[] = [from];
  for (let d = 1; d <= maxSteps && frontier.length; d++) {
    const next: Cell[] = [];
    for (const c of frontier) {
      for (const [dx, dy] of DIRS) {
        const n: Cell = [c[0] + dx, c[1] + dy];
        const k = cellKey(n);
        if (prev.has(k) || !isWalkable(n, board)) continue;
        prev.set(k, c);
        if (sameCell(n, to)) {
          const out: Cell[] = [n];
          let p = c;
          while (!sameCell(p, from)) {
            out.unshift(p);
            p = prev.get(cellKey(p))!;
          }
          return out;
        }
        next.push(n);
      }
    }
    frontier = next;
  }
  return null;
}

export function gridSizeForPlayers(n: number): number {
  if (n <= 3) return 5;
  if (n <= 5) return 6;
  if (n <= 8) return 7;
  return 8;
}

export function walkableCells(board: BoardInfo): Cell[] {
  const out: Cell[] = [];
  for (let y = 0; y < board.size; y++)
    for (let x = 0; x < board.size; x++) if (!board.holes.has(`${x},${y}`)) out.push([x, y]);
  return out;
}

/**
 * Fair spawn distribution: farthest-point sampling over walkable cells, starting
 * from a random cell on the outer ring. If there are more players than cells
 * (never with the supported sizes) players share cells.
 */
export function computeSpawns(board: BoardInfo, count: number, rng: Rng): Cell[] {
  const cells = walkableCells(board);
  if (!cells.length) throw new Error('No walkable cells');
  const edge = cells.filter(([x, y]) => x === 0 || y === 0 || x === board.size - 1 || y === board.size - 1);
  const pool = edge.length ? edge : cells;
  const chosen: Cell[] = [pool[rng(pool.length)]];
  while (chosen.length < count) {
    let best: Cell[] = [];
    let bestScore = -1;
    for (const c of cells) {
      if (chosen.some((s) => sameCell(s, c)) && chosen.length < cells.length) continue;
      const score = Math.min(...chosen.map((s) => manhattan(s, c)));
      if (score > bestScore) {
        bestScore = score;
        best = [c];
      } else if (score === bestScore) best.push(c);
    }
    chosen.push(best[rng(best.length)]);
  }
  // Shuffle so spawn order does not correlate with join order.
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return chosen;
}

export function targetsForRound(round: number, suddenDeath: boolean): number {
  if (!suddenDeath || round < SUDDEN_DEATH_START_ROUND) return 1;
  const extra = 1 + Math.floor((round - SUDDEN_DEATH_START_ROUND) / SUDDEN_DEATH_EVERY);
  return Math.min(SUDDEN_DEATH_MAX_TARGETS, 1 + extra);
}

export function planningSecondsForRound(base: number, round: number, suddenDeath: boolean): number {
  if (!suddenDeath || round < SUDDEN_DEATH_START_ROUND) return base;
  return Math.max(SUDDEN_DEATH_MIN_PLANNING, Math.min(base, Math.round(base * 0.66)));
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g;

export function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(CONTROL, '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) return null;
  return name;
}
