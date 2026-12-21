import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CATALOG, DEFAULT_LOADOUT, equip } from '@bb/shared';
import { avatarGeometry } from './avatar';
import { COSTUMES, type AmbientKind } from './costumes';
import { merge } from './voxel';
import type { CharacterRefs } from '../three/Characters';

/**
 * P14.1 character quality pass: every costume is its own model (silhouette, accessories, glow, idle), and none of it
 * is game data. These tests pin the "visual only" contract and catch broken / degenerate costume definitions.
 */
const KEYS = Object.keys(COSTUMES);
const AMBIENT: AmbientKind[] = ['ember', 'frost', 'wisp', 'mote', 'spark', 'glint', 'shadow', 'dust', 'stink'];
const VISUAL_FIELDS = new Set(['skin', 'torso', 'head', 'sleeve', 'topColor', 'trimColor', 'handColor', 'bottom', 'bottomColor', 'shoes', 'shoesColor', 'arm', 'leg', 'handAura', 'glow', 'ambient', 'idle']);
const HEX = /^#[0-9a-f]{6}$/i;

const refs = (): CharacterRefs => ({ torso: null, legL: new THREE.Group(), legR: new THREE.Group(), armL: new THREE.Group(), armR: new THREE.Group() });

describe('P14.1 costumes', () => {
  it('all 25 catalog costumes have a model; ids are unchanged (no new or renamed costumes)', () => {
    const catalog = CATALOG.filter((x) => x.slot === 'costume').map((x) => x.id.slice('costume.'.length)).sort();
    expect(catalog.length).toBe(25);
    expect([...KEYS].sort()).toEqual(catalog);
  });

  it('costume definitions only carry visual fields (no speed, hitbox, push or other game data)', () => {
    for (const k of KEYS) for (const f of Object.keys(COSTUMES[k])) expect(VISUAL_FIELDS.has(f), `${k}.${f}`).toBe(true);
    for (const x of CATALOG.filter((i) => i.slot === 'costume')) {
      for (const v of Object.keys(x.data ?? {})) expect(/speed|hitbox|push|stamina|radius|reach|power/i.test(v), `${x.id}.${v}`).toBe(false);
    }
  });

  it('every costume builds with vertex colours, and each is its own shape (distinct torso / head geometry)', () => {
    const counts = new Map<number, string[]>();
    for (const k of KEYS) {
      const g = avatarGeometry(equip(DEFAULT_LOADOUT, 'costume', `costume.${k}`), '#ff3355');
      for (const p of [g.torso, g.armL, g.armR, g.legL, g.legR]) {
        expect(p.attributes.position.count, k).toBeGreaterThan(0);
        expect(p.attributes.color.count, k).toBe(p.attributes.position.count);
      }
      // Shape fingerprint from positions only (colours ignored): a recolour of another costume would collide.
      const pos = g.torso.attributes.position.array as ArrayLike<number>;
      let h = pos.length;
      for (let i = 0; i < pos.length; i++) h = (Math.imul(h, 31) + Math.round(pos[i] * 1000)) | 0;
      counts.set(h, [...(counts.get(h) ?? []), k]);
    }
    expect([...counts.values()].filter((ks) => ks.length > 1)).toEqual([]);
  });

  it('look-alike pairs from the audit now differ clearly (silhouette / detail count)', () => {
    const verts = (k: string) => avatarGeometry(equip(DEFAULT_LOADOUT, 'costume', `costume.${k}`), '#ff3355').torso.attributes.position.count;
    for (const [a, b] of [['businessman', 'secret_agent'], ['astronaut', 'space_explorer']]) expect(Math.abs(verts(a) - verts(b)), `${a}/${b}`).toBeGreaterThan(100);
  });

  it('glow parts are small, attached to the body (no floating light sources) and carry colours', () => {
    let withGlow = 0;
    for (const k of KEYS) {
      const parts = COSTUMES[k].glow?.();
      if (!parts) continue;
      expect(parts.length, k).toBeGreaterThan(0);
      withGlow++;
      const g = merge(parts);
      g.computeBoundingBox();
      const b = g.boundingBox!;
      expect(b.min.y, k).toBeGreaterThan(0.1);
      expect(b.max.y, k).toBeLessThan(1.8);
      expect(Math.max(-b.min.x, b.max.x), k).toBeLessThan(0.5);
      expect(Math.max(-b.min.z, b.max.z), k).toBeLessThan(0.5);
      expect(g.attributes.color.count, k).toBe(g.attributes.position.count);
      g.dispose();
    }
    expect(withGlow).toBeGreaterThanOrEqual(10);
  });

  it('ambient particle definitions are valid (known kind, hex colours, sane life)', () => {
    let n = 0;
    for (const k of KEYS) {
      const a = COSTUMES[k].ambient;
      if (!a) continue;
      n++;
      expect(AMBIENT, k).toContain(a.kind);
      expect(a.colors.length, k).toBeGreaterThan(0);
      for (const c of a.colors) expect(c, k).toMatch(HEX);
      if (a.life !== undefined) expect(a.life > 0.5 && a.life < 6, k).toBe(true);
    }
    expect(n).toBeGreaterThanOrEqual(12);
  });

  it('costume idles are pose-only: bounded, finite, never root motion (no x/z drift), limbs never throw', () => {
    let n = 0;
    for (const k of KEYS) {
      const idle = COSTUMES[k].idle;
      if (!idle) continue;
      n++;
      for (let t = 0; t < 12; t += 0.173) {
        const o = idle(t);
        expect(o.x ?? 0, k).toBe(0);
        expect(o.z ?? 0, k).toBe(0);
        for (const v of [o.y ?? 0, o.pitch ?? 0, o.yaw ?? 0, o.roll ?? 0]) expect(Number.isFinite(v), k).toBe(true);
        expect(Math.abs(o.y ?? 0), k).toBeLessThanOrEqual(0.15);
        for (const v of [o.pitch ?? 0, o.yaw ?? 0, o.roll ?? 0]) expect(Math.abs(v), k).toBeLessThanOrEqual(0.25);
        const r = refs();
        expect(() => o.limbs?.(r), k).not.toThrow();
        for (const g of [r.armL!, r.armR!, r.legL!, r.legR!]) for (const v of [g.rotation.x, g.rotation.y, g.rotation.z]) expect(Number.isFinite(v), k).toBe(true);
        expect(r.armL!.position.lengthSq() + r.armR!.position.lengthSq(), k).toBe(0);
      }
    }
    expect(n).toBeGreaterThanOrEqual(20);
  });
});
