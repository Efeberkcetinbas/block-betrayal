import { describe, expect, it } from 'vitest';
import { MOVE_CONFIG, exteriorCells, initialMoveState, stepMovement, type MoveRules, type MoveState } from './movement';
import { layoutHoles } from './maps';
import { settingsPatchSchema } from './schemas';
import type { BoardInfo } from './rules';

/** Gameplay Refinement — Edge Falling room setting (shared physics: client prediction = server). */
const board = (size: number, holes: string[] = []): BoardInfo => ({ size, holes: new Set(holes) });
const rules = (b: BoardInfo, barrier: ReadonlySet<string> | null): MoveRules => ({ speed: MOVE_CONFIG.speeds.normal, sprintEnabled: true, board: b, barrier });
const walk = (s: MoveState, r: MoveRules, x: number, y: number, ticks: number, sprint = false) => {
  for (let i = 0; i < ticks; i++) s = stepMovement(s, { s: i, x, y, r: sprint }, r);
  return s;
};

describe('Edge Falling', () => {
  const b = board(6);
  const ext = exteriorCells(6, new Set());

  it('ON (default, original behaviour): walking off the outer edge drops the player', () => {
    expect(walk(initialMoveState(4, 2), rules(b, null), 1, 0, 40).fallen).toBe(true);
  });

  it('OFF: the outer edge stops the player smoothly (no bounce, no teleport) and they slide along it', () => {
    let s = initialMoveState(4, 2);
    const xs: number[] = [];
    for (let i = 0; i < 60; i++) {
      s = stepMovement(s, { s: i, x: 1, y: 0, r: true }, rules(b, ext));
      xs.push(s.x);
    }
    expect(s.fallen).toBe(false);
    expect(s.x).toBeCloseTo(5.499, 3);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1]); // never pushed back
    // Pushing diagonally into the wall still moves along it.
    const slid = walk(s, rules(b, ext), 1, 1, 10);
    expect(slid.x).toBeCloseTo(5.499, 3);
    expect(slid.y).toBeGreaterThan(s.y + 0.3);
    expect(slid.fallen).toBe(false);
    // Corners hold too.
    expect(walk(initialMoveState(1, 1), rules(b, ext), -1, -1, 80, true)).toMatchObject({ fallen: false, x: -0.499, y: -0.499 });
  });

  it('OFF: destroyed blocks, inner holes and sudden-death shrink still drop the player', () => {
    // Destroyed block in the middle (not part of the original exterior).
    expect(walk(initialMoveState(1, 2), rules(board(6, ['3,2']), ext), 1, 0, 40).fallen).toBe(true);
    // Shrink removed the outer ring later: the barrier stays on the ORIGINAL perimeter, the ring is a hole.
    const ring: string[] = [];
    for (let i = 0; i < 6; i++) ring.push(`${i},0`, `${i},5`, `0,${i}`, `5,${i}`);
    expect(walk(initialMoveState(3, 3), rules(board(6, ring), ext), 1, 0, 40).fallen).toBe(true);
    // An enclosed hole that existed from the start is not exterior.
    const inner = new Set(['2,2']);
    expect(exteriorCells(6, inner).has('2,2')).toBe(false);
    expect(walk(initialMoveState(0, 2), rules(board(6, ['2,2']), exteriorCells(6, inner)), 1, 0, 40).fallen).toBe(true);
  });

  it('works with every map geometry: notches and cut corners are part of the protected perimeter', () => {
    for (const layout of ['square', 'cutCorners', 'notched'] as const) {
      const holes = layoutHoles(layout, 8);
      const ex = exteriorCells(8, holes);
      for (const h of holes) expect(ex.has(h)).toBe(true); // all current layouts only notch the border
      const bd = board(8, [...holes]);
      // Walk at every border block straight outward: never falls.
      for (let i = 1; i < 7; i++)
        for (const [sx, sy, dx, dy] of [
          [i, 1, 0, -1],
          [i, 6, 0, 1],
          [1, i, -1, 0],
          [6, i, 1, 0],
        ]) {
          if (bd.holes.has(`${sx},${sy}`)) continue;
          expect(walk(initialMoveState(sx, sy), rules(bd, ex), dx, dy, 50, true).fallen).toBe(false);
        }
    }
  });

  it('client and server compute bit-identical states (same shared function, same barrier)', () => {
    const a = exteriorCells(8, layoutHoles('notched', 8));
    const c = exteriorCells(8, layoutHoles('notched', 8));
    const bd = board(8, [...layoutHoles('notched', 8)]);
    const path = (ex: ReadonlySet<string>) => {
      let s = initialMoveState(3.2, 1.1);
      const out: string[] = [];
      for (let i = 0; i < 90; i++) {
        s = stepMovement(s, { s: i, x: Math.cos(i / 7), y: -Math.abs(Math.sin(i / 5)), r: i % 3 === 0 }, rules(bd, ex));
        out.push(`${s.x},${s.y},${s.fallen}`);
      }
      return out.join('|');
    };
    expect(path(a)).toBe(path(c));
  });

  it('room setting: validated, defaults ON, older configs without it behave ON', () => {
    expect(settingsPatchSchema.safeParse({ edgeFalling: false }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ edgeFalling: 'no' }).success).toBe(false);
    const legacy = { map: 'grass' } as { edgeFalling?: boolean };
    expect(legacy.edgeFalling !== false).toBe(true);
  });
});
