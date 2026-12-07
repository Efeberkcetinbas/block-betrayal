import { describe, expect, it } from 'vitest';
import { ATTACK_TYPES, attackSize, pickPlacement, placeableType, placementsContaining, resolveAttack, validPlacements, type AttackType } from './attacks';
import type { BoardInfo } from './rules';
import type { Cell } from './types';

/**
 * Gameplay Refinement — multi-block targeting. These tests reproduce the reported problem
 * ("two standing neighbours but I cannot select them") and pin the fix: the client preview/click and
 * the server use the same shared functions, every valid adjacent pair is reachable by pointing, and
 * every attack covers exactly its size in standing blocks.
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

  it('destroyed neighbours are never included, separated islands work, an isolated block has no double', () => {
    // Two islands: {0,0..1,0} and {4,4..4,5}; everything else destroyed.
    const keep = new Set(['0,0', '1,0', '4,4', '4,5']);
    const holes: string[] = [];
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) if (!keep.has(`${x},${y}`)) holes.push(`${x},${y}`);
    const b = board(6, holes);
    expect(key(pickPlacement('double', [1, 0], [1.4, 0], b)!.cells)).toBe(key([[0, 0], [1, 0]])); // right side is a hole → the left pair
    expect(key(pickPlacement('double', [4, 4], [4, 3.6], b)!.cells)).toBe(key([[4, 4], [4, 5]]));
    expect(pickPlacement('double', [0, 0], [0, 0], board(6, holes.concat(['1,0'])))).toBeNull();
  });
});

describe('all attack shapes', () => {
  it('every pick is server-valid, has exactly attackSize standing cells and covers the pointed block', () => {
    for (let k = 0; k < 150; k++) {
      const b = randomBoard(8, 10);
      for (const type of ATTACK_TYPES)
        for (let n = 0; n < 12; n++) {
          const c: Cell = [Math.floor(rnd() * 8), Math.floor(rnd() * 8)];
          if (!standing(b, c[0], c[1])) continue;
          const pick = pickPlacement(type, c, [c[0] + rnd() - 0.5, c[1] + rnd() - 0.5], b, Math.floor(rnd() * 5));
          const all = placementsContaining(type, c, b);
          if (!pick) {
            expect(all).toEqual([]);
            continue;
          }
          expect(pick.cells).toHaveLength(attackSize(type));
          expect(pick.cells.every(([x, y]) => standing(b, x, y))).toBe(true);
          expect(pick.cells.some(([x, y]) => x === c[0] && y === c[1])).toBe(true);
          expect(resolveAttack(type, pick.anchor, pick.rotation, b).ok).toBe(true);
          expect(pick.options).toBe(all.length);
        }
    }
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

  it('fallback: when a shape fits nowhere the playable type steps down; single always fits while a block stands', () => {
    const checker: string[] = [];
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) if ((x + y) % 2) checker.push(`${x},${y}`);
    const b = board(6, checker); // only isolated blocks remain
    for (const t of ['square', 'cross', 'triple', 'double', 'diagonal'] as AttackType[]) {
      expect(placeableType(t, b)).toBe(t === 'diagonal' ? 'diagonal' : 'single'); // diagonals still exist on a checkerboard
    }
    const line = board(3, ['0,1', '1,1', '2,1', '0,2', '1,2', '2,2']); // a single row of 3
    expect(placeableType('square', line)).toBe('triple');
    expect(placeableType('cross', line)).toBe('triple');
    expect(validPlacements('single', board(2, ['0,0', '1,0', '0,1']))).toHaveLength(1);
  });
});
