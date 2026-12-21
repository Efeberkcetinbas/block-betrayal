import { describe, expect, it } from 'vitest';
import { brawlVisualScale, ringAngles, ringPosition, type Cell } from '@bb/shared';
import { brawlRingVisual } from './Characters';

/** P14.6: crowded ring brawls are spread on a visual ring (presentation only). */
describe('P14.6 brawl ring presentation', () => {
  const cell: Cell = [4, 4];
  it('2–4 fighters: exactly the server positions', () => {
    for (const n of [2, 3, 4])
      for (const a of ringAngles(n)) {
        const [x, y] = ringPosition(cell, a, 0.4);
        expect(brawlRingVisual(cell, a, 0.4, n, x, y)).toEqual([x, y]);
      }
  });
  it('5–10 fighters: at the edge (progress 1) the visual position IS the server position; never inside the start ring', () => {
    for (let n = 5; n <= 10; n++)
      for (const a of ringAngles(n)) {
        const [sx, sy] = ringPosition(cell, a, 1);
        const [vx, vy] = brawlRingVisual(cell, a, 1, n, sx, sy);
        expect(vx).toBeCloseTo(sx, 9);
        expect(vy).toBeCloseTo(sy, 9);
        for (const p of [0, 0.3, 0.7]) {
          const [x, y] = ringPosition(cell, a, p);
          const [qx, qy] = brawlRingVisual(cell, a, p, n, x, y);
          // Monotonic toward the edge and never closer to the middle than the server ring.
          expect(Math.hypot(qx - 4, qy - 4)).toBeGreaterThanOrEqual(Math.hypot(x - 4, y - 4) - 1e-9);
        }
      }
  });
  it('neighbours at the start are further apart than a scaled character is wide (no pile in the middle)', () => {
    for (let n = 5; n <= 10; n++) {
      const as = ringAngles(n);
      const p0 = brawlRingVisual(cell, as[0], 0, n, 0, 0);
      const p1 = brawlRingVisual(cell, as[1], 0, n, 0, 0);
      const gap = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      expect(gap, `n=${n}`).toBeGreaterThan(0.46 * brawlVisualScale(n) * 1.1);
    }
  });
});
