import * as THREE from 'three';
import type { EffectDef } from '../types';
import { blockFragments } from '../types';
import { burst, cracks, dust, rockGeo, smoothstep, sparks, torusGeo, tremble } from './helpers';

/** Classic Explosion — cracks, mixed-size fragments, fireball, dust cloud, shockwave. */
export const classic: EffectDef = {
  id: 'classic',
  flash: '#ffd08a',
  shake: 0.08,
  lead: 0.7,
  create(ctx) {
    return {
      update(t) {
        if (t < 0) {
          const k = smoothstep(-0.7, 0, t);
          cracks(ctx, k * 1.1);
          tremble(ctx, 0.01 + k * 0.05);
        }
      },
      impact() {
        for (const b of ctx.cells) {
          blockFragments(ctx, b, { n: 12, colors: [ctx.palette.top, ctx.palette.side, ctx.palette.debris], speed: 4, up: 4.5, size: [0.1, 0.36] });
          burst(ctx, b, 16, '#fff2b0', '#ff3a10', { up: 2.2, size: 0.55, life: 0.55 });
          dust(ctx, b, 16, '#9b8b78', { speed: 1.8, size: 0.4 });
          sparks(ctx, b, 10, ['#ffe08a', '#ff7a1a']);
        }
        ctx.rings.spawn({ x: ctx.center.x, y: 0.04, z: ctx.center.z, from: 0.2, to: 1.6 + ctx.spread, life: 0.6, color: '#ffd7a0', width: 0.35 });
        ctx.lights.flash(ctx.center.x, 1.2, ctx.center.z, '#ff8a3a', ctx.reducedFlash ? 3 : 7, 0.4);
      },
    };
  },
};

/** Meteor Strike — rock with fire/smoke trail, big shockwave, rock + molten fragments. */
export const meteor: EffectDef = {
  id: 'meteor',
  flash: '#ffb070',
  shake: 0.11,
  lead: 0.95,
  create(ctx) {
    const LEAD = 0.95;
    const r = ctx.rand;
    const n = Math.min(ctx.cells.length, 3);
    const dir = new THREE.Vector3(r.range(0.5, 1) * r.sign(), 0, r.range(0.5, 1) * r.sign()).normalize();
    const rockMat = ctx.track(new THREE.MeshStandardMaterial({ color: '#3a2a22', emissive: '#ff5a10', emissiveIntensity: 1.2, roughness: 0.9, flatShading: true }));
    const meteors = Array.from({ length: n }, (_, i) => {
      const target = ctx.cells[Math.floor((i * ctx.cells.length) / n)];
      const m = ctx.own(new THREE.Mesh(rockGeo, rockMat));
      m.scale.setScalar(0.32 / Math.sqrt(n) + 0.12);
      const start = new THREE.Vector3(target.x + dir.x * 6, 10, target.z + dir.z * 6);
      const end = new THREE.Vector3(target.x, 0.1, target.z);
      return { m, start, end, delay: i * 0.06 };
    });
    return {
      update(t) {
        if (t < 0) {
          tremble(ctx, smoothstep(-0.4, 0, t) * 0.03);
          for (const me of meteors) {
            const k = Math.max(0, Math.min(1, (t + LEAD - me.delay) / (LEAD - me.delay)));
            me.m.visible = k > 0;
            if (!me.m.visible) continue;
            const e = k * k; // accelerates into the target
            me.m.position.lerpVectors(me.start, me.end, e);
            me.m.rotation.x += 0.2;
            me.m.rotation.z += 0.13;
            // Fire + smoke trail.
            const p = me.m.position;
            for (let i = 0; i < ctx.count(3, 1); i++)
              ctx.glow.spawn({ x: p.x + r.range(-0.08, 0.08), y: p.y, z: p.z + r.range(-0.08, 0.08), vy: r.range(0, 0.6), life: 0.35, size: 0.5, sizeEnd: 0.1, color: '#fff0a0', colorEnd: '#ff3000', alpha: 0.9, alphaEnd: 0 });
            if (r.next() < 0.6) ctx.smoke.spawn({ x: p.x, y: p.y, z: p.z, vy: 0.3, life: 0.9, size: 0.3, sizeEnd: 0.9, color: '#4a4040', alpha: 0.45, alphaEnd: 0, drag: 1 });
          }
        }
      },
      impact() {
        for (const me of meteors) me.m.visible = false;
        for (const b of ctx.cells) {
          blockFragments(ctx, b, { n: 10, colors: ['#2e2622', '#4a3a30', ctx.palette.side], speed: 5, up: 5.5, size: [0.12, 0.4] });
          blockFragments(ctx, b, { n: 5, kind: 'glow', colors: ['#ff7a1a', '#ffb347'], speed: 4, up: 5, size: [0.06, 0.16], life: 1.1 });
          burst(ctx, b, 18, '#ffe9a0', '#ff2a00', { up: 3, size: 0.6, speed: 3 });
          dust(ctx, b, 14, '#5a4c44', { speed: 2.4, size: 0.45 });
        }
        ctx.rings.spawn({ x: ctx.center.x, y: 0.05, z: ctx.center.z, from: 0.2, to: 2.4 + ctx.spread, life: 0.75, color: '#ffb070', width: 0.4 });
        ctx.rings.spawn({ x: ctx.center.x, y: 0.05, z: ctx.center.z, from: 0.1, to: 1.2 + ctx.spread, life: 0.5, color: '#ffffff', width: 0.25, opacity: 0.6 });
        ctx.lights.flash(ctx.center.x, 1, ctx.center.z, '#ff6a20', ctx.reducedFlash ? 4 : 9, 0.5);
      },
    };
  },
};

/** Ground Collapse — progressive cracks, rumble, big chunks sink, heavy dust. */
export const collapse: EffectDef = {
  id: 'collapse',
  flash: '#e8d8b8',
  shake: 0.07,
  lead: 1.1,
  create(ctx) {
    // Per-block dust rate follows the shared density (quality × number of blocks × kill effects).
    const pk = Math.min(1, ctx.count(10, 1) / 10);
    return {
      update(t) {
        if (t < 0) {
          const k = smoothstep(-1.1, 0, t);
          cracks(ctx, Math.floor(k * 4) / 3); // cracks appear in steps
          tremble(ctx, 0.008 + k * 0.035);
          if (ctx.rand.next() < 0.35 + k)
            for (const b of ctx.cells)
              if (ctx.rand.next() < pk) ctx.smoke.spawn({ x: b.x + ctx.rand.range(-0.5, 0.5), y: -0.2, z: b.z + ctx.rand.range(-0.5, 0.5), vy: -0.6, life: 0.8, size: 0.12, sizeEnd: 0.3, color: '#8a7a68', alpha: 0.5, alphaEnd: 0, gravity: 1.5 });
        }
      },
      impact() {
        const r = ctx.rand;
        for (const b of ctx.cells) {
          // Four big slabs that sink slowly, plus rubble.
          for (let i = 0; i < 4; i++) {
            const ox = i & 1 ? 0.24 : -0.24;
            const oz = i & 2 ? 0.24 : -0.24;
            ctx.debris.spawn({ kind: 'solid', x: b.x + ox, y: -0.5, z: b.z + oz, vx: ox * 0.6, vy: r.range(-0.4, 0.2), vz: oz * 0.6, sx: 0.46, sy: r.range(0.8, 1.05), sz: 0.46, color: i % 2 ? ctx.palette.side : ctx.palette.top, life: 2.2, gravity: 5, spin: 1.2, shrink: false }, r.next);
          }
          blockFragments(ctx, b, { n: 8, colors: [ctx.palette.side, ctx.palette.debris], speed: 1.5, up: 1.5, size: [0.08, 0.2], gravity: 8 });
          dust(ctx, b, 26, '#a08c74', { speed: 1.3, up: 1.4, size: 0.5, life: 2 });
        }
        ctx.rings.spawn({ x: ctx.center.x, y: 0.04, z: ctx.center.z, from: 0.4, to: 1.3 + ctx.spread, life: 0.8, color: '#d8c4a0', width: 0.5, opacity: 0.5 });
      },
    };
  },
};

/** Energy Blast — energy converges with a spinning ring, then a bright controlled blast. */
export const energy: EffectDef = {
  id: 'energy',
  flash: '#bff8ff',
  shake: 0.07,
  lead: 1.0,
  create(ctx) {
    const r = ctx.rand;
    const ringMat = ctx.track(new THREE.MeshBasicMaterial({ color: '#7ff6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const ring = ctx.own(new THREE.Mesh(torusGeo, ringMat));
    ring.position.set(ctx.center.x, 0.35, ctx.center.z);
    let light = -1;
    return {
      update(t, dt) {
        if (t < 0) {
          const k = smoothstep(-1, 0, t);
          const rad = 1.3 + ctx.spread - k * (0.6 + ctx.spread * 0.4);
          ring.scale.set(rad, 1, rad);
          ring.rotation.y += dt * (3 + k * 10);
          ring.rotation.x = Math.sin(t * 6) * 0.25;
          ringMat.opacity = k * (0.6 + 0.4 * Math.sin(t * 40));
          if (light < 0) light = ctx.lights.flash(ctx.center.x, 0.8, ctx.center.z, '#7ff6ff', 0.1, 0.1, 4);
          ctx.lights.hold(light, k * (ctx.reducedFlash ? 1.5 : 3.5));
          const spawnN = ctx.count(2 + k * 4, 1);
          for (let i = 0; i < spawnN; i++) {
            const a = r.range(0, Math.PI * 2);
            const R = 1.4 + ctx.spread;
            ctx.glow.spawn({ x: ctx.center.x + Math.cos(a) * R, y: r.range(0.1, 1.4), z: ctx.center.z + Math.sin(a) * R, life: 0.55, size: 0.14, sizeEnd: 0.04, color: '#e8ffff', colorEnd: '#2ad8ff', alpha: 0.9, alphaEnd: 0.2, attract: 9, ax: ctx.center.x, ay: 0.35, az: ctx.center.z, swirl: 2 });
          }
          tremble(ctx, k * 0.025);
        } else ringMat.opacity = Math.max(0, ringMat.opacity - dt * 4);
      },
      impact() {
        ctx.rings.spawn({ x: ctx.center.x, y: 0.3, z: ctx.center.z, from: 0.3, to: 2.6 + ctx.spread, life: 0.6, color: '#7ff6ff', width: 0.22 });
        ctx.rings.spawn({ x: ctx.center.x, y: 0.4, z: ctx.center.z, from: 0.2, to: 1.8 + ctx.spread, life: 0.5, color: '#ffffff', width: 0.18, tilt: 1.15, opacity: 0.7 });
        for (const b of ctx.cells) {
          sparks(ctx, b, 22, ['#ffffff', '#9ff8ff', '#2ad8ff'], { speed: 7, up: 3.5, gravity: 2, life: 0.55 });
          blockFragments(ctx, b, { n: 6, kind: 'glow', colors: ['#c9fbff', '#5fe8ff'], speed: 4.5, up: 4, size: [0.06, 0.16], life: 0.9 });
          blockFragments(ctx, b, { n: 7, colors: [ctx.palette.top, ctx.palette.side], speed: 4, up: 4, size: [0.1, 0.3] });
        }
        ctx.lights.flash(ctx.center.x, 0.9, ctx.center.z, '#bff8ff', ctx.reducedFlash ? 3 : 8, 0.4);
      },
    };
  },
};
