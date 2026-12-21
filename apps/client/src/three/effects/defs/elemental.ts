import * as THREE from 'three';
import type { EffectDef } from '../types';
import { blockFragments } from '../types';
import { beamGeo, burst, coneGeo, cracks, dust, ownBlockMaterials, smoothstep, sparks, sphereGeo, tremble } from './helpers';

/** Thunder Strike — a charge gathers in the sky, a branching bolt forks onto every target, arcs crawl. */
export const thunder: EffectDef = {
  id: 'thunder',
  flash: '#e6f4ff',
  shake: 0.09,
  lead: 1.0,
  create(ctx) {
    const r = ctx.rand;
    const sky = { x: ctx.center.x + r.range(-0.6, 0.6), y: 8, z: ctx.center.z + r.range(-0.6, 0.6) };
    let struck = false;
    let arced = false;
    let nextFlicker = -0.9;
    return {
      update(t) {
        if (t < 0) {
          const k = smoothstep(-1, -0.1, t);
          // Storm charge: dark cloud gathering + tiny flickers inside it.
          for (let i = 0; i < ctx.count(2 + k * 3, 1); i++) {
            const a = r.range(0, Math.PI * 2);
            ctx.smoke.spawn({ x: sky.x + Math.cos(a) * 1.6, y: sky.y + r.range(-0.3, 0.3), z: sky.z + Math.sin(a) * 1.6, life: 0.9, size: 0.7, sizeEnd: 1.1, color: '#2a3048', alpha: 0.55, alphaEnd: 0, attract: 2.5, ax: sky.x, ay: sky.y, az: sky.z, swirl: 1.5 });
          }
          if (t > nextFlicker) {
            nextFlicker = t + r.range(0.12, 0.3);
            ctx.lights.flash(sky.x, sky.y - 1, sky.z, '#9fc8ff', (ctx.reducedFlash ? 0.6 : 1.5) * k, 0.12, 10);
            for (let i = 0; i < ctx.count(4, 1); i++) ctx.glow.spawn({ x: sky.x + r.range(-0.8, 0.8), y: sky.y + r.range(-0.3, 0.3), z: sky.z + r.range(-0.8, 0.8), life: 0.15, size: 0.25, color: '#dff0ff', alpha: 0.9 });
          }
          cracks(ctx, smoothstep(-0.25, 0, t) * 0.6);
          if (!struck && t > -0.09) {
            struck = true;
            ctx.bolt.setColor('#a8d8ff');
            ctx.bolt.strike([sky.x, sky.y - 0.5, sky.z], ctx.cells.map((b) => [b.x, 0.02, b.z]), 0.34, 1 + ctx.budget.detail);
          }
        } else if (!arced && t > 0.38) {
          arced = true;
          ctx.bolt.setColor('#7fb8ff');
          ctx.bolt.arcs([ctx.center.x, 0.05, ctx.center.z], 0.55 + ctx.spread, 0.4);
        }
      },
      impact() {
        cracks(ctx, 1);
        for (const b of ctx.cells) {
          sparks(ctx, b, 24, ['#ffffff', '#bfe6ff', '#5aa8ff'], { speed: 6, up: 5, life: 0.5 });
          blockFragments(ctx, b, { n: 9, colors: ['#22242c', ctx.palette.side, ctx.palette.top], speed: 4, up: 4.5, size: [0.1, 0.32] });
          dust(ctx, b, 8, '#3c4050', { size: 0.35 });
        }
        ctx.rings.spawn({ x: ctx.center.x, y: 0.04, z: ctx.center.z, from: 0.1, to: 1.4 + ctx.spread, life: 0.35, color: '#cfe8ff', width: 0.3 });
        ctx.lights.flash(ctx.center.x, 1.5, ctx.center.z, '#d8ecff', ctx.reducedFlash ? 4 : 12, 0.35, 9);
      },
    };
  },
};

/** Frozen Shatter — frost creeps over the block, crystals grow, then it shatters like glass. */
export const frozen: EffectDef = {
  id: 'frozen',
  flash: '#d8f6ff',
  shake: 0.05,
  lead: 0.95,
  create(ctx) {
    const r = ctx.rand;
    // Per-block spawn rate follows the shared density (quality × number of blocks × kill effects).
    const pk = Math.min(1, ctx.count(10, 1) / 10);
    const ice = new THREE.Color('#d8f3ff');
    const iceMat = ctx.track(new THREE.MeshStandardMaterial({ color: '#d9f6ff', emissive: '#6fd6ff', emissiveIntensity: 0.35, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.92 }));
    const blocks = ctx.cells.map((b) => {
      const mats = ownBlockMaterials(ctx, b);
      const base = { top: mats.top.color.clone(), body: mats.body.color.clone() };
      const spikes = Array.from({ length: ctx.count(5, 3) }, () => {
        const m = ctx.own(new THREE.Mesh(coneGeo, iceMat));
        m.position.set(b.x + r.range(-0.38, 0.38), 0.05, b.z + r.range(-0.38, 0.38));
        m.rotation.set(r.range(-0.5, 0.5), r.range(0, 6), r.range(-0.5, 0.5));
        m.scale.setScalar(0.001);
        return { m, size: r.range(0.7, 1.4), delay: r.range(0, 0.35) };
      });
      return { b, mats, base, spikes };
    });
    return {
      update(t) {
        if (t >= 0) return;
        const k = smoothstep(-0.95, -0.1, t);
        for (const x of blocks) {
          x.mats.top.color.copy(x.base.top).lerp(ice, k);
          x.mats.body.color.copy(x.base.body).lerp(ice, k * 0.8);
          x.mats.top.emissive.set('#5fd0ff');
          x.mats.top.emissiveIntensity = 0.15 + k * 0.6;
          for (const s of x.spikes) s.m.scale.setScalar(Math.max(0.001, smoothstep(-0.9 + s.delay, -0.15, t) * s.size));
          if (r.next() < 0.5 * pk) ctx.smoke.spawn({ x: x.b.x + r.range(-0.5, 0.5), y: 0.05, z: x.b.z + r.range(-0.5, 0.5), vx: r.range(-0.2, 0.2), vy: 0.15, vz: r.range(-0.2, 0.2), life: 1, size: 0.2, sizeEnd: 0.5, color: '#e6f8ff', alpha: 0.35, alphaEnd: 0 });
        }
        // Frozen solid: the block stops shaking just before it breaks.
        tremble(ctx, t < -0.2 ? k * 0.012 : 0);
      },
      impact() {
        for (const x of blocks) {
          for (const s of x.spikes) s.m.visible = false;
          blockFragments(ctx, x.b, { n: 14, kind: 'glass', colors: ['#e9fbff', '#bfeaff', '#9adcff'], speed: 4.5, up: 4, size: [0.08, 0.26], life: 1.4 });
          sparks(ctx, x.b, 16, ['#ffffff', '#cdf3ff'], { speed: 3.5, up: 3, gravity: 6, size: 0.08, shape: 0 });
          dust(ctx, x.b, 8, '#e8f8ff', { size: 0.3, speed: 1.2 });
        }
        ctx.rings.spawn({ x: ctx.center.x, y: 0.04, z: ctx.center.z, from: 0.2, to: 1.3 + ctx.spread, life: 0.45, color: '#c8f0ff', width: 0.25 });
        ctx.lights.flash(ctx.center.x, 1, ctx.center.z, '#9fe4ff', ctx.reducedFlash ? 2 : 5, 0.3);
      },
    };
  },
};

/** Lava Eruption — glowing cracks, embers, then a column of fire and molten fragments. */
export const lava: EffectDef = {
  id: 'lava',
  flash: '#ffb040',
  shake: 0.08,
  lead: 1.0,
  create(ctx) {
    const r = ctx.rand;
    // Per-block spawn rate follows the shared density (quality × number of blocks × kill effects).
    const pk = Math.min(1, ctx.count(10, 1) / 10);
    const blocks = ctx.cells.map((b) => {
      const mats = ownBlockMaterials(ctx, b);
      const crack = ctx.track((b.crack.material as THREE.MeshBasicMaterial).clone());
      crack.color.set('#ffb030');
      crack.blending = THREE.AdditiveBlending;
      crack.toneMapped = false;
      b.crack.material = crack;
      return { b, mats, crack };
    });
    return {
      update(t) {
        if (t >= 0) return;
        const k = smoothstep(-1, 0, t);
        for (const x of blocks) {
          x.crack.opacity = k * (0.8 + 0.2 * Math.sin(t * 30));
          x.mats.top.emissive.set('#ff5a00');
          x.mats.top.emissiveIntensity = k * 1.4;
          x.mats.body.emissive.set('#ff3a00');
          x.mats.body.emissiveIntensity = k * 0.6;
          if (r.next() < (0.3 + k * 1.2) * pk)
            ctx.glow.spawn({ x: x.b.x + r.range(-0.4, 0.4), y: 0.05, z: x.b.z + r.range(-0.4, 0.4), vx: r.range(-0.2, 0.2), vy: r.range(0.6, 1.6), vz: r.range(-0.2, 0.2), life: r.range(0.6, 1.1), size: 0.09, sizeEnd: 0.02, color: '#ffd060', colorEnd: '#ff2a00', alpha: 1, alphaEnd: 0, gravity: -0.3 });
          if (t > -0.25 && r.next() < 0.5 * pk) burst(ctx, x.b, 1, '#ffc040', '#ff2000', { up: 1.2, size: 0.3, life: 0.4 });
        }
        tremble(ctx, k * 0.03);
      },
      impact() {
        for (const x of blocks) {
          // Fire column.
          for (let i = 0; i < ctx.count(26, 6); i++)
            ctx.glow.spawn({ x: x.b.x + r.range(-0.3, 0.3), y: r.range(0, 0.3), z: x.b.z + r.range(-0.3, 0.3), vx: r.range(-0.5, 0.5), vy: r.range(2.5, 5.5), vz: r.range(-0.5, 0.5), life: r.range(0.45, 0.9), size: r.range(0.35, 0.7), sizeEnd: 0.08, color: '#fff0a0', colorEnd: '#ff2000', alpha: 0.9, alphaEnd: 0, drag: 1.5 });
          blockFragments(ctx, x.b, { n: 7, kind: 'glow', colors: ['#ff6a00', '#ffa020', '#ff3a00'], speed: 3.5, up: 5, size: [0.08, 0.22], life: 1.3 });
          blockFragments(ctx, x.b, { n: 6, colors: ['#2a1e1a', '#3e2a22'], speed: 3, up: 4, size: [0.12, 0.3] });
          for (let i = 0; i < ctx.count(10, 3); i++) ctx.smoke.spawn({ x: x.b.x, y: 0.4, z: x.b.z, vx: r.range(-0.4, 0.4), vy: r.range(0.8, 1.6), vz: r.range(-0.4, 0.4), life: 1.8, size: 0.4, sizeEnd: 1.2, color: '#3a2a26', alpha: 0.5, alphaEnd: 0, drag: 0.8 });
        }
        ctx.lights.flash(ctx.center.x, 1, ctx.center.z, '#ff6a10', ctx.reducedFlash ? 3 : 8, 0.6);
      },
    };
  },
};

/** Laser Strike — energy charges in the sky, a vertical beam melts the block, it bursts apart. */
export const laser: EffectDef = {
  id: 'laser',
  flash: '#ff9ae6',
  shake: 0.07,
  lead: 0.95,
  create(ctx) {
    const r = ctx.rand;
    // Per-block spawn rate follows the shared density (quality × number of blocks × kill effects).
    const pk = Math.min(1, ctx.count(10, 1) / 10);
    const sky = { x: ctx.center.x, y: 7, z: ctx.center.z };
    const orbMat = ctx.track(new THREE.MeshBasicMaterial({ color: '#ff5ad8', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const orb = ctx.own(new THREE.Mesh(sphereGeo, orbMat));
    orb.position.set(sky.x, sky.y, sky.z);
    const beamMat = ctx.track(new THREE.MeshBasicMaterial({ color: '#ff4ad0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const coreMat = ctx.track(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const beams = ctx.cells.map((b) => {
      const outer = ctx.own(new THREE.Mesh(beamGeo, beamMat));
      const core = ctx.own(new THREE.Mesh(beamGeo, coreMat));
      outer.position.set(b.x, 0, b.z);
      core.position.set(b.x, 0, b.z);
      outer.scale.set(0.001, sky.y, 0.001);
      core.scale.set(0.001, sky.y, 0.001);
      return { b, outer, core, mats: ownBlockMaterials(ctx, b) };
    });
    const flashK = ctx.reducedFlash ? 0.5 : 1;
    return {
      update(t, dt) {
        const charge = smoothstep(-0.95, -0.3, t);
        if (t < 0.4) {
          orb.scale.setScalar(0.1 + charge * 0.55 * (1 + 0.1 * Math.sin(t * 50)));
          orbMat.opacity = t < 0 ? charge * 0.9 : Math.max(0, 0.9 - t * 3);
          if (t < -0.3)
            for (let i = 0; i < ctx.count(3, 1); i++) {
              const a = r.range(0, Math.PI * 2);
              const R = r.range(1.2, 2);
              ctx.glow.spawn({ x: sky.x + Math.cos(a) * R, y: sky.y + r.range(-0.6, 0.6), z: sky.z + Math.sin(a) * R, life: 0.4, size: 0.12, color: '#ffd0f4', colorEnd: '#ff3ac8', alpha: 1, alphaEnd: 0.3, attract: 14, ax: sky.x, ay: sky.y, az: sky.z });
            }
        }
        // Beam on from −0.3 s to +0.35 s.
        const on = t > -0.3 && t < 0.35;
        const w = on ? (t < 0 ? smoothstep(-0.3, -0.18, t) : 1 - smoothstep(0.1, 0.35, t)) : 0;
        for (const x of beams) {
          const flick = 1 + Math.sin(t * 90) * 0.12;
          x.outer.scale.set(Math.max(0.001, w * 0.32 * flick), sky.y, Math.max(0.001, w * 0.32 * flick));
          x.core.scale.set(Math.max(0.001, w * 0.1), sky.y, Math.max(0.001, w * 0.1));
          if (t < 0 && t > -0.3) {
            const melt = smoothstep(-0.3, 0, t);
            x.mats.top.emissive.set('#ff8a40');
            x.mats.top.emissiveIntensity = melt * 2;
            if (r.next() < 0.7 * pk) sparks(ctx, x.b, 1, ['#ffffff', '#ffb0e8'], { speed: 2.5, up: 2.5, life: 0.35, size: 0.08 });
          }
        }
        beamMat.opacity = w * 0.55 * flashK;
        coreMat.opacity = w * 0.95 * flashK;
        if (t > -0.3 && t < 0) tremble(ctx, 0.02);
        void dt;
      },
      impact() {
        for (const x of beams) {
          blockFragments(ctx, x.b, { n: 7, kind: 'glow', colors: ['#ffb070', '#ffffff', '#ff60c8'], speed: 4, up: 4.5, size: [0.06, 0.18], life: 1 });
          blockFragments(ctx, x.b, { n: 7, colors: ['#2b2228', ctx.palette.side], speed: 4, up: 4, size: [0.1, 0.3] });
          sparks(ctx, x.b, 18, ['#ffffff', '#ff9ae6', '#ff3ac8'], { speed: 5.5, up: 4, life: 0.5 });
          dust(ctx, x.b, 6, '#5a4a58', { size: 0.3 });
        }
        ctx.rings.spawn({ x: ctx.center.x, y: 0.05, z: ctx.center.z, from: 0.15, to: 1.5 + ctx.spread, life: 0.45, color: '#ff7ad8', width: 0.28 });
        ctx.lights.flash(ctx.center.x, 1, ctx.center.z, '#ff5ad8', ctx.reducedFlash ? 3 : 8, 0.35);
      },
    };
  },
};
