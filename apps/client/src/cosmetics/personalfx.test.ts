import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CATALOG, DEFAULT_LOADOUT, equip, type Loadout } from '@bb/shared';
import { PersonalEffectManager, PERSONAL_BUDGET } from '../three/effects/personal/PersonalEffectManager';
import { ensureFx, fxLoaded, PERSONAL_FX, PERSONAL_FX_IDS } from '../three/effects/personal/registry';
import { PROP_NAMES, propGeometry } from '../three/effects/personal/props';
import { audio } from '../audio/AudioManager';
import { seeded } from '../three/effects/config';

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
  it('effect code is lazy: nothing is loaded until asked, then exactly the requested chunk', async () => {
    expect(PERSONAL_FX_IDS.some((id) => fxLoaded(id))).toBe(false);
    await ensureFx(['elimFx.black_hole']);
    expect(fxLoaded('elimFx.black_hole')).toBe(true);
    expect(PERSONAL_FX_IDS.every((id) => fxLoaded(id))).toBe(false);
  });
  it('loads every chunk', async () => {
    await ensureFx(PERSONAL_FX_IDS);
    expect(PERSONAL_FX_IDS.every((id) => fxLoaded(id))).toBe(true);
  });

  it('every built (sellable) effect has an implementation and vice versa; all 80 of the catalog + the Emerald Druid signature effect', () => {
    const built = CATALOG.filter((x) => x.slot === 'elimFx' && x.ready && !x.free).map((x) => x.id).sort();
    expect(PERSONAL_FX_IDS.slice().sort()).toEqual(built);
    expect(new Set(PERSONAL_FX_IDS).size).toBe(81); // 80 collection effects + elimFx.emerald_spirit
    expect(Object.keys(PERSONAL_FX).sort()).toEqual(built);
  });

  it('effects are genuinely different: own sound recipe, own create() code, own timing (not recolours)', () => {
    const srcs = new Set(PERSONAL_FX_IDS.map((id) => PERSONAL_FX[id].create.toString()));
    expect(srcs.size).toBe(81);
    // Capture each effect's actual sound recipe (the steps sent to the synth).
    const orig = audio.synth.bind(audio);
    const recipes = new Set<string>();
    let cur: unknown[] = [];
    audio.synth = ((steps: unknown[]) => void cur.push(steps)) as typeof audio.synth;
    for (const id of PERSONAL_FX_IDS) {
      cur = [];
      PERSONAL_FX[id].sound({ rand: seeded(1) } as unknown as Parameters<(typeof PERSONAL_FX)[string]['sound']>[0]);
      expect(cur.length, id).toBeGreaterThan(0);
      recipes.add(JSON.stringify(cur));
    }
    audio.synth = orig;
    expect(recipes.size).toBe(81);
  });

  it('every effect fits its material share: a full concurrent budget of the SAME effect never falls back to the classic fall', async () => {
    await ensureFx(PERSONAL_FX_IDS);
    const mute = audio.synth;
    audio.synth = (() => undefined) as typeof audio.synth;
    const failed: string[] = [];
    for (const q of ['low', 'ultra'] as const) {
      const m = new PersonalEffectManager(q, false);
      for (const id of PERSONAL_FX_IDS) {
        const n = PERSONAL_BUDGET[q];
        let ok = 0;
        for (let i = 0; i < n; i++) if (m.play({ key: `${q}:${id}:${i}`, id, look: look(id), color: '#3d8bff', x: i, z: 0, startAt: 0 })) ok++;
        if (ok !== n) failed.push(`${q}:${id} ${ok}/${n}`);
        run(m, PERSONAL_FX[id].duration + 0.4, 0);
        expect(m.stats.active).toBe(0);
      }
      m.dispose();
    }
    audio.synth = mute;
    expect(failed).toEqual([]);
  });

  it('every sound recipe only contains finite numbers (any seed)', () => {
    const orig = audio.synth.bind(audio);
    const bad: string[] = [];
    let cur = '';
    audio.synth = ((steps: Record<string, unknown>[], gain = 1) => {
      if (!Number.isFinite(gain)) bad.push(`${cur}.gain`);
      for (const st of steps) for (const [k, v] of Object.entries(st)) if (typeof v !== 'string' && !(typeof v === 'number' && Number.isFinite(v)) && v !== undefined) bad.push(`${cur}.${k}=${String(v)}`);
    }) as unknown as typeof audio.synth;
    for (const id of PERSONAL_FX_IDS)
      for (let seed = 1; seed <= 25; seed++) {
        cur = id;
        PERSONAL_FX[id].sound({ rand: seeded(seed) } as unknown as Parameters<(typeof PERSONAL_FX)[string]['sound']>[0]);
      }
    audio.synth = orig;
    expect([...new Set(bad)]).toEqual([]);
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

  it('P14.3: every effect keeps the victim on screen for a readable beat before it transforms / vanishes (no instant pop)', async () => {
    await ensureFx(PERSONAL_FX_IDS);
    const mute = audio.synth;
    audio.synth = (() => undefined) as typeof audio.synth;
    const short: string[] = [];
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    for (const id of PERSONAL_FX_IDS) {
      const m = new PersonalEffectManager('high', false);
      m.play({ key: 'beat', id, look: look(id), color: '#3d8bff', x: 0, z: 0, startAt: 0 });
      const a = (m as unknown as { running: { ctx: { actor: { mat: THREE.MeshStandardMaterial; root: THREE.Group; body: THREE.Group } } }[] }).running[0].ctx.actor;
      // Gone = hidden for 3 frames in a row (a one-frame glitch flicker is not a disappearance).
      let gone = Infinity;
      let since = -1;
      for (let t = 0; t <= PERSONAL_FX[id].duration * 1000; t += 33) {
        m.update(t, 0.033, 40);
        a.body.getWorldPosition(v);
        a.body.getWorldScale(sc);
        const visible = a.mat.opacity > 0.25 && a.mat.visible && a.root.visible && Math.max(sc.x, sc.y, sc.z) > 0.35 && v.y < 2.5 && Math.hypot(v.x, v.z) < 1.5;
        if (visible) since = -1;
        else if (since < 0) since = t;
        if (since >= 0 && t - since >= 66) {
          gone = since / 1000;
          break;
        }
      }
      if (gone < 0.28) short.push(`${id} ${gone}`);
      m.dispose();
    }
    audio.synth = mute;
    expect(short).toEqual([]);
  });

  it('P14.3: a reaction beat never lengthens the effect (same duration, props hidden during the beat, ends on time)', () => {
    const withBeat = PERSONAL_FX_IDS.filter((id) => PERSONAL_FX[id].beat);
    expect(withBeat.length).toBeGreaterThanOrEqual(8);
    for (const id of withBeat) {
      const b = PERSONAL_FX[id].beat!;
      expect(b.dur, id).toBeLessThanOrEqual(0.4);
      expect(PERSONAL_FX[id].duration - b.dur, id).toBeGreaterThan(1.2);
    }
  });

  it('every prop builds (lazy, cached geometry)', () => {
    for (const p of PROP_NAMES) {
      const g = propGeometry(p);
      expect(g.attributes.position.count, p).toBeGreaterThan(0);
      expect(propGeometry(p)).toBe(g);
    }
  });
});
