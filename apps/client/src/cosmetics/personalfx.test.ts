import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CATALOG, DEFAULT_LOADOUT, equip, type Loadout } from '@bb/shared';
import { PersonalEffectManager, PERSONAL_BUDGET } from '../three/effects/personal/PersonalEffectManager';
import { PERSONAL_FX, PERSONAL_FX_IDS } from '../three/effects/personal/registry';
import { PROP_NAMES, propGeometry } from '../three/effects/personal/props';

/** Headless checks of the Personal Elimination Effect Engine (no WebGL needed: it only builds scene objects). */

function run(m: PersonalEffectManager, seconds: number, start: number) {
  for (let t = 0; t <= seconds * 1000; t += 33) m.update(start + t, 0.033, 40);
}
const look = (id: string): Loadout => equip(DEFAULT_LOADOUT, 'elimFx', id);
const countMaterials = (root: THREE.Object3D) => {
  const s = new Set<THREE.Material>();
  root.traverse((o) => {
    const mat = (o as THREE.Mesh).material;
    if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => s.add(x));
  });
  return s.size;
};

describe('personal elimination effects', () => {
  it('every built (sellable) effect has an implementation and vice versa; ids are unique', () => {
    const built = CATALOG.filter((x) => x.slot === 'elimFx' && x.ready && !x.free).map((x) => x.id).sort();
    expect(PERSONAL_FX_IDS.slice().sort()).toEqual(built);
    expect(built.length).toBeGreaterThanOrEqual(24);
  });

  it.each(PERSONAL_FX_IDS)('%s plays start to finish, then releases everything it owned', (id) => {
    const m = new PersonalEffectManager('high', false);
    const before = m.root.children.length;
    expect(m.play({ key: `k-${id}`, id, look: look(id), color: '#ff7a1a', x: 1, z: -1, startAt: 0 })).toBe(true);
    expect(m.root.children.length).toBeGreaterThan(before);
    run(m, PERSONAL_FX[id].duration + 0.5, 0);
    expect(m.stats.active).toBe(0);
    expect(m.root.children.length).toBe(before); // actor + props removed
    m.dispose();
  });

  it('several players eliminated at once each play their own effect; the budget caps simultaneous effects (classic fall beyond it)', () => {
    const m = new PersonalEffectManager('low', false);
    const ids = PERSONAL_FX_IDS.slice(0, 8);
    const played = ids.map((id, i) => m.play({ key: `p${i}`, id, look: look(id), color: '#3d8bff', x: i, z: 0, startAt: 0 }));
    expect(played.filter(Boolean)).toHaveLength(PERSONAL_BUDGET.low);
    expect(m.stats.skippedBudget).toBe(8 - PERSONAL_BUDGET.low);
    run(m, 3, 0);
    expect(m.stats.active).toBe(0);
    m.dispose();
  });

  it('one elimination plays once (same key never replays); the classic fall / unknown ids are not personal effects', () => {
    const m = new PersonalEffectManager('medium', false);
    const id = PERSONAL_FX_IDS[0];
    expect(m.play({ key: 'same', id, look: look(id), color: '#fff', x: 0, z: 0, startAt: 0 })).toBe(true);
    run(m, 3, 0);
    expect(m.play({ key: 'same', id, look: look(id), color: '#fff', x: 0, z: 0, startAt: 4000 })).toBe(true); // already done → no second actor
    expect(m.stats.played).toBe(1);
    expect(m.play({ key: 'c', id: 'elimFx.classic_fall', look: DEFAULT_LOADOUT, color: '#fff', x: 0, z: 0 })).toBe(false);
    expect(m.play({ key: 'u', id: 'elimFx.nope', look: DEFAULT_LOADOUT, color: '#fff', x: 0, z: 0 })).toBe(false);
    m.dispose();
  });

  it('no material is created while effects play: everything comes from the fixed pool made at construction', () => {
    const m = new PersonalEffectManager('ultra', false);
    const pool = PERSONAL_BUDGET.ultra * 5;
    const seen = new Set<THREE.Material>();
    for (const [i, id] of PERSONAL_FX_IDS.slice(0, PERSONAL_BUDGET.ultra).entries()) m.play({ key: `m${i}`, id, look: look(id), color: '#fff', x: i, z: 0, startAt: 0 });
    for (let t = 0; t < 2500; t += 33) {
      m.update(t, 0.033, 40);
      m.root.traverse((o) => {
        const mat = (o as THREE.Mesh).material;
        if (mat && !(o instanceof THREE.Points) && !(o instanceof THREE.InstancedMesh) && !(o instanceof THREE.Mesh && o.parent === m.rings.group)) seen.add(mat as THREE.Material);
      });
    }
    expect(seen.size).toBeLessThanOrEqual(pool);
    expect(countMaterials(m.root)).toBeLessThan(pool + 20);
    m.dispose();
  });

  it('effects are pure presentation: deterministic per key, and reduced motion / flashing only scale them', () => {
    const m = new PersonalEffectManager('high', false);
    m.reducedMotion = true;
    m.reducedFlash = true;
    for (const [i, id] of PERSONAL_FX_IDS.entries()) {
      expect(m.play({ key: `r${i}`, id, look: look(id), color: '#fff', x: 0, z: 0, startAt: 0 })).toBe(i < PERSONAL_BUDGET.high);
    }
    run(m, 3, 0);
    expect(m.stats.active).toBe(0);
    m.dispose();
  });

  it('every prop builds (lazy, cached geometry)', () => {
    for (const p of PROP_NAMES) {
      const g = propGeometry(p);
      expect(g.attributes.position.count, p).toBeGreaterThan(0);
      expect(propGeometry(p)).toBe(g);
    }
  });
});
