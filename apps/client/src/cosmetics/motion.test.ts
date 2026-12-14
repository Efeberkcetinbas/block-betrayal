import { describe, expect, it } from 'vitest';
import { CATALOG, DEFAULT_LOADOUT, equip } from '@bb/shared';
import { MOTION_TABLES, motionFor } from './motion';
import { PERSONAL_TRAILS } from '../three/effects/trails';

const fakeRefs = () => {
  const r = { rotation: { set: () => undefined }, scale: { set: () => undefined } };
  return { torso: null, legL: r, legR: r, armL: r, armR: r } as never;
};

describe('motion styles, trails, victories, emotes', () => {
  it('every built walk / run / push / victory / emote item has its own style (defaults use the base animation)', () => {
    const tables: Record<string, Record<string, unknown>> = { walk: MOTION_TABLES.walk, run: MOTION_TABLES.run, push: MOTION_TABLES.push, victory: MOTION_TABLES.victory, emote: MOTION_TABLES.emote };
    const defaults = new Set(['walk.default', 'run.default', 'push.default', 'victory.cheer']);
    for (const x of CATALOG.filter((i) => i.ready && i.slot in tables && !defaults.has(i.id))) expect(tables[x.slot][x.id.slice(x.slot.length + 1)], x.id).toBeDefined();
    expect(Object.keys(MOTION_TABLES.walk)).toHaveLength(11);
    expect(Object.keys(MOTION_TABLES.push)).toHaveLength(7);
  });

  it('every built personal trail has a theme', () => {
    for (const x of CATALOG.filter((i) => i.ready && i.slot === 'trail' && i.id !== 'trail.world')) expect(PERSONAL_TRAILS[x.id.slice(6)], x.id).toBeDefined();
  });

  it('styles are visual offsets only: finite, small body offsets, never a position / speed (no root motion)', () => {
    for (const [slot, table] of Object.entries(MOTION_TABLES))
      for (const key of Object.keys(table)) {
        const look = equip(DEFAULT_LOADOUT, slot as 'walk', `${slot}.${key}`);
        const anim = slot === 'run' ? 'run' : slot;
        for (let t = 0; t < 3; t += 0.37) {
          const o = motionFor(look).apply({ anim, t, stride: t * 9, amp: 0.8, el: t, k: 0.5 });
          for (const v of [o.x, o.y, o.z, o.pitch, o.yaw, o.roll]) if (v !== undefined) expect(Number.isFinite(v)).toBe(true);
          expect(Math.abs(o.x ?? 0) + Math.abs(o.z ?? 0)).toBe(0); // no horizontal displacement
          expect(Math.abs(o.y ?? 0)).toBeLessThan(0.8);
          o.limbs?.(fakeRefs());
        }
      }
  });
});
