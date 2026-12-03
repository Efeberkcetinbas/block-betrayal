/**
 * Destroyer attack shapes. The server picks the attack TYPE each round (public); the
 * destroyer picks anchor + rotation (secret). Cells are relative to the anchor block.
 */
import type { BoardInfo, Rng } from './rules';
import type { Cell } from './types';

export type AttackType = 'single' | 'double' | 'triple' | 'square' | 'cross' | 'diagonal';
export type AttackMode = 'classic' | 'mixed';

export const ATTACK_TYPES: AttackType[] = ['single', 'double', 'triple', 'square', 'cross', 'diagonal'];

const SHAPES: Record<AttackType, Cell[]> = {
  single: [[0, 0]],
  double: [
    [0, 0],
    [1, 0],
  ],
  triple: [
    [-1, 0],
    [0, 0],
    [1, 0],
  ],
  square: [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ],
  cross: [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ],
  diagonal: [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
};

/** Number of visually distinct rotations per shape. */
export const ROTATIONS: Record<AttackType, number> = { single: 1, double: 4, triple: 2, square: 4, cross: 1, diagonal: 2 };

export const attackSize = (t: AttackType) => SHAPES[t].length;

const rot = ([x, y]: Cell, r: number): Cell => {
  let p: Cell = [x, y];
  for (let i = 0; i < (r % 4 + 4) % 4; i++) p = [-p[1], p[0]];
  return p;
};

/** Absolute cells covered by an attack (may include out-of-bounds cells). */
export function attackCells(type: AttackType, anchor: Cell, rotation: number): Cell[] {
  const r = rotation % ROTATIONS[type];
  return SHAPES[type].map((c) => {
    const [dx, dy] = rot(c, r);
    return [anchor[0] + dx, anchor[1] + dy] as const;
  });
}

export type AttackCheck = { ok: true; cells: Cell[] } | { ok: false; reason: 'OUT_OF_BOUNDS' | 'NOTHING_TO_DESTROY' };

/** All cells must lie on the board and at least one must still be standing. Returns only standing cells. */
export function resolveAttack(type: AttackType, anchor: Cell, rotation: number, board: BoardInfo): AttackCheck {
  const cells = attackCells(type, anchor, rotation);
  if (cells.some(([x, y]) => x < 0 || y < 0 || x >= board.size || y >= board.size)) return { ok: false, reason: 'OUT_OF_BOUNDS' };
  const standing = cells.filter(([x, y]) => !board.holes.has(`${x},${y}`));
  if (!standing.length) return { ok: false, reason: 'NOTHING_TO_DESTROY' };
  return { ok: true, cells: standing };
}

export function pickWeighted<T extends string>(weights: Record<T, number>, rng: Rng): T {
  const entries = Object.entries(weights) as [T, number][];
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let r = rng(Math.max(1, Math.round(total * 100))) / 100;
  for (const [k, w] of entries) {
    if (w <= 0) continue;
    if (r < w) return k;
    r -= w;
  }
  return entries.find(([, w]) => w > 0)![0];
}

/** Every valid (anchor, rotation) for a shape on the current board. */
export function validPlacements(type: AttackType, board: BoardInfo): { anchor: Cell; rotation: number; cells: Cell[] }[] {
  const out: { anchor: Cell; rotation: number; cells: Cell[] }[] = [];
  for (let y = 0; y < board.size; y++)
    for (let x = 0; x < board.size; x++)
      for (let r = 0; r < ROTATIONS[type]; r++) {
        const res = resolveAttack(type, [x, y], r, board);
        if (res.ok) out.push({ anchor: [x, y], rotation: r, cells: res.cells });
      }
  return out;
}
