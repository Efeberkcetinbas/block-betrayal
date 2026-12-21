import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CATALOG, DEFAULT_LOADOUT, equip, randomLoadout, type Slot } from '@bb/shared';
import { avatarCacheStats, avatarGeometry, lookFromIds, releaseAvatar, retainAvatar } from './avatar';
import { BACKS, FACES, GLASSES, HAIR, HATS, MASKS, SHOES, TOPS, BOTTOMS, WINGS } from './parts';
import { COSTUMES } from './costumes';

const VISUAL: Slot[] = ['skin', 'hair', 'hairColor', 'face', 'top', 'bottom', 'shoes', 'hat', 'glasses', 'mask', 'back', 'wings', 'costume'];

describe('modular avatar geometry', () => {
  it('every built visual item has a renderer (no silent fallbacks)', () => {
    const have: Partial<Record<Slot, Record<string, unknown>>> = { hair: HAIR, face: FACES, top: TOPS, bottom: BOTTOMS, shoes: SHOES, hat: HATS, glasses: GLASSES, mask: MASKS, back: BACKS, wings: WINGS, costume: COSTUMES };
    for (const x of CATALOG.filter((i) => i.ready && have[i.slot])) expect(have[x.slot]![x.id.slice(x.slot.length + 1)], x.id).toBeDefined();
    expect(Object.keys(COSTUMES)).toHaveLength(25); // 24 + Emerald Druid
  });

  it('builds every single item on the default body without errors; vertex colours on every part', () => {
    for (const x of CATALOG.filter((i) => i.ready && VISUAL.includes(i.slot))) {
      const g = avatarGeometry(equip(DEFAULT_LOADOUT, x.slot, x.id), '#ff7a1a');
      for (const part of [g.torso, g.legL, g.legR, g.armL, g.armR]) {
        expect(part.attributes.position.count, x.id).toBeGreaterThan(0);
        expect(part.attributes.color.count, x.id).toBe(part.attributes.position.count);
      }
      expect(!!g.wingL, x.id).toBe(x.slot === 'wings');
    }
  });

  it('costumes are real models: their torso geometry differs from each other (not recolours of one mesh)', () => {
    const sizes = new Set<number>();
    for (const k of Object.keys(COSTUMES)) sizes.add(avatarGeometry(equip(DEFAULT_LOADOUT, 'costume', `costume.${k}`), '#ff0000').torso.attributes.position.count);
    expect(sizes.size).toBeGreaterThanOrEqual(18); // vertex counts of 24 costumes: almost all distinct shapes
  });

  it('cosmetics never change the body: legs keep the hip pivot and reach the floor (hitbox / feet unchanged)', () => {
    for (let s = 1; s < 60; s++) {
      const g = avatarGeometry(randomLoadout((m) => Math.floor(((s * 9301 + m * 49297) % 233280) / 233280 * m)), '#33aaff');
      g.legL.computeBoundingBox();
      // Feet at -0.36 below the hip (± small shoe soles / toes), never longer legs.
      expect(g.legL.boundingBox!.min.y).toBeGreaterThan(-0.45);
      expect(g.legL.boundingBox!.max.y).toBeLessThanOrEqual(0.03);
    }
  });

  it('geometry is shared per look and the cache disposes old looks (LRU)', () => {
    const a = avatarGeometry(DEFAULT_LOADOUT, '#123456');
    expect(avatarGeometry({ ...DEFAULT_LOADOUT }, '#123456')).toBe(a);
    let disposed = 0;
    a.torso.addEventListener('dispose', () => disposed++);
    const before = avatarCacheStats.disposed;
    for (let i = 0; i < 120; i++) avatarGeometry(DEFAULT_LOADOUT, `#${(i * 2731).toString(16).padStart(6, '0')}`);
    expect(avatarCacheStats.size()).toBeLessThanOrEqual(96);
    expect(avatarCacheStats.disposed - before).toBeGreaterThan(0);
    expect(disposed).toBe(1);
  });

  it('public look ids → loadout tolerates unknown ids (other build) and missing looks use the classic model', () => {
    expect(lookFromIds(['hat.cap', 'unknown.thing'])?.hat).toBe('hat.cap');
    const classic = avatarGeometry(null, '#ff0000');
    expect(classic.key).toBe('classic|#ff0000');
    expect(classic.torso).toBeInstanceOf(THREE.BufferGeometry);
  });
});

describe('P14.14 avatar geometry lifetime and fallback', () => {
  it('looks still worn are never freed; unused looks beyond the idle pool are disposed (menu ↔ match leak)', () => {
    const looks = Array.from({ length: 30 }, (_, i) => ({ ...DEFAULT_LOADOUT, skin: CATALOG.filter((x) => x.slot === 'skin')[i % 10].id, hairColor: CATALOG.filter((x) => x.slot === 'hairColor')[i % 12].id, hair: CATALOG.filter((x) => x.slot === 'hair')[(i * 7) % 12].id }));
    const worn = avatarGeometry(looks[0], '#123456');
    retainAvatar(worn.key);
    const disposed: string[] = [];
    const geos = looks.slice(1).map((l, i) => avatarGeometry(l, `#00${String(i).padStart(2, '0')}00`));
    for (const g of geos) {
      g.torso.addEventListener('dispose', () => disposed.push(g.key));
      retainAvatar(g.key);
    }
    for (const g of geos) releaseAvatar(g.key); // a match ends: 29 looks no longer worn
    expect(disposed.length).toBeGreaterThanOrEqual(29 - 6);
    expect(disposed).not.toContain(worn.key);
    expect(avatarGeometry(looks[0], '#123456')).toBe(worn); // still cached, same GPU geometry
    releaseAvatar(worn.key);
  });

  it('a look that fails to build falls back to the default character and is recorded, never throws', () => {
    const broken = 'costume.__broken_test';
    (COSTUMES as Record<string, unknown>)['__broken_test'] = { torso: () => { throw new Error('broken part'); } };
    const failed0 = avatarCacheStats.failed;
    const g = avatarGeometry({ ...DEFAULT_LOADOUT, costume: broken }, '#ff00ff');
    expect(g.torso).toBeInstanceOf(THREE.BufferGeometry);
    expect(avatarCacheStats.failed).toBe(failed0 + 1);
    delete (COSTUMES as Record<string, unknown>)['__broken_test'];
  });
});
