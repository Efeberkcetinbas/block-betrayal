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

export type AttackReason = 'OUT_OF_BOUNDS' | 'NOT_STANDING' | 'EMPTY' | 'TOO_MANY' | 'DUPLICATE' | 'OUTSIDE_SHAPE';
export type AttackCheck = { ok: true; cells: Cell[] } | { ok: false; reason: AttackReason };

const onBoard = ([x, y]: Cell, board: BoardInfo) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < board.size && y < board.size;
const standingCell = (c: Cell, board: BoardInfo) => onBoard(c, board) && !board.holes.has(`${c[0]},${c[1]}`);

/** The standing, on-board cells of a shape's footprint (destroyed / off-board cells are skipped). */
export function standingFootprint(type: AttackType, anchor: Cell, rotation: number, board: BoardInfo): Cell[] {
  return attackCells(type, anchor, rotation).filter((c) => standingCell(c, board));
}

/**
 * THE target validation used by client preview, client click, server, Lab and bots (Flexible Attack System).
 *
 * The attack type sets the shape and the MAXIMUM number of blocks (`attackSize`), not a required count:
 * a target is any set of 1 … attackSize distinct, on-board, standing blocks that all lie inside the
 * shape's footprint at (anchor, rotation). Destroyed or off-board footprint cells are simply not part of
 * the target, and the destroyer may deliberately pick fewer blocks than the capacity.
 * Without `cells` the target is every standing footprint cell (bots, auto-target, old clients).
 */
export function resolveAttack(type: AttackType, anchor: Cell, rotation: number, board: BoardInfo, cells?: readonly Cell[]): AttackCheck {
  const footprint = attackCells(type, anchor, rotation);
  if (cells === undefined) {
    const standing = footprint.filter((c) => standingCell(c, board));
    return standing.length ? { ok: true, cells: standing } : { ok: false, reason: 'NOT_STANDING' };
  }
  if (cells.length === 0) return { ok: false, reason: 'EMPTY' };
  if (cells.length > attackSize(type)) return { ok: false, reason: 'TOO_MANY' };
  const keys = new Set(cells.map((c) => `${c[0]},${c[1]}`));
  if (keys.size !== cells.length) return { ok: false, reason: 'DUPLICATE' };
  if (cells.some((c) => !onBoard(c, board))) return { ok: false, reason: 'OUT_OF_BOUNDS' };
  if (cells.some((c) => board.holes.has(`${c[0]},${c[1]}`))) return { ok: false, reason: 'NOT_STANDING' };
  const fp = new Set(footprint.map((c) => `${c[0]},${c[1]}`));
  if ([...keys].some((k) => !fp.has(k))) return { ok: false, reason: 'OUTSIDE_SHAPE' };
  return { ok: true, cells: cells.map((c) => [c[0], c[1]] as const) };
}

export interface Placement {
  anchor: Cell;
  rotation: number;
  /** The blocks this placement destroys (standing footprint cells, trimmed to the chosen count). */
  cells: Cell[];
}

/**
 * The `count` standing footprint blocks closest to the pointed block (always included): with a
 * smaller count the destroyer gets a smaller part of the same shape around the block they point at.
 */
function trimAround(standing: Cell[], cell: Cell, count: number): Cell[] {
  return standing
    .map((c, i) => ({ c, i, d: (c[0] - cell[0]) ** 2 + (c[1] - cell[1]) ** 2 }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .slice(0, Math.max(1, count))
    .map((e) => e.c);
}

/**
 * Every distinct target of `type` that contains the pointed (standing) block: all anchors and rotations
 * whose footprint covers it, each reduced to its standing cells and then to `count` blocks (default =
 * the full capacity). De-duplicated by the resulting block set; only the largest sets are kept.
 */
export function placementsContaining(type: AttackType, cell: Cell, board: BoardInfo, count = attackSize(type)): Placement[] {
  if (!standingCell(cell, board)) return [];
  const out: Placement[] = [];
  const seen = new Set<string>();
  const shape = SHAPES[type];
  const n = Math.max(1, Math.min(attackSize(type), count));
  for (let r = 0; r < ROTATIONS[type]; r++)
    for (const off of shape) {
      // Put shape cell `off` (after rotation) on the pointed block → that gives the anchor.
      const [dx, dy] = rot(off, r);
      const anchor: Cell = [cell[0] - dx, cell[1] - dy];
      const cells = trimAround(standingFootprint(type, anchor, r, board), cell, n);
      const key = cells
        .map((c) => `${c[0]},${c[1]}`)
        .sort()
        .join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ anchor, rotation: r, cells });
    }
  // Offer only the largest achievable sets (up to `count`): near holes / edges as many blocks as fit;
  // using fewer on purpose is the job of the count control, not of R.
  const most = out.reduce((m, p) => Math.max(m, p.cells.length), 0);
  return out.filter((p) => p.cells.length === most);
}

/**
 * Pointer-aware target choice: among the targets that contain the pointed block, prefer the one
 * whose centre is closest to the exact pointer position (`point` = fractional grid coordinates), so
 * pointing at the left half of a block selects it together with its LEFT neighbour, and so on.
 * `cycle` (R key / rotate button) steps through the other options; `count` (Z/X, −/+) is how many
 * blocks the destroyer wants to use (1 … attackSize). Null only when the pointed block is not standing.
 */
export function pickPlacement(
  type: AttackType,
  cell: Cell,
  point: readonly [number, number] | null,
  board: BoardInfo,
  cycle = 0,
  count = attackSize(type),
): (Placement & { index: number; options: number }) | null {
  const options = placementsContaining(type, cell, board, count);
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
    // Prefer using more of the chosen count, then the pointer position.
    return p.cells.length * 10 - Math.hypot(cx - px, cy - py) + 0.25 * align;
  };
  const ranked = options
    .map((p) => ({ p, s: score(p) }))
    .sort((a, b) => b.s - a.s || a.p.rotation - b.p.rotation || a.p.anchor[0] - b.p.anchor[0] || a.p.anchor[1] - b.p.anchor[1]);
  const index = ((cycle % ranked.length) + ranked.length) % ranked.length;
  return { ...ranked[index].p, index, options: ranked.length };
}

/**
 * Smaller attack used when a type has no valid placement left on the board. With flexible targets a
 * placement only needs one standing block, so this only matters on an empty board.
 */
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

/**
 * Every (anchor, rotation) of a shape that hits at least one standing block, with the blocks it would
 * destroy. Anchors may lie off the board (a shape can overhang the edge), so isolated / edge blocks are
 * reachable with every shape.
 */
export function validPlacements(type: AttackType, board: BoardInfo): Placement[] {
  const out: Placement[] = [];
  for (let y = -1; y <= board.size; y++)
    for (let x = -1; x <= board.size; x++)
      for (let r = 0; r < ROTATIONS[type]; r++) {
        const res = resolveAttack(type, [x, y], r, board);
        if (res.ok) out.push({ anchor: [x, y], rotation: r, cells: res.cells });
      }
  return out;
}
