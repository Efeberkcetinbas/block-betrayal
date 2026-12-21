import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GameBalanceConfig } from '@bb/shared';
import { footSlipRatio, gaitAmp, LEG_LEN, MAX_STRIDE_RATE, PoseBlend, strideRate } from './gait';
import { LEG_GAIT } from '../cosmetics/motion';
import { animateLimbs, type CharacterRefs, type Pose } from './Characters';

const M = GameBalanceConfig.movement;
const speeds = Object.values(M.speeds);

describe('P14.2 gait: feet keep pace with the ground', () => {
  it('walking / running / sprinting at every world speed preset: planted foot speed = body speed (±2 %)', () => {
    for (const v of speeds) {
      for (const sprint of [false, true]) {
        const speed = sprint ? v * M.sprintMultiplier : v;
        const amp = gaitAmp(speed, sprint);
        const r = footSlipRatio(speed, amp, strideRate(speed, amp));
        expect(r, `${speed}${sprint ? ' sprint' : ''}`).toBeGreaterThan(0.98);
        expect(r).toBeLessThan(1.02);
      }
    }
    // Partial joystick (slow walk) too.
    for (const v of [0.6, 1.0, 1.6, 2.0]) expect(footSlipRatio(v, gaitAmp(v, false), strideRate(v, gaitAmp(v, false)))).toBeCloseTo(1, 2);
  });

  it('the pre-P14 cadence (4 + 3.4·v) slid 13–30 % — documented baseline the new gait fixes', () => {
    const old = (v: number, sprint: boolean) => footSlipRatio(v, v < 0.15 ? 0 : sprint ? 1.05 : v > 2.2 ? 0.8 : 0.55, 4 + v * 3.4);
    expect(old(2.7, false)).toBeLessThan(0.85);
    expect(old(4.05, true)).toBeLessThan(0.9);
  });

  it('leg swing grows smoothly with speed (no cadence jump between walk and run) and sprint strides are longer', () => {
    let prev = gaitAmp(0.2, false);
    for (let v = 0.25; v <= 5; v += 0.05) {
      const a = gaitAmp(v, false);
      expect(a).toBeGreaterThanOrEqual(prev);
      expect(a - prev).toBeLessThan(0.02);
      prev = a;
    }
    for (const v of speeds) expect(gaitAmp(v * M.sprintMultiplier, true)).toBeGreaterThan(gaitAmp(v, false) + 0.2);
    // Run style (amp > 0.9) only at a sprint, walk styles at every normal speed.
    for (const v of speeds) {
      expect(gaitAmp(v, false)).toBeLessThanOrEqual(0.9);
      expect(gaitAmp(v * M.sprintMultiplier, true)).toBeGreaterThan(0.9);
    }
  });

  it('walk styles with their own leg swing still keep pace (except the deliberate shuffles)', () => {
    for (const [id, g] of Object.entries(LEG_GAIT)) {
      const v = 2.7;
      const amp = gaitAmp(v, false);
      const rate = strideRate(v, amp, g.gain, g.phase);
      if (rate >= MAX_STRIDE_RATE) continue; // penguin waddle: tiny shuffling steps by design
      expect(footSlipRatio(v, amp, rate, g.gain, g.phase), id).toBeCloseTo(1, 2);
    }
    expect(LEG_LEN).toBeCloseTo(0.36, 5);
  });
});

const refs = (): CharacterRefs => ({ torso: null, legL: new THREE.Group(), legR: new THREE.Group(), armL: new THREE.Group(), armR: new THREE.Group() });
const parts = (r: CharacterRefs, body: THREE.Group) => [r.armL, r.armR, r.legL, r.legR, body];
const maxDelta = (a: number[], b: number[]) => Math.max(...a.map((x, i) => Math.abs(Math.atan2(Math.sin(x - b[i]), Math.cos(x - b[i])))));
const snap = (r: CharacterRefs) => [r.armL!, r.armR!, r.legL!, r.legR!].flatMap((g) => [g.rotation.x, g.rotation.y, g.rotation.z]);

describe('P14.2 pose blending: no snapping between animations', () => {
  const POSES: [Pose, number][] = [['move', 0], ['push', 0.8], ['teeter', 1], ['panic', 1], ['fall', 1], ['victory', 0], ['freeze', 0]];
  it('every pose change moves a limb at most ~a fifth of the way per 60 fps frame; after the blend it is exactly the new pose', () => {
    for (const [from, kf] of POSES) {
      for (const [to, kt] of POSES) {
        if (from === to) continue;
        const r = refs();
        const body = new THREE.Group();
        const b = new PoseBlend(0.16);
        const dt = 1 / 60;
        let t = 1;
        for (let i = 0; i < 20; i++, t += dt) {
          animateLimbs(r, t * 16, 0.8, t, from, kf);
          b.apply(parts(r, body), from, dt);
        }
        const before = snap(r);
        animateLimbs(r, t * 16, 0.8, t, to, kt);
        const raw = snap(r);
        b.apply(parts(r, body), to, dt);
        const first = snap(r);
        const jump = maxDelta(raw, before);
        if (jump > 0.3) expect(maxDelta(first, before), `${from}→${to}`).toBeLessThan(jump * 0.25);
        for (let i = 0; i < 12; i++) {
          t += dt;
          animateLimbs(r, t * 16, 0.8, t, to, kt);
          b.apply(parts(r, body), to, dt);
        }
        const settled = snap(r);
        animateLimbs(r, t * 16, 0.8, t, to, kt);
        expect(maxDelta(settled, snap(r)), `${from}→${to} settled`).toBeLessThan(1e-6);
      }
    }
  });

  it('push / teeter / brake poses are bounded and never move limbs off their pivots (no root motion)', () => {
    for (const [pose, k] of [['push', 0], ['push', 1], ['teeter', 0.2], ['teeter', 1], ['move', 1]] as [Pose, number][]) {
      for (let t = 0; t < 4; t += 0.1) {
        const r = refs();
        animateLimbs(r, t * 16, 0.8, t, pose, k);
        for (const g of [r.armL!, r.armR!, r.legL!, r.legR!]) {
          expect(g.position.lengthSq()).toBe(0);
          for (const v of [g.rotation.x, g.rotation.y, g.rotation.z]) expect(Math.abs(v)).toBeLessThan(3.2);
        }
      }
    }
  });

  it('push: arms reach forward, back leg braced behind, front leg ahead; teeter windmills the arms', () => {
    const r = refs();
    animateLimbs(r, 0, 0, 0, 'push', 1);
    expect(r.armL!.rotation.x).toBeLessThan(-1.4); // arms horizontal or above, pointing at the rival
    expect(r.legL!.rotation.x).toBeGreaterThan(0.5); // back leg (+x = foot behind)
    expect(r.legR!.rotation.x).toBeLessThan(-0.3); // front leg
    const xs: number[] = [];
    for (let t = 0; t < 1; t += 0.02) {
      animateLimbs(r, 0, 0, t, 'teeter', 1);
      xs.push(r.armL!.rotation.x);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(2);
  });
});
