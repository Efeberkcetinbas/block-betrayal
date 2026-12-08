import { describe, expect, it } from 'vitest';
import { ATTACK_TYPES, attackCells, attackSize, pickPlacement, placeableType, placementsContaining, resolveAttack, validPlacements } from './attacks';
import type { BoardInfo } from './rules';
import type { Cell } from './types';

/**
 * Multi-block targeting. Gameplay Refinement: every valid adjacent pair is reachable by pointing and
 * client preview/click and server share one validation. Flexible Attack System (this update): the
 * attack type is a MAXIMUM — 1 … attackSize standing blocks inside the shape footprint.
 */
let seed = 12345;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const board = (size: number, holes: string[] = []): BoardInfo => ({ size, holes: new Set(holes) });
const randomBoard = (size = 8, holeCount = 14) => {
  const holes: string[] = [];
  for (let i = 0; i < holeCount; i++) holes.push(`${Math.floor(rnd() * size)},${Math.floor(rnd() * size)}`);
  return board(size, holes);
};
const key = (cells: Cell[]) => cells.map((c) => `${c[0]},${c[1]}`).sort().join('|');
const standing = (b: BoardInfo, x: number, y: number) => x >= 0 && y >= 0 && x < b.size && y < b.size && !b.holes.has(`${x},${y}`);
const DIRS: [string, number, number][] = [
  ['left', -1, 0],
  ['right', 1, 0],
  ['up', 0, -1],
  ['down', 0, 1],
];

describe('Double Strike: every orthogonally adjacent standing pair is selectable', () => {
  for (const [name, dx, dy] of DIRS)
    it(`pointing toward the ${name} neighbour selects exactly that pair`, () => {
      const b = board(6);
      const a: Cell = [2, 2];
      const pick = pickPlacement('double', a, [a[0] + dx * 0.4, a[1] + dy * 0.4], b)!;
      expect(key(pick.cells)).toBe(key([a, [a[0] + dx, a[1] + dy]]));
      expect(resolveAttack('double', pick.anchor, pick.rotation, b).ok).toBe(true); // the server accepts it
    });

  it('exhaustive on 300 random holey boards: every pair, pointed from either block, is selected (and server-valid)', () => {
    let pairs = 0;
    for (let k = 0; k < 300; k++) {
      const b = randomBoard();
      for (let y = 0; y < b.size; y++)
        for (let x = 0; x < b.size; x++) {
          if (!standing(b, x, y)) continue;
          for (const [, dx, dy] of DIRS) {
            if (!standing(b, x + dx, y + dy)) continue;
            pairs++;
            const pick = pickPlacement('double', [x, y], [x + dx * 0.35, y + dy * 0.35], b)!;
            expect(key(pick.cells)).toBe(key([[x, y], [x + dx, y + dy]]));
            const srv = resolveAttack('double', pick.anchor, pick.rotation, b);
            expect(srv.ok && key(srv.cells)).toBe(key(pick.cells));
          }
        }
    }
    expect(pairs).toBeGreaterThan(10_000);
  });

  it('corners and edges: pointing off the board still finds the valid neighbour; R reaches the other one', () => {
    const b = board(6);
    const corner = pickPlacement('double', [0, 0], [-0.45, -0.45], b)!;
    expect(corner.options).toBe(2);
    const keys = new Set([key(corner.cells), key(pickPlacement('double', [0, 0], [-0.45, -0.45], b, 1)!.cells)]);
    expect(keys).toEqual(new Set([key([[0, 0], [1, 0]]), key([[0, 0], [0, 1]])]));
    // Right edge: pointing outward still gives a valid pair; pointing at the left half gives the left pair.
    expect(pickPlacement('double', [5, 3], [5.45, 3], b)!.cells).toHaveLength(2);
    expect(key(pickPlacement('double', [5, 3], [4.62, 3], b)!.cells)).toBe(key([[4, 3], [5, 3]]));
  });

  it('destroyed neighbours are never included, separated islands work, an isolated block is a 1-block double', () => {
    // Two islands: {0,0..1,0} and {4,4..4,5}; everything else destroyed.
    const keep = new Set(['0,0', '1,0', '4,4', '4,5']);
    const holes: string[] = [];
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) if (!keep.has(`${x},${y}`)) holes.push(`${x},${y}`);
    const b = board(6, holes);
    expect(key(pickPlacement('double', [1, 0], [1.4, 0], b)!.cells)).toBe(key([[0, 0], [1, 0]])); // right side is a hole → the left pair
    expect(key(pickPlacement('double', [4, 4], [4, 3.6], b)!.cells)).toBe(key([[4, 4], [4, 5]]));
    const iso = pickPlacement('double', [0, 0], [0, 0], board(6, holes.concat(['1,0'])))!;
    expect(iso.cells).toEqual([[0, 0]]);
    expect(iso.options).toBe(1);
  });
});

describe('all attack shapes', () => {
  it('client pick == server set: random boards × all shapes × every count; ≤ capacity, standing, inside the shape, largest possible', () => {
    let checked = 0;
    for (let k = 0; k < 150; k++) {
      const b = randomBoard(8, 18);
      for (const type of ATTACK_TYPES)
        for (let count = 1; count <= attackSize(type); count++)
          for (let n = 0; n < 6; n++) {
            const c: Cell = [Math.floor(rnd() * 8), Math.floor(rnd() * 8)];
            const pick = pickPlacement(type, c, [c[0] + rnd() - 0.5, c[1] + rnd() - 0.5], b, Math.floor(rnd() * 5), count);
            if (!standing(b, c[0], c[1])) {
              expect(pick).toBeNull(); // pointing at a destroyed block never targets
              continue;
            }
            expect(pick).not.toBeNull();
            const p = pick!;
            expect(p.cells.length).toBeGreaterThanOrEqual(1);
            expect(p.cells.length).toBeLessThanOrEqual(count);
            expect(p.cells.every(([x, y]) => standing(b, x, y))).toBe(true);
            expect(p.cells.some(([x, y]) => x === c[0] && y === c[1])).toBe(true);
            const fp = new Set(attackCells(type, p.anchor, p.rotation).map(([x, y]) => `${x},${y}`));
            expect(p.cells.every(([x, y]) => fp.has(`${x},${y}`))).toBe(true);
            // The server accepts exactly this set (same shared function).
            const srv = resolveAttack(type, p.anchor, p.rotation, b, p.cells);
            expect(srv.ok && key(srv.cells)).toBe(key(p.cells));
            // Largest possible: no footprint containing the block offers more standing cells (up to count).
            const best = Math.min(count, ...[0].map(() => Math.max(...placementsContaining(type, c, b, attackSize(type)).map((q) => q.cells.length))));
            expect(p.cells.length).toBe(best);
            checked++;
          }
    }
    expect(checked).toBeGreaterThan(5000);
  });

  it('cycling (R / rotate button) visits every valid placement covering the block exactly once', () => {
    const b = randomBoard(8, 6);
    for (const type of ATTACK_TYPES) {
      const c: Cell = [3, 3];
      if (!standing(b, 3, 3)) continue;
      const all = placementsContaining(type, c, b);
      const visited = new Set(Array.from({ length: all.length }, (_, i) => key(pickPlacement(type, c, [3.1, 2.8], b, i)!.cells)));
      expect(visited.size).toBe(all.length);
    }
  });

  it('pointer side picks the expected square / triple orientation', () => {
    const b = board(6);
    expect(key(pickPlacement('square', [2, 2], [2.4, 2.4], b)!.cells)).toBe(key([[2, 2], [3, 2], [2, 3], [3, 3]]));
    expect(key(pickPlacement('square', [2, 2], [1.6, 1.6], b)!.cells)).toBe(key([[1, 1], [2, 1], [1, 2], [2, 2]]));
    expect(key(pickPlacement('triple', [2, 2], [2.1, 2.4], b)!.cells)).toBe(key([[2, 1], [2, 2], [2, 3]]));
    expect(key(pickPlacement('triple', [2, 2], [2.4, 2.1], b)!.cells)).toBe(key([[1, 2], [2, 2], [3, 2]]));
  });

  it('no type fallback needed any more: every shape is playable while one block stands', () => {
    const checker: string[] = [];
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) if ((x + y) % 2) checker.push(`${x},${y}`);
    const b = board(6, checker); // only isolated blocks remain
    for (const t of ATTACK_TYPES) expect(placeableType(t, b)).toBe(t);
    expect(placeableType('square', board(2, ['0,0', '1,0', '0,1']))).toBe('square');
    expect(validPlacements('single', board(2, ['0,0', '1,0', '0,1']))).toHaveLength(1);
  });
});

describe('Flexible Attack System — the attack size is a maximum', () => {
  const only = (size: number, keep: string[]) => {
    const k = new Set(keep);
    const holes: string[] = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!k.has(`${x},${y}`)) holes.push(`${x},${y}`);
    return board(size, holes);
  };

  it('example 1: double strike on an isolated block destroys that one block', () => {
    const b = only(6, ['3,3', '0,0', '5,5']);
    const p = pickPlacement('double', [3, 3], [3.3, 3], b)!;
    expect(p.cells).toEqual([[3, 3]]);
    expect(resolveAttack('double', p.anchor, p.rotation, b, p.cells)).toEqual({ ok: true, cells: [[3, 3]] });
  });

  it('example 2: triple strike with only two standing neighbours destroys both', () => {
    const b = only(6, ['2,2', '3,2']);
    const p = pickPlacement('triple', [2, 2], [2.4, 2], b)!;
    expect(key(p.cells)).toBe(key([[2, 2], [3, 2]]));
    expect(resolveAttack('triple', p.anchor, p.rotation, b, p.cells).ok).toBe(true);
  });

  it('example 3: cross strike with three of five destroyed destroys the remaining two (even non-adjacent arms)', () => {
    // Cross around (2,2): centre + right + up destroyed → left (1,2) and down (2,3) remain.
    const b = board(6, ['2,2', '3,2', '2,1']);
    const explicit = resolveAttack('cross', [2, 2], 0, b, [[1, 2], [2, 3]]);
    expect(explicit.ok).toBe(true);
    expect(resolveAttack('cross', [2, 2], 0, b)).toMatchObject({ ok: true, cells: [[1, 2], [2, 3]] });
    // On a board with only these two blocks left, pointing at one arm selects both (2/5).
    const lone = only(6, ['1,2', '2,3']);
    const p = pickPlacement('cross', [1, 2], [1, 2], lone)!;
    expect(key(p.cells)).toBe(key([[1, 2], [2, 3]]));
    expect(resolveAttack('cross', p.anchor, p.rotation, lone, p.cells).ok).toBe(true);
  });

  it('example 4: all three standing, the destroyer chooses 1 (or 2) — the pointed block is always included', () => {
    const b = board(6);
    const one = pickPlacement('triple', [2, 2], [2.2, 2], b, 0, 1)!;
    expect(one.cells).toEqual([[2, 2]]);
    const two = pickPlacement('triple', [2, 2], [2.4, 2], b, 0, 2)!;
    expect(key(two.cells)).toBe(key([[2, 2], [3, 2]]));
    for (const p of [one, two]) expect(resolveAttack('triple', p.anchor, p.rotation, b, p.cells).ok).toBe(true);
    // Square 1…4 and cross 1…5 on a full board.
    for (const [type, cap] of [['square', 4], ['cross', 5]] as const)
      for (let n = 1; n <= cap; n++) {
        const p = pickPlacement(type, [2, 2], [2, 2], b, 0, n)!;
        expect(p.cells).toHaveLength(n);
        expect(resolveAttack(type, p.anchor, p.rotation, b, p.cells).ok).toBe(true);
      }
  });

  it('example 5: an area with no standing block is invalid', () => {
    const b = board(6, ['2,2', '3,2']);
    expect(resolveAttack('double', [2, 2], 0, b)).toMatchObject({ ok: false, reason: 'NOT_STANDING' });
    expect(pickPlacement('double', [2, 2], [2, 2], b)).toBeNull();
    expect(resolveAttack('double', [-5, -5], 0, board(6))).toMatchObject({ ok: false });
  });

  it('server rejects: over capacity, duplicates, outside the shape, off the board, destroyed, empty', () => {
    const b = board(6, ['4,4']);
    expect(resolveAttack('double', [1, 1], 0, b, [[1, 1], [2, 1], [3, 1]])).toMatchObject({ ok: false, reason: 'TOO_MANY' });
    expect(resolveAttack('double', [1, 1], 0, b, [[1, 1], [1, 1]])).toMatchObject({ ok: false, reason: 'DUPLICATE' });
    expect(resolveAttack('triple', [1, 1], 0, b, [[0, 1], [4, 0]])).toMatchObject({ ok: false, reason: 'OUTSIDE_SHAPE' }); // far apart
    expect(resolveAttack('square', [1, 1], 0, b, [[1, 1], [2, 2]]).ok).toBe(true); // both inside the square
    expect(resolveAttack('double', [5, 1], 0, b, [[6, 1]])).toMatchObject({ ok: false, reason: 'OUT_OF_BOUNDS' });
    expect(resolveAttack('double', [3, 4], 0, b, [[4, 4]])).toMatchObject({ ok: false, reason: 'NOT_STANDING' });
    expect(resolveAttack('double', [1, 1], 0, b, [])).toMatchObject({ ok: false, reason: 'EMPTY' });
  });
});
