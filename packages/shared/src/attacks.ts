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

export type AttackCheck = { ok: true; cells: Cell[] } | { ok: false; reason: 'OUT_OF_BOUNDS' | 'NOT_STANDING' };

/**
 * THE validation used by client preview, client click, server and bots: every cell of the shape
 * must be on the board AND still standing — an attack always destroys exactly `attackSize(type)`
 * blocks. (Before the Gameplay Refinement update a placement was accepted as soon as ONE cell was
 * standing, so e.g. a "double" next to a hole was shown and accepted as a one-block attack.)
 */
export function resolveAttack(type: AttackType, anchor: Cell, rotation: number, board: BoardInfo): AttackCheck {
  const cells = attackCells(type, anchor, rotation);
  if (cells.some(([x, y]) => x < 0 || y < 0 || x >= board.size || y >= board.size)) return { ok: false, reason: 'OUT_OF_BOUNDS' };
  if (cells.some(([x, y]) => board.holes.has(`${x},${y}`))) return { ok: false, reason: 'NOT_STANDING' };
  return { ok: true, cells };
}

export interface Placement {
  anchor: Cell;
  rotation: number;
  cells: Cell[];
}

/** Every valid placement of `type` that covers `cell` (any anchor, any rotation). */
export function placementsContaining(type: AttackType, cell: Cell, board: BoardInfo): Placement[] {
  const out: Placement[] = [];
  const seen = new Set<string>();
  const shape = SHAPES[type];
  for (let r = 0; r < ROTATIONS[type]; r++)
    for (const off of shape) {
      // Put shape cell `off` (after rotation) on the pointed block → that gives the anchor.
      const [dx, dy] = rot(off, r);
      const anchor: Cell = [cell[0] - dx, cell[1] - dy];
      const res = resolveAttack(type, anchor, r, board);
      if (!res.ok) continue;
      const key = res.cells
        .map((c) => `${c[0]},${c[1]}`)
        .sort()
        .join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ anchor, rotation: r, cells: res.cells });
    }
  return out;
}

/**
 * Pointer-aware placement: among the valid placements that cover the pointed block, prefer the one
 * whose centre is closest to the exact pointer position (`point` = fractional grid coordinates), so
 * pointing at the left half of a block selects it together with its LEFT neighbour, the top half with
 * the upper one, a corner picks that 2×2 square, and so on. `cycle` (R key / rotate button) steps
 * through the other valid placements. Returns null only if no valid placement covers the block.
 */
export function pickPlacement(type: AttackType, cell: Cell, point: readonly [number, number] | null, board: BoardInfo, cycle = 0): (Placement & { index: number; options: number }) | null {
  const options = placementsContaining(type, cell, board);
  if (!options.length) return null;
  const px = point ? point[0] : cell[0];
  const py = point ? point[1] : cell[1];
  const ox = px - cell[0];
  const oy = py - cell[1];
  const score = (p: Placement) => {
    const cx = p.cells.reduce((a, c) => a + c[0], 0) / p.cells.length;
    const cy = p.cells.reduce((a, c) => a + c[1], 0) / p.cells.length;
    // Orientation tie-break for symmetric shapes (triple / diagonal centred on the block).
    const align = p.cells.reduce((a, c) => a + Math.abs((c[0] - cell[0]) * ox + (c[1] - cell[1]) * oy), 0) / p.cells.length;
    return -Math.hypot(cx - px, cy - py) + 0.25 * align;
  };
  const ranked = options
    .map((p) => ({ p, s: score(p) }))
    .sort((a, b) => b.s - a.s || a.p.rotation - b.p.rotation || a.p.anchor[0] - b.p.anchor[0] || a.p.anchor[1] - b.p.anchor[1]);
  const index = ((cycle % ranked.length) + ranked.length) % ranked.length;
  return { ...ranked[index].p, index, options: ranked.length };
}

/** Smaller attack used when a type has no valid placement left on the board. */
const FALLBACK: Record<AttackType, AttackType | null> = { square: 'triple', cross: 'triple', triple: 'double', diagonal: 'double', double: 'single', single: null };

/** The attack type actually playable on this board: `type`, or the next smaller one that fits. */
export function placeableType(type: AttackType, board: BoardInfo): AttackType | null {
  let t: AttackType | null = type;
  while (t && !validPlacements(t, board).length) t = FALLBACK[t];
  return t;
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
export function validPlacements(type: AttackType, board: BoardInfo): Placement[] {
  const out: Placement[] = [];
  for (let y = 0; y < board.size; y++)
    for (let x = 0; x < board.size; x++)
      for (let r = 0; r < ROTATIONS[type]; r++) {
        const res = resolveAttack(type, [x, y], r, board);
        if (res.ok) out.push({ anchor: [x, y], rotation: r, cells: res.cells });
      }
  return out;
}
