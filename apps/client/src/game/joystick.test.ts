import { describe, expect, it } from 'vitest';
import { JOY_DEADZONE, JOY_RADIUS, joystickVector } from './joystick';

describe('mobile joystick math', () => {
  it('dead zone: tiny thumb jitter produces no movement', () => {
    const r = JOY_RADIUS * JOY_DEADZONE * 0.9;
    for (const a of [0, 1, 2, 3, 4, 5]) {
      const v = joystickVector(Math.cos(a) * r, Math.sin(a) * r);
      expect(v.x).toBe(0);
      expect(v.y).toBe(0);
    }
  });
  it('clamps to length 1 and ramps smoothly from the dead-zone edge', () => {
    expect(Math.hypot(joystickVector(500, 500).x, joystickVector(500, 500).y)).toBeCloseTo(1, 6);
    let prev = 0;
    for (let px = 0; px <= JOY_RADIUS; px += 2) {
      const m = Math.hypot(joystickVector(px, 0).x, 0);
      expect(m).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(m - prev).toBeLessThan(0.08); // no jump at the dead-zone edge
      prev = m;
    }
    expect(prev).toBeCloseTo(1, 6);
  });
  it('direction is preserved and sensitivity scales the travel needed', () => {
    const v = joystickVector(-30, 40);
    expect(Math.atan2(v.y, v.x)).toBeCloseTo(Math.atan2(40, -30), 6);
    const slow = Math.hypot(joystickVector(30, 0, 0.6).x, 0);
    const fast = Math.hypot(joystickVector(30, 0, 1.6).x, 0);
    expect(fast).toBeGreaterThan(slow);
    expect(Math.hypot(joystickVector(JOY_RADIUS / 1.6, 0, 1.6).x, 0)).toBeCloseTo(1, 6);
  });
});
