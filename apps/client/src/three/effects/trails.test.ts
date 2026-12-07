import { describe, expect, it } from 'vitest';
import { MAP_IDS, MOVE_CONFIG } from '@bb/shared';
import { TRAIL_BUDGET, TRAIL_IDLE_SPEED, TRAIL_THEMES, TrailEmitter, trailRate } from './trails';

const walk = MOVE_CONFIG.speeds.normal;
const sprint = walk * MOVE_CONFIG.sprintMultiplier;
const everywhere = () => true;

describe('world trails', () => {
  it('every existing world has its own theme', () => {
    for (const m of MAP_IDS) expect(TRAIL_THEMES[m]).toBeTruthy();
    expect(new Set(MAP_IDS.map((m) => JSON.stringify(TRAIL_THEMES[m]))).size).toBe(MAP_IDS.length);
  });

  it('no trail when idle; density grows with real speed (walk < fast walk < sprint)', () => {
    for (const m of MAP_IDS) {
      const t = TRAIL_THEMES[m];
      expect(trailRate(t, 0)).toBe(0);
      expect(trailRate(t, TRAIL_IDLE_SPEED * 0.9)).toBe(0);
      let prev = 0;
      for (let v = TRAIL_IDLE_SPEED; v <= sprint + 0.01; v += 0.1) {
        const r = trailRate(t, v);
        expect(r).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = r;
      }
      expect(trailRate(t, sprint)).toBeGreaterThan(trailRate(t, walk) * 1.4);
      expect(trailRate(t, MOVE_CONFIG.speeds.fast)).toBeGreaterThan(trailRate(t, walk));
    }
  });

  it('never spawns over the void, and behind the movement direction', () => {
    const e = new TrailEmitter('high');
    for (let i = 0; i < 60; i++) e.emit('me', 'grass', { x: 0, z: 0, dirX: 1, dirZ: 0, speed: sprint, standing: () => false }, 1 / 60);
    expect(e.emitted).toBe(0);
    expect(e.skippedVoid).toBeGreaterThan(0);
    expect(e.active).toBe(0);
    // Only the cells behind (x < 0) are standing: everything that spawns is behind the feet.
    const b = new TrailEmitter('high');
    const behind = (wx: number) => wx < 0;
    for (let i = 0; i < 60; i++) {
      b.tick(1 / 60);
      b.emit('me', 'lava', { x: 0, z: 0, dirX: 1, dirZ: 0, speed: sprint, standing: behind }, 1 / 60);
    }
    expect(b.emitted).toBeGreaterThan(5);
    expect(b.skippedVoid).toBe(0);
  });

  it('fixed budget per quality: Low emits far less than Ultra; the pool never exceeds its cap; clear() empties it', () => {
    const run = (q: 'low' | 'ultra') => {
      const e = new TrailEmitter(q);
      for (let f = 0; f < 120; f++) {
        e.tick(1 / 60);
        for (let p = 0; p < 10; p++) e.emit(`p${p}`, 'desert', { x: p, z: 0, dirX: 0, dirZ: 1, speed: sprint, standing: everywhere }, 1 / 60);
      }
      expect(e.active).toBeLessThanOrEqual(TRAIL_BUDGET[q].cap);
      // 2 s of 10 sprinting characters: at most the budget (+ the initial half-second bucket).
      expect(e.emitted).toBeLessThanOrEqual(TRAIL_BUDGET[q].perSecond * 2.5 + 1);
      return e;
    };
    const low = run('low');
    const ultra = run('ultra');
    expect(low.emitted).toBeLessThan(ultra.emitted);
    expect(low.skippedBudget).toBeGreaterThan(0);
    ultra.clear();
    expect(ultra.active).toBe(0);
  });
});
