import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CATALOG, DEFAULT_LOADOUT, equip, victoryClipMs } from '@bb/shared';
import { PersonalEffectManager } from './effects/personal/PersonalEffectManager';
import { personalFx } from './effects/personal/runtime';
import { PROP_VICTORIES, VictoryRig } from './victoryRig';
import { motionFor, throneLift } from '../cosmetics/motion';
import type { CharacterRefs } from './Characters';

/** P14.5 victory props + staged victory animations (headless: only scene objects are built). */
const refs = (): CharacterRefs => ({ torso: null, legL: new THREE.Group(), legR: new THREE.Group(), armL: new THREE.Group(), armR: new THREE.Group() });
const VICTORIES = CATALOG.filter((x) => x.slot === 'victory').map((x) => x.id);

describe('P14.5 victory props', () => {
  it('every prop victory shows its own props during the clip, and nothing once the clip is over / for other victories', () => {
    expect(VICTORIES.length).toBe(12); // incl. the free default cheer
    for (const v of PROP_VICTORIES) {
      expect(VICTORIES, v).toContain(v);
      const rig = new VictoryRig();
      const body = new THREE.Group();
      const r = refs();
      r.armR!.position.set(0.3, 0.8, 0);
      body.add(r.armR!);
      rig.group.add(body);
      let shown = 0;
      for (let t = 0; t < victoryClipMs(v) / 1000; t += 0.05) {
        rig.update(v, t, r, body, { reduced: false, flash: 1 });
        let n = 0;
        rig.group.traverse((o) => void ((o as THREE.Mesh).isMesh && o.visible && n++));
        shown = Math.max(shown, n);
      }
      expect(shown, v).toBeGreaterThan(0);
      rig.update(null, 0, r, body, { reduced: false, flash: 1 });
      let left = 0;
      rig.group.traverse((o) => void ((o as THREE.Mesh).isMesh && o.visible && left++));
      expect(left, v).toBe(0);
      rig.dispose();
    }
    const rig = new VictoryRig();
    rig.update('victory.bow', 1, refs(), new THREE.Group(), { reduced: false, flash: 1 });
    expect(rig.group.children.length).toBe(0);
  });

  it('fireworks burst beside / behind the winner above head height — never in front of the face', () => {
    const m = new PersonalEffectManager('high', false);
    personalFx.manager = m;
    const spy = vi.spyOn(m.glow, 'spawn');
    const rig = new VictoryRig();
    const body = new THREE.Group();
    rig.group.add(body);
    for (let t = 0; t < victoryClipMs('victory.fireworks') / 1000; t += 1 / 60) rig.update('victory.fireworks', t, refs(), body, { reduced: false, flash: 1 });
    const bursts = spy.mock.calls.map((c) => c[0]).filter((p) => (p.size ?? 0) >= 0.8);
    expect(bursts.length).toBeGreaterThanOrEqual(5);
    for (const b of bursts) {
      expect(b.y).toBeGreaterThan(1.5);
      expect(Math.abs(b.x)).toBeGreaterThan(0.9);
      expect(b.z).toBeLessThan(-0.5);
    }
    personalFx.manager = null;
    m.dispose();
  });

  it('the crown ends on the head; the throne seat meets the seated hips while it hovers', () => {
    const rig = new VictoryRig();
    const body = new THREE.Group();
    rig.group.add(body);
    rig.update('victory.golden_crown', 3, refs(), body, { reduced: false, flash: 1 });
    const crown = body.children.find((o) => (o as THREE.Mesh).isMesh)!;
    expect(crown.position.y).toBeCloseTo(1.24, 2);
    const look = equip(DEFAULT_LOADOUT, 'victory', 'victory.floating_throne');
    for (const c of [1.5, 2.2, 3.0, 3.5]) {
      const y = motionFor(look).apply({ anim: 'victory', t: c, el: c, stride: 0, amp: 0 }).y ?? 0;
      // Seated hips (body y + 0.28) on the cushion (throne y + 0.48).
      expect(y + 0.28, `c=${c}`).toBeCloseTo(throneLift(c) + 0.48, 3);
    }
  });

  it('backflip: a full turn around the hips, feet never below the block, upright again on landing', () => {
    const look = equip(DEFAULT_LOADOUT, 'victory', 'victory.backflip');
    let minPitch = 0;
    for (let c = 0; c < 2.8; c += 0.01) {
      const o = motionFor(look).apply({ anim: 'victory', t: c, el: c, stride: 0, amp: 0 });
      expect(o.y ?? 0).toBeGreaterThan(-0.15);
      minPitch = Math.min(minPitch, o.pitch ?? 0);
      // Flips rotate about the hips: the renderer keeps the pivot fixed, so the hips are at jump height + 0.7.
      expect(o.pivot).toBe(0.7);
      expect(o.x ?? 0).toBe(0);
      expect(o.z ?? 0).toBe(0);
    }
    expect(minPitch).toBeLessThan(-6);
    const end = motionFor(look).apply({ anim: 'victory', t: 1.3, el: 1.3, stride: 0, amp: 0 });
    expect(Math.abs(end.pitch ?? 0)).toBeLessThan(0.01);
  });

  it('robot dance snaps between held key poses (no easing): limbs constant inside a beat, jump at the beat', () => {
    const look = equip(DEFAULT_LOADOUT, 'victory', 'victory.robot_dance');
    const at = (c: number) => {
      const r = refs();
      motionFor(look).apply({ anim: 'victory', t: c, el: c, stride: 0, amp: 0 }).limbs?.(r);
      return [r.armL!.rotation.z, r.armR!.rotation.z];
    };
    const a = at(0.55);
    const b = at(0.7);
    expect(a).toEqual(b);
    const changes = [0.24, 0.49, 0.74, 0.99].filter((c) => JSON.stringify(at(c)) !== JSON.stringify(at(c + 0.02))).length;
    expect(changes).toBeGreaterThanOrEqual(3);
  });
});
