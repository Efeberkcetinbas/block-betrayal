import * as THREE from 'three';
import type { EffectDef } from '../types';
import { blockFragments } from '../types';
import { discGeo, smoothstep, sparks, topAndBody, torusGeo, tremble, vortexMaterial } from './helpers';

/** Black Hole — a purple/black vortex opens under the block, pulls the fragments in, then closes. */
export const blackhole: EffectDef = {
  id: 'blackhole',
  flash: '#c890ff',
  shake: 0.06,
  lead: 1.1,
  create(ctx) {
    const r = ctx.rand;
    const mat = ctx.track(vortexMaterial('#b25cff', '#1a0630', 3));
    const disc = ctx.own(new THREE.Mesh(discGeo, mat));
    disc.position.set(ctx.center.x, 0.025, ctx.center.z);
    disc.renderOrder = 10;
    const R = 1.1 + ctx.spread;
    const sink = { x: ctx.center.x, y: -0.5, z: ctx.center.z };
    return {
      update(t, dt) {
        mat.uniforms.uTime.value += dt;
        // Opens during the anticipation, holds, then closes in the aftermath.
        const open = t < 0 ? smoothstep(-1.1, -0.15, t) : 1 - smoothstep(0.45, 1.4, t);
        const size = R * 2 * open;
        disc.scale.set(Math.max(0.001, size), 1, Math.max(0.001, size));
        mat.uniforms.uOpacity.value = Math.min(1, open * 1.3);
        if (open > 0.05) {
          for (let i = 0; i < ctx.count(3 * open, 1); i++) {
            const a = r.range(0, Math.PI * 2);
            const rr = R * open * r.range(0.7, 1.1);
            ctx.glow.spawn({ x: sink.x + Math.cos(a) * rr, y: r.range(0.02, 0.4), z: sink.z + Math.sin(a) * rr, life: 0.7, size: 0.1, sizeEnd: 0.02, color: '#e0b8ff', colorEnd: '#7a2cff', alpha: 0.9, alphaEnd: 0, attract: 5, ax: sink.x, ay: 0, az: sink.z, swirl: 5 });
          }
        }
        if (t < 0) {
          tremble(ctx, smoothstep(-0.6, 0, t) * 0.03);
          for (const b of ctx.cells) b.group.rotation.y = Math.sin(t * 9) * smoothstep(-0.5, 0, t) * 0.06;
        }
      },
      impact() {
        for (const b of ctx.cells) {
          const n = ctx.count(14, 4);
          for (let i = 0; i < n; i++) {
            const s = r.range(0.1, 0.32);
            ctx.debris.spawn({ kind: 'solid', x: b.x + r.range(-0.4, 0.4), y: r.range(-0.9, -0.05), z: b.z + r.range(-0.4, 0.4), vx: r.range(-1, 1), vy: r.range(0.5, 2), vz: r.range(-1, 1), sx: s, sy: s, sz: s, color: r.pick([ctx.palette.top, ctx.palette.side, '#3a2450']), life: r.range(0.9, 1.4), gravity: 0.6, attract: 9, ax: sink.x, ay: sink.y, az: sink.z, swirl: 6 }, r.next);
          }
          sparks(ctx, b, 10, ['#f0d8ff', '#a050ff'], { speed: 2, up: 1, gravity: 0, life: 0.5, shape: 0 });
        }
        ctx.rings.spawn({ x: ctx.center.x, y: 0.05, z: ctx.center.z, from: 1.6 + ctx.spread, to: 0.05, life: 0.5, color: '#c080ff', width: 0.3 });
        ctx.lights.flash(ctx.center.x, 0.6, ctx.center.z, '#9a4aff', ctx.reducedFlash ? 2 : 5, 0.6);
      },
    };
  },
};

/** Void Portal — a ring of light opens under the block, it is pulled in, the portal snaps shut. */
export const portal: EffectDef = {
  id: 'portal',
  flash: '#c79bff',
  shake: 0.05,
  lead: 1.0,
  create(ctx) {
    const r = ctx.rand;
    const disc = ctx.track(vortexMaterial('#6a2cff', '#05010f', 5));
    const ringMat = ctx.track(new THREE.MeshBasicMaterial({ color: '#c79bff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const portals = ctx.cells.map((b) => {
      const d = ctx.own(new THREE.Mesh(discGeo, disc));
      d.position.set(b.x, 0.03, b.z);
      d.renderOrder = 10;
      const ring = ctx.own(new THREE.Mesh(torusGeo, ringMat));
      ring.position.set(b.x, 0.05, b.z);
      return { b, d, ring };
    });
    let closed = false;
    // Per-portal sparkle rate follows the shared density (quality × number of blocks × kill effects).
    const pk = Math.min(1, ctx.count(10, 1) / 10);
    return {
      update(t, dt) {
        disc.uniforms.uTime.value += dt * 1.4;
        const open = t < 0 ? smoothstep(-1, -0.1, t) : 1 - smoothstep(0.5, 1.15, t);
        for (const p of portals) {
          const s = 0.62 * open;
          p.ring.scale.set(Math.max(0.001, s), 1, Math.max(0.001, s));
          p.ring.rotation.y += dt * 4;
          p.d.scale.set(Math.max(0.001, s * 2.1), 1, Math.max(0.001, s * 2.1));
          if (open > 0.1 && r.next() < 0.8 * pk)
            ctx.glow.spawn({ x: p.b.x + r.range(-0.5, 0.5) * open, y: 0.05, z: p.b.z + r.range(-0.5, 0.5) * open, vy: r.range(0.3, 1.2), life: 0.7, size: 0.09, sizeEnd: 0.02, color: '#e6d0ff', colorEnd: '#6a2cff', alpha: 1, alphaEnd: 0, swirl: 4, ax: p.b.x, az: p.b.z });
        }
        disc.uniforms.uOpacity.value = Math.min(1, open * 1.4);
        ringMat.opacity = open * (0.7 + 0.3 * Math.sin(t * 25));
        if (t < 0) tremble(ctx, smoothstep(-0.5, 0, t) * 0.02);
        if (!closed && t > 1.1) {
          closed = true;
          for (const p of portals) ctx.rings.spawn({ x: p.b.x, y: 0.06, z: p.b.z, from: 0.1, to: 0.9, life: 0.3, color: '#ffffff', width: 0.3, opacity: 0.8 });
        }
      },
      impact() {
        for (const p of portals) {
          // The whole block is dragged down into the portal in a few big pieces.
          for (let i = 0; i < ctx.count(6, 4); i++) {
            const s = r.range(0.22, 0.42);
            ctx.debris.spawn({ kind: 'solid', x: p.b.x + r.range(-0.3, 0.3), y: r.range(-0.8, -0.1), z: p.b.z + r.range(-0.3, 0.3), vx: 0, vy: r.range(0.2, 0.8), vz: 0, sx: s, sy: s, sz: s, color: r.pick([ctx.palette.top, ctx.palette.side]), life: 1.1, gravity: 0, attract: 12, ax: p.b.x, ay: -2.2, az: p.b.z, swirl: 3 }, r.next);
          }
          ctx.rings.spawn({ x: p.b.x, y: 0.06, z: p.b.z, from: 0.25, to: 1.4, life: 0.4, color: '#c79bff', width: 0.35 });
        }
        ctx.lights.flash(ctx.center.x, 0.5, ctx.center.z, '#8a4aff', ctx.reducedFlash ? 2 : 6, 0.4);
      },
    };
  },
};

/** Glitch Delete — RGB-split ghosts, stepped jitter, the block dissolves into voxels and pixels. */
export const glitch: EffectDef = {
  id: 'glitch',
  flash: '#7ffcff',
  shake: 0.04,
  lead: 0.85,
  create(ctx) {
    const r = ctx.rand;
    const red = ctx.track(new THREE.MeshBasicMaterial({ color: '#ff2b6a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const cyan = ctx.track(new THREE.MeshBasicMaterial({ color: '#21f6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const ghosts = ctx.cells.map((b) => ({ b, a: ctx.own(topAndBody(red)), c: ctx.own(topAndBody(cyan)) }));
    let nextGlitch = -0.85;
    let offset = 0.05;
    return {
      update(t) {
        if (t >= 0) {
          red.opacity = Math.max(0, red.opacity - 0.08);
          cyan.opacity = red.opacity;
          return;
        }
        const k = smoothstep(-0.85, 0, t);
        if (t > nextGlitch) {
          nextGlitch = t + r.range(0.04, 0.16 - k * 0.1);
          offset = r.range(0.06, 0.14 + k * 0.12) * r.sign();
          const op = (ctx.reducedFlash ? 0.35 : 0.8) * (0.5 + k * 0.5) * (r.next() < 0.8 ? 1 : 0);
          red.opacity = op;
          cyan.opacity = op;
          tremble(ctx, 0.02 + k * 0.05, true);
          for (const b of ctx.cells)
            for (let i = 0; i < ctx.count(4, 1); i++)
              ctx.glow.spawn({ x: b.x + r.range(-0.55, 0.55), y: r.range(-0.3, 0.6), z: b.z + r.range(-0.55, 0.55), vy: r.range(0, 0.4), life: r.range(0.08, 0.25), size: 0.07, color: r.pick(['#21f6ff', '#ff2bd6', '#ffffff']), alpha: 1, alphaEnd: 1, shape: 1 });
        }
        for (const g of ghosts) {
          g.a.position.set(g.b.x + offset, 0, g.b.z);
          g.c.position.set(g.b.x - offset, 0, g.b.z + offset * 0.4);
        }
      },
      impact() {
        for (const b of ctx.cells) {
          // Voxel dissolve: a small grid of cubes that blink out.
          // Fewer, larger voxels per block when many blocks dissolve together (multi-block coordination).
          const n = Math.max(2, Math.round(3 * Math.sqrt(ctx.budget.density) * (ctx.cells.length > 3 ? 0.7 : 1)));
          for (let ix = 0; ix < n; ix++)
            for (let iy = 0; iy < n; iy++)
              for (let iz = 0; iz < n; iz++) {
                const s = 0.9 / n;
                ctx.debris.spawn({ kind: (ix + iy + iz) % 3 === 0 ? 'glow' : 'solid', x: b.x - 0.45 + s * (ix + 0.5), y: -0.95 + s * (iy + 0.5) * 1.05, z: b.z - 0.45 + s * (iz + 0.5), vx: r.range(-0.6, 0.6), vy: r.range(0.2, 1.4), vz: r.range(-0.6, 0.6), sx: s * 0.85, sy: s * 0.85, sz: s * 0.85, color: r.pick([ctx.palette.top, ctx.palette.side, '#21f6ff', '#ff2bd6']), life: r.range(0.25, 0.9), gravity: 1.2, spin: 0, shrink: false }, r.next);
              }
          for (let i = 0; i < ctx.count(24, 6); i++)
            ctx.glow.spawn({ x: b.x + r.range(-0.5, 0.5), y: r.range(-0.5, 0.5), z: b.z + r.range(-0.5, 0.5), vx: r.range(-1.5, 1.5), vy: r.range(0, 2), vz: r.range(-1.5, 1.5), life: r.range(0.2, 0.6), size: 0.08, color: r.pick(['#21f6ff', '#ff2bd6', '#ffffff', '#b0ff3a']), alpha: 1, alphaEnd: 1, shape: 1, drag: 3 });
        }
        ctx.rings.spawn({ x: ctx.center.x, y: 0.05, z: ctx.center.z, from: 0.2, to: 1.2 + ctx.spread, life: 0.3, color: '#21f6ff', width: 0.15 });
      },
    };
  },
};
