import type { PersonalFxDef } from '../PersonalEffectManager';
import { burst, ease, fade, flail, glowProp, place, play, ring, seg, shatter, stand } from '../kit';

/** Personal elimination effects — P6 batch 3 (Elemental / Cosmic / Funny / Digital, the remaining 7 each). */
export const BATCH3: PersonalFxDef[] = [
  // ───────── Elemental ─────────
  {
    id: 'elimFx.thunder_body',
    duration: 1.7,
    sound: play([{ noise: 5000, dur: 0.08, vol: 0.6, filter: 'highpass' }, { noise: 180, dur: 0.6, at: 0.05, vol: 0.5, filter: 'lowpass' }, { tone: 60, dur: 0.5, at: 0.1, type: 'sawtooth', vol: 0.06 }, { noise: 4000, dur: 0.05, at: 0.35, vol: 0.4, filter: 'highpass' }]),
    create(ctx) {
      const a = ctx.actor;
      let shocked = 0;
      return {
        update(t) {
          // Struck, x-ray skeleton flicker (dark/white), sparks, then crumbles to ash.
          const on = t < 0.9 && Math.floor(t * 22) % 2 === 0;
          a.setTint(on ? '#ffffff' : '#1a1a2a', t < 0.9 ? 0.9 : 0.85);
          a.setEmissive('#9fe0ff', (on ? 1.6 : 0.1) * ctx.flash * (t < 0.9 ? 1 : 0));
          flail(ctx, t, 0.9);
          a.body.position.x = t < 0.9 ? Math.sin(t * 80) * 0.03 * ctx.motion : 0;
          if (t < 0.05 || (t > 0.35 && t < 0.4)) {
            for (let i = 0; i < 10; i++) ctx.glow.spawn({ x: ctx.x, y: 6 - i * 0.6, z: ctx.z + Math.sin(i * 2.1) * 0.1, life: 0.12, size: 0.35, color: '#e3f6ff', alpha: ctx.flash, alphaEnd: 0 });
            ring(ctx, { from: 0.2, to: 1.1, life: 0.3, color: '#9fe0ff' });
          }
          if (t < 0.9 && ctx.rand.next() < 0.6) burst(ctx, { y: 0.2 + ctx.rand.next() * 1.1, n: 1, speed: 2, colors: ['#ffffff', '#9fe0ff'], life: 0.15, size: 0.06, shape: 2 });
          if (t >= 0.9 && !shocked) {
            shocked = 1;
            a.setOpacity(0);
            shatter(ctx, { n: 26, colors: ['#2b2b2b', '#4a4a4a', '#6b6b6b'], speed: 0.4, up: 0.6, size: [0.05, 0.1], gravity: 5, life: 1.1 });
            burst(ctx, { y: 0.5, n: 14, speed: 0.5, up: 0.8, colors: ['#555555', '#888888'], life: 1.0, size: 0.35, sizeEnd: 0.7, pool: 'smoke', alpha: 0.6 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.lava_melt',
    duration: 2.0,
    sound: play([{ noise: 300, slide: 120, dur: 1.4, vol: 0.35, q: 2 }, { tone: 180, slide: 90, dur: 1.2, type: 'sine', vol: 0.06 }, ...[0.5, 0.8, 1.1, 1.3].map((at) => ({ tone: 700, slide: 300, dur: 0.06, at, type: 'sine' as const, vol: 0.05 }))]),
    create(ctx) {
      const a = ctx.actor;
      const pool = ctx.prop('lava');
      return {
        update(t) {
          const m = ease.in(seg(t, 0.1, 1.3));
          a.body.scale.set(1 + m * 0.6, Math.max(0.03, 1 - m), 1 + m * 0.6);
          a.setTint('#ff6d00', seg(t, 0, 0.5));
          a.setEmissive('#ff3d00', seg(t, 0, 0.6) * 0.9 * ctx.flash);
          a.setOpacity(1 - seg(t, 1.2, 1.4));
          stand(ctx);
          const s = ease.out(seg(t, 0.4, 1.3)) * (1 - ease.in(seg(t, 1.6, 2.0)));
          place(pool, ctx, 0, 0.02, 0, s * 1.2);
          glowProp(pool, '#ff6d00', 0.8 * ctx.flash);
          if (t > 0.3 && t < 1.8 && ctx.rand.next() < 0.5) {
            ctx.smoke.spawn({ x: ctx.x + ctx.rand.range(-0.4, 0.4), y: 0.05, z: ctx.z + ctx.rand.range(-0.4, 0.4), vy: 0.8, life: 1.0, size: 0.2, sizeEnd: 0.6, color: '#7a6a60', alpha: 0.4, alphaEnd: 0 });
            burst(ctx, { y: 0.06, n: 1, speed: 0.5, up: 1.5, colors: ['#ffd600', '#ff6d00'], life: 0.4, size: 0.06, gravity: 6, spread: 0.4 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.water_splash',
    duration: 1.7,
    // P14.3 story: a water balloon wobbles down onto the victim (looking up) — SPLASH — the drenched victim
    // dissolves into water and collapses into a puddle that drains away.
    sound: play([{ tone: 900, slide: 500, dur: 0.28, type: 'sine', vol: 0.025 }, { noise: 1200, slide: 400, dur: 0.5, at: 0.28, vol: 0.5, q: 1.2 }, { noise: 3000, dur: 0.3, at: 0.38, vol: 0.22 }, ...[0.7, 0.85, 1.0].map((at, i) => ({ tone: 900 - i * 150, slide: 400, dur: 0.07, at, type: 'sine' as const, vol: 0.05 }))]),
    create(ctx) {
      const a = ctx.actor;
      const balloon = ctx.prop('water_balloon');
      const puddle = ctx.prop('puddle');
      let splash = false;
      return {
        update(t) {
          const fall = ease.in(seg(t, 0, 0.28));
          place(balloon, ctx, 0, 3 - fall * 1.7, 0, t < 0.28 ? 1 : 0.001);
          balloon.scale.set(t < 0.28 ? 1 + Math.sin(t * 40) * 0.06 : 0.001, t < 0.28 ? 1 - Math.sin(t * 40) * 0.06 : 0.001, t < 0.28 ? 1 : 0.001);
          const look = seg(t, 0, 0.22);
          if (t < 0.28) {
            a.body.rotation.x = -0.2 * look;
            a.parts.armL.rotation.set(-2.4 * look, 0, -0.3);
            a.parts.armR.rotation.set(-2.4 * look, 0, 0.3);
          }
          if (!splash && t >= 0.28) {
            splash = true;
            stand(ctx);
            a.body.rotation.x = 0;
            for (let i = 0; i < ctx.count(50, 14); i++) {
              const ang = ctx.rand.range(0, Math.PI * 2);
              const sp = ctx.rand.range(0.8, 2.6);
              ctx.glow.spawn({ x: ctx.x, y: ctx.rand.range(0.9, 1.4), z: ctx.z, vx: Math.cos(ang) * sp, vy: ctx.rand.range(0.5, 3), vz: Math.sin(ang) * sp, life: 0.9, size: 0.12, sizeEnd: 0.05, color: '#bfefff', colorEnd: '#4fc3f7', alpha: 0.9 * ctx.flash, alphaEnd: 0, gravity: 9.8 });
            }
            ring(ctx, { from: 0.2, to: 1.4, life: 0.6, color: '#81d4fa', delay: 0.1 });
            ring(ctx, { from: 0.1, to: 1.0, life: 0.7, color: '#e1f5fe', delay: 0.25 });
          }
          a.setTint('#4fc3f7', seg(t, 0.28, 0.4) * 0.75);
          const melt = ease.in(seg(t, 0.4, 0.8));
          if (t >= 0.28) a.body.scale.set(1 + melt * 0.4, Math.max(0.04, 1 - melt * 0.96), 1 + melt * 0.4);
          a.setOpacity(1 - seg(t, 0.7, 0.82));
          if (t > 0.3 && t < 0.8 && ctx.rand.next() < 0.6) ctx.glow.spawn({ x: ctx.x + ctx.rand.range(-0.25, 0.25), y: ctx.rand.range(0.2, 1.1) * (1 - melt), z: ctx.z + ctx.rand.range(-0.2, 0.2), vy: -0.5, life: 0.3, size: 0.07, color: '#81d4fa', alpha: 0.9 * ctx.flash, alphaEnd: 0, gravity: 6 });
          place(puddle, ctx, 0, 0.015, 0, ease.out(seg(t, 0.35, 0.75)) * (1 - seg(t, 1.25, 1.65)) * 1.15);
          fade(puddle, 0.8);
        },
      };
    },
  },
  {
    id: 'elimFx.sandstorm',
    duration: 2.0,
    sound: play([{ noise: 2500, dur: 1.6, vol: 0.3, q: 0.6, attack: 0.3 }, { noise: 600, slide: 300, dur: 1.4, at: 0.2, vol: 0.2, q: 1 }]),
    create(ctx) {
      const a = ctx.actor;
      const dir = ctx.rand.range(0, Math.PI * 2);
      let acc = 0;
      return {
        update(t, dt) {
          // Erodes from the windward side, grains blowing downwind.
          const k = seg(t, 0.2, 1.4);
          a.setTint('#d7b26a', seg(t, 0, 0.3));
          a.body.scale.set(Math.max(0.02, 1 - k), 1 - k * 0.3, Math.max(0.02, 1 - k * 0.5));
          a.body.position.set(Math.cos(dir) * k * 0.3, 0, Math.sin(dir) * k * 0.3);
          a.setOpacity(k < 0.97 ? 1 : 0);
          stand(ctx);
          acc += dt;
          while (acc > 0.02 && t < 1.7) {
            acc -= 0.02;
            const y = ctx.rand.range(0.05, 1.3) * (1 - k * 0.5);
            ctx.debris.spawn({ kind: 'solid', x: ctx.x + ctx.rand.range(-0.2, 0.2), y, z: ctx.z + ctx.rand.range(-0.15, 0.15), vx: Math.cos(dir) * ctx.rand.range(1.5, 3), vy: ctx.rand.range(-0.2, 0.6), vz: Math.sin(dir) * ctx.rand.range(1.5, 3), sx: 0.04, sy: 0.04, sz: 0.04, color: ctx.rand.pick(['#e8c98a', '#d7b26a', '#b8944f']), life: 0.9, gravity: 1, spin: 4 }, ctx.rand.next);
            if (ctx.rand.next() < 0.3) ctx.smoke.spawn({ x: ctx.x, y, z: ctx.z, vx: Math.cos(dir) * 2, vy: 0.2, vz: Math.sin(dir) * 2, life: 0.8, size: 0.3, sizeEnd: 0.8, color: '#d9c08f', alpha: 0.35, alphaEnd: 0 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.poison_cloud',
    duration: 2.1,
    sound: play([...[0, 0.15, 0.3, 0.5, 0.7, 0.9].map((at, i) => ({ tone: 300 + (i % 3) * 120, slide: 150, dur: 0.1, at, type: 'sine' as const, vol: 0.06 })), { noise: 500, dur: 1.4, vol: 0.2, q: 3, attack: 0.4 }]),
    create(ctx) {
      const a = ctx.actor;
      let acc = 0;
      return {
        update(t, dt) {
          a.setTint('#7cb342', seg(t, 0, 0.6));
          a.body.rotation.z = Math.sin(t * 6) * 0.15 * ctx.motion * (1 - seg(t, 0.8, 1.2));
          const sink = ease.in(seg(t, 0.7, 1.4));
          a.body.rotation.x = -sink * 1.3;
          a.body.position.y = sink * 0.15;
          a.setOpacity(1 - seg(t, 1.1, 1.5));
          acc += dt;
          while (acc > 0.035 && t < 1.8) {
            acc -= 0.035;
            ctx.smoke.spawn({ x: ctx.x + ctx.rand.range(-0.4, 0.4), y: ctx.rand.range(0.1, 1.0), z: ctx.z + ctx.rand.range(-0.4, 0.4), vy: 0.25, vx: ctx.rand.range(-0.2, 0.2), life: 1.2, size: 0.35, sizeEnd: 0.9, color: ctx.rand.pick(['#8bc34a', '#689f38', '#aed581']), alpha: 0.55, alphaEnd: 0, drag: 0.8 });
            if (ctx.rand.next() < 0.35) ctx.glow.spawn({ x: ctx.x + ctx.rand.range(-0.35, 0.35), y: ctx.rand.range(0.1, 1.2), z: ctx.z + ctx.rand.range(-0.35, 0.35), vy: 0.5, life: 0.5, size: 0.08, sizeEnd: 0.14, color: '#ccff90', alpha: 0.7 * ctx.flash, alphaEnd: 0 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.crystal_break',
    duration: 1.9,
    sound: play([...[1319, 1568, 1976, 2349].map((f, i) => ({ tone: f, dur: 0.18, at: i * 0.12, type: 'sine' as const, vol: 0.05 })), { noise: 6000, dur: 0.3, at: 0.75, vol: 0.4, filter: 'highpass' as BiquadFilterType }, { tone: 3136, dur: 0.6, at: 0.78, type: 'triangle', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const spikes = [0, 1, 2, 3, 4, 5, 6].map(() => ctx.prop('crystal'));
      const spots = spikes.map((_, i) => ({ y: 0.2 + (i % 4) * 0.28, ang: i * 2.4, tilt: ctx.rand.range(-0.8, 0.8) }));
      let broke = false;
      return {
        update(t) {
          a.setTint('#b388ff', seg(t, 0.1, 0.7) * 0.7);
          a.setEmissive('#7c4dff', seg(t, 0.2, 0.75) * 0.5 * ctx.flash);
          spikes.forEach((s, i) => {
            const sp = spots[i];
            const g = ease.back(seg(t, 0.05 + i * 0.08, 0.35 + i * 0.08));
            place(s, ctx, Math.cos(sp.ang) * 0.2, sp.y, Math.sin(sp.ang) * 0.16, g * 0.9);
            s.rotation.set(sp.tilt, sp.ang, Math.cos(sp.ang) * 1.2);
            s.visible = !broke;
          });
          if (!broke && t > 0.75) {
            broke = true;
            a.setOpacity(0);
            shatter(ctx, { n: 30, kind: 'glass', colors: ['#b388ff', '#d1c4e9', '#7c4dff'], speed: 2.8, up: 3, size: [0.06, 0.15], life: 1.1, spin: 10 });
            burst(ctx, { y: 0.7, n: 24, speed: 2.4, colors: ['#e1d5ff', '#b388ff'], life: 0.5, size: 0.1, shape: 1 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.earthquake',
    duration: 2.0,
    sound: play([{ noise: 90, dur: 1.4, vol: 0.6, filter: 'lowpass', attack: 0.1 }, { tone: 45, dur: 1.2, type: 'sawtooth', vol: 0.08 }, { noise: 700, dur: 0.3, at: 0.6, vol: 0.3 }]),
    create(ctx) {
      const a = ctx.actor;
      const crack = ctx.prop('fissure');
      const rocks = [0, 1, 2, 3].map(() => ctx.prop('rock'));
      return {
        update(t) {
          const shake = (1 - seg(t, 1.0, 1.4)) * ctx.motion;
          a.root.position.x = ctx.x + Math.sin(t * 60) * 0.04 * shake;
          flail(ctx, t, 0.7);
          const open = ease.out(seg(t, 0.3, 0.7));
          place(crack, ctx, 0, 0.015, 0, open * 1.1);
          crack.rotation.y = 0.7;
          const fall = ease.in(seg(t, 0.6, 1.5));
          a.root.position.y = -fall * 2.6;
          a.body.rotation.z = fall * 0.8;
          a.setOpacity(1 - seg(t, 1.3, 1.5));
          rocks.forEach((r, i) => {
            const k = seg(t, 0.25 + i * 0.05, 1.3);
            place(r, ctx, Math.cos(i * 1.6) * 0.5, Math.sin(k * Math.PI) * 0.9 - (k > 0.5 ? (k - 0.5) * 3 : 0), Math.sin(i * 1.6) * 0.5, k > 0 ? 1 : 0.001);
            r.rotation.set(t * 4 + i, t * 3, 0);
          });
          fade(crack, 1 - seg(t, 1.6, 2.0));
          if (t > 0.3 && t < 1.0 && ctx.rand.next() < 0.5) ctx.smoke.spawn({ x: ctx.x + ctx.rand.range(-0.6, 0.6), y: 0.05, z: ctx.z + ctx.rand.range(-0.3, 0.3), vy: 0.6, life: 0.9, size: 0.3, sizeEnd: 0.8, color: '#8d7b68', alpha: 0.45, alphaEnd: 0 });
        },
      };
    },
  },
  // ───────── Cosmic ─────────
  {
    id: 'elimFx.galaxy_dust',
    duration: 2.2,
    sound: play([{ tone: 220, slide: 330, dur: 1.6, type: 'sine', vol: 0.05, attack: 0.5 }, { tone: 277, slide: 415, dur: 1.6, type: 'sine', vol: 0.04, attack: 0.5 }, { noise: 8000, dur: 1.2, at: 0.3, vol: 0.06, filter: 'highpass' }]),
    create(ctx) {
      const a = ctx.actor;
      let acc = 0;
      return {
        update(t, dt) {
          const k = seg(t, 0.15, 1.3);
          a.setOpacity(1 - k);
          a.setEmissive('#b388ff', k * 0.8 * ctx.flash);
          a.body.rotation.y = t * 1.5 * ctx.motion;
          acc += dt;
          while (acc > 0.012 && t < 1.6) {
            acc -= 0.012;
            const ang = ctx.rand.range(0, Math.PI * 2);
            const arm = Math.floor(ctx.rand.next() * 2) * Math.PI;
            const r = ctx.rand.range(0.05, 0.3);
            ctx.glow.spawn({ x: ctx.x + Math.cos(ang) * r, y: ctx.rand.range(0.2, 1.2), z: ctx.z + Math.sin(ang) * r, vx: Math.cos(arm + t * 3) * 0.6, vy: 0.4, vz: Math.sin(arm + t * 3) * 0.6, life: 1.2, size: 0.06, sizeEnd: 0.02, color: ctx.rand.pick(['#ffffff', '#b388ff', '#82b1ff', '#ff80ab']), alpha: ctx.flash, alphaEnd: 0, attract: 0.5, ax: ctx.x, ay: 1.6, az: ctx.z, swirl: 3 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.meteor_ride',
    duration: 2.2,
    sound: play([{ noise: 400, slide: 2000, dur: 0.8, vol: 0.4, q: 1 }, { tone: 100, slide: 50, dur: 0.4, at: 0.45, type: 'sawtooth', vol: 0.1 }, { noise: 1500, slide: 300, dur: 1.2, at: 0.6, vol: 0.3, q: 1.5 }]),
    create(ctx) {
      const a = ctx.actor;
      const met = ctx.prop('meteor');
      return {
        update(t) {
          // A meteor comes down, the player jumps on, it rockets off into the sky.
          const inn = ease.in(seg(t, 0, 0.45));
          const out = ease.in(seg(t, 0.6, 2.0));
          place(met, ctx, -2 + inn * 2 + out * 3.5, 3 - inn * 2.65 + out * 5, -1.2 + inn * 1.2 - out * 1.5, 1);
          met.rotation.set(t * 4, t * 3, 0);
          glowProp(met, '#ff6d00', 0.3 * ctx.flash);
          if (t > 0.45) {
            a.root.position.set(met.position.x, met.position.y + 0.25, met.position.z);
            a.body.rotation.x = -0.3;
            a.parts.armL.rotation.set(-2.6, 0, -0.6);
            a.parts.armR.rotation.set(-0.5, 0, 1.2);
          }
          a.setOpacity(1 - seg(t, 1.7, 2.0));
          if (t < 2.0) burst(ctx, { y: met.position.y, ox: met.position.x - ctx.x, oz: met.position.z - ctx.z, n: 2, speed: 0.5, colors: ['#ffd600', '#ff6d00', '#ff3d00'], life: 0.5, size: 0.22, sizeEnd: 0.05, spread: 0.12 });
          if (t > 0.44 && t < 0.49) ring(ctx, { from: 0.3, to: 1.6, life: 0.4, color: '#ffb347' });
        },
      };
    },
  },
  {
    id: 'elimFx.star_explosion',
    duration: 1.8,
    // P14.3 story: seeing stars — little stars circle the dizzy victim's head, the victim collapses into one bright
    // spinning star, which explodes into big stars that fly out and fall.
    sound: play([...[0, 0.12, 0.24, 0.36, 0.48].map((at, i) => ({ tone: i % 2 ? 1568 : 1319, dur: 0.08, at, type: 'triangle' as const, vol: 0.025 })), { tone: 523, slide: 1047, dur: 0.15, at: 0.55, type: 'square', vol: 0.05 }, ...[1319, 1568, 2093, 2637].map((f, i) => ({ tone: f, dur: 0.15, at: 0.7 + i * 0.07, type: 'triangle' as const, vol: 0.05 }))]),
    create(ctx) {
      const a = ctx.actor;
      const orbit = [0, 1, 2].map(() => ctx.prop('star'));
      const stars = [0, 1, 2, 3, 4, 5, 6, 7].map(() => ctx.prop('star'));
      const dirs = stars.map((_, i) => ({ ang: (i / 8) * Math.PI * 2, up: ctx.rand.range(1.5, 3), sp: ctx.rand.range(1.2, 2) }));
      let boom = false;
      return {
        update(t) {
          const dizzy = seg(t, 0, 0.2) * (1 - seg(t, 0.55, 0.65));
          a.body.rotation.set(Math.cos(t * 7) * 0.08 * dizzy * ctx.motion, 0, Math.sin(t * 7) * 0.12 * dizzy * ctx.motion);
          a.parts.armL.rotation.set(0.1, 0, -0.25 * dizzy);
          a.parts.armR.rotation.set(-0.1, 0, 0.25 * dizzy);
          orbit.forEach((s, i) => {
            const ang = t * 9 + (i * Math.PI * 2) / 3;
            place(s, ctx, Math.cos(ang) * 0.32, 1.36 + Math.sin(ang * 2) * 0.03, Math.sin(ang) * 0.32, t < 0.6 ? 0.55 * ease.back(seg(t, 0, 0.15)) : 0.001);
            s.rotation.set(0, -ang, t * 6);
          });
          const col = ease.in(seg(t, 0.55, 0.7));
          a.setTint('#fff3a0', seg(t, 0.1, 0.7) * 0.6);
          a.setEmissive('#ffd23f', (0.15 * dizzy + col) * ctx.flash);
          if (t >= 0.55 && t < 0.7) {
            a.body.scale.setScalar(Math.max(0.2, 1 - col * 0.8));
            a.body.rotation.y = col * 9 * ctx.motion;
            a.body.position.y = col * 0.5;
          }
          a.setOpacity(t < 0.7 ? 1 : 0);
          if (!boom && t >= 0.7) {
            boom = true;
            burst(ctx, { y: 0.9, n: 30, speed: 2.5, colors: ['#ffffff', '#fff3a0'], life: 0.4, size: 0.1 });
            ring(ctx, { y: 0.9, from: 0.1, to: 1.3, life: 0.35, color: '#ffd23f', tilt: 0.4 });
          }
          stars.forEach((s, i) => {
            const d = dirs[i];
            const k = Math.max(0, t - 0.7);
            place(s, ctx, Math.cos(d.ang) * d.sp * k, 0.9 + d.up * k - 3 * k * k, Math.sin(d.ang) * d.sp * k, t > 0.7 ? 1.6 * (1 - seg(t, 1.4, 1.78)) : 0.001);
            s.rotation.set(0, 0.45, t * 8 * (i % 2 ? 1 : -1));
          });
          glowProp(stars[0], '#ffd23f', 0.6 * ctx.flash);
        },
      };
    },
  },
  {
    id: 'elimFx.wormhole',
    duration: 1.9,
    sound: play([{ tone: 400, slide: 1600, dur: 0.6, type: 'sine', vol: 0.06 }, { tone: 1600, slide: 60, dur: 0.8, at: 0.6, type: 'sawtooth', vol: 0.05 }, { noise: 1000, slide: 200, dur: 0.8, at: 0.6, vol: 0.2, q: 4 }]),
    create(ctx) {
      const a = ctx.actor;
      const rings = [0, 1, 2, 3].map((i) => ctx.prop('portal', i < 2 ? 'near' : 'far'));
      return {
        update(t) {
          // A tunnel of rings opens in front; the player is stretched and pulled through it.
          rings.forEach((r, i) => {
            const g = ease.out(seg(t, i * 0.08, 0.4 + i * 0.08)) * (1 - ease.in(seg(t, 1.4, 1.85)));
            place(r, ctx, 0, 0.8, 0.5 + i * 0.35, g * (1 - i * 0.15));
            r.rotation.set(Math.PI / 2, 0, t * (3 + i));
            fade(r, i < 2 ? 0.85 : 0.6);
          });
          const pull = ease.in(seg(t, 0.45, 1.3));
          a.root.position.z = ctx.z + pull * 1.7;
          a.root.position.y = pull * 0.2;
          a.body.scale.set(Math.max(0.02, 1 - pull), Math.max(0.02, 1 - pull), 1 + pull * 2);
          a.body.rotation.z = pull * 10 * ctx.motion;
          a.setOpacity(1 - seg(t, 1.15, 1.3));
          if (t > 0.3 && t < 1.4) ctx.glow.spawn({ x: ctx.x + ctx.rand.range(-0.6, 0.6), y: 0.8 + ctx.rand.range(-0.6, 0.6), z: ctx.z, life: 0.5, size: 0.07, color: '#b388ff', alpha: ctx.flash, alphaEnd: 0, attract: 6, ax: ctx.x, ay: 0.8, az: ctx.z + 1.5 });
        },
      };
    },
  },
  {
    id: 'elimFx.moon_gravity',
    duration: 2.3,
    sound: play([{ tone: 330, dur: 0.6, type: 'sine', vol: 0.04 }, { tone: 392, dur: 0.6, at: 0.5, type: 'sine', vol: 0.04 }, { tone: 494, dur: 0.6, at: 1.0, type: 'sine', vol: 0.04 }, { tone: 659, dur: 0.8, at: 1.5, type: 'sine', vol: 0.03 }]),
    create(ctx) {
      const a = ctx.actor;
      const moon = ctx.prop('moon', true);
      return {
        update(t) {
          // Slow-motion float, slowly tumbling, toward a moon that rises behind.
          place(moon, ctx, -0.6, 1.8 + ease.out(seg(t, 0, 0.6)) * 0.3, -1.5, ease.out(seg(t, 0, 0.5)) * 0.8 * (1 - seg(t, 1.9, 2.25)));
          fade(moon, 0.9);
          glowProp(moon, '#fff8e1', 0.25);
          const f = seg(t, 0, 2.1);
          a.root.position.set(ctx.x - f * 0.4, Math.sin(f * Math.PI * 0.5) * 1.6, ctx.z - f * 1.0);
          a.body.rotation.set(f * 2.2 * ctx.motion, f * 1.3, f * 1.7 * ctx.motion);
          const p = a.parts;
          p.armL.rotation.set(-1.4 + Math.sin(t * 2) * 0.3, 0, -0.8);
          p.armR.rotation.set(-1.4 - Math.sin(t * 2) * 0.3, 0, 0.8);
          p.legL.rotation.x = Math.sin(t * 1.5) * 0.4;
          p.legR.rotation.x = -Math.sin(t * 1.5) * 0.4;
          a.setOpacity(1 - seg(t, 1.8, 2.2));
          if (ctx.rand.next() < 0.2) burst(ctx, { y: a.root.position.y + 0.6, ox: a.root.position.x - ctx.x, oz: a.root.position.z - ctx.z, n: 1, speed: 0.1, colors: ['#e0e0e0'], life: 0.8, size: 0.05 });
        },
      };
    },
  },
  {
    id: 'elimFx.solar_flare',
    duration: 1.8,
    sound: play([{ noise: 700, slide: 2400, dur: 0.6, vol: 0.4 }, { tone: 220, slide: 880, dur: 0.6, type: 'sawtooth', vol: 0.06 }, { noise: 200, dur: 0.8, at: 0.55, vol: 0.4, filter: 'lowpass' }]),
    create(ctx) {
      const a = ctx.actor;
      let acc = 0;
      return {
        update(t, dt) {
          // A blazing corona builds around the player, then arcs of plasma loop up and it all erupts.
          const c = seg(t, 0, 0.6);
          a.setTint('#ffcc80', c);
          a.setEmissive('#ff9100', c * 1.4 * ctx.flash);
          a.setOpacity(1 - seg(t, 0.6, 0.8));
          acc += dt;
          while (acc > 0.02 && t < 1.5) {
            acc -= 0.02;
            const ang = ctx.rand.range(0, Math.PI * 2);
            if (t < 0.6) ctx.glow.spawn({ x: ctx.x + Math.cos(ang) * 0.45, y: 0.7 + Math.sin(ang) * 0.6, z: ctx.z, vx: Math.cos(ang) * 0.4, vy: Math.sin(ang) * 0.4, life: 0.35, size: 0.18, sizeEnd: 0.03, color: '#ffe082', colorEnd: '#ff6d00', alpha: ctx.flash, alphaEnd: 0 });
            else {
              const k = (t - 0.6) * 2;
              const side = ctx.rand.sign();
              ctx.glow.spawn({ x: ctx.x + side * Math.sin(Math.min(1, k) * Math.PI) * 0.9, y: 0.2 + Math.sin(Math.min(1, k) * Math.PI * 0.5) * 2.2, z: ctx.z, life: 0.4, size: 0.22, sizeEnd: 0.05, color: '#ffd54f', colorEnd: '#ff3d00', alpha: ctx.flash, alphaEnd: 0 });
            }
          }
          if (t > 0.6 && t < 0.65) {
            ring(ctx, { y: 0.7, from: 0.3, to: 2.2, life: 0.5, color: '#ffb300', width: 0.35 });
            burst(ctx, { y: 0.7, n: 40, speed: 3, colors: ['#ffe082', '#ff9100'], colorEnd: '#ff3d00', life: 0.7, size: 0.16 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.cosmic_portal',
    duration: 2.0,
    sound: play([{ tone: 160, slide: 320, dur: 1.2, type: 'sine', vol: 0.08, attack: 0.3 }, { tone: 240, slide: 480, dur: 1.2, type: 'sine', vol: 0.05, attack: 0.3, detune: 7 }, { noise: 2000, slide: 400, dur: 0.5, at: 1.1, vol: 0.2 }]),
    create(ctx) {
      const a = ctx.actor;
      const portal = ctx.prop('portal');
      return {
        update(t) {
          // A swirling portal opens UNDER the player; they drop through head first.
          const open = ease.back(seg(t, 0, 0.4)) * (1 - ease.in(seg(t, 1.5, 1.95)));
          place(portal, ctx, 0, 0.03, 0, open * 1.1);
          portal.rotation.y = t * 4;
          glowProp(portal, '#7c4dff', 0.5 * ctx.flash);
          const drop = ease.in(seg(t, 0.35, 1.2));
          a.root.position.y = -drop * 1.8;
          a.body.rotation.y = drop * 6 * ctx.motion;
          flail(ctx, t, 1);
          a.setOpacity(1 - seg(t, 1.0, 1.2));
          if (t < 1.5 && ctx.rand.next() < 0.7) {
            const ang = ctx.rand.range(0, Math.PI * 2);
            ctx.glow.spawn({ x: ctx.x + Math.cos(ang) * 0.6, y: 0.05, z: ctx.z + Math.sin(ang) * 0.6, vy: 1.2, life: 0.6, size: 0.08, sizeEnd: 0.02, color: ctx.rand.pick(['#b388ff', '#82b1ff', '#ffffff']), alpha: ctx.flash, alphaEnd: 0, attract: 2, ax: ctx.x, ay: 0.5, az: ctx.z, swirl: 6 });
          }
        },
      };
    },
  },
  // ───────── Funny ─────────
  {
    id: 'elimFx.toilet_flush',
    duration: 2.1,
    sound: play([{ tone: 180, dur: 0.08, type: 'square', vol: 0.06 }, { noise: 900, slide: 200, dur: 1.2, at: 0.25, vol: 0.45, q: 2 }, { tone: 600, slide: 120, dur: 0.9, at: 0.4, type: 'sine', vol: 0.06 }, { tone: 900, slide: 300, dur: 0.12, at: 1.3, type: 'sine', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const loo = ctx.prop('toilet');
      return {
        update(t) {
          place(loo, ctx, 0, 0, -0.05, ease.back(seg(t, 0, 0.25)) * 1.6 * (1 - ease.in(seg(t, 1.7, 2.05))));
          loo.rotation.y = 0.4;
          // Sits in, spins down the drain.
          const sit = ease.out(seg(t, 0.15, 0.35));
          const swirl = ease.in(seg(t, 0.35, 1.3));
          a.root.position.set(ctx.x, 0.55 * sit, ctx.z + 0.05 * sit);
          a.body.scale.setScalar(Math.max(0.02, 1 - swirl));
          a.body.position.y = -swirl * 0.4;
          a.body.rotation.y = swirl * 14 * ctx.motion;
          a.setOpacity(swirl < 0.97 ? 1 : 0);
          flail(ctx, t, 0.6);
          if (t > 0.3 && t < 1.3) ctx.glow.spawn({ x: ctx.x + ctx.rand.range(-0.3, 0.3), y: 0.6, z: ctx.z + 0.15 + ctx.rand.range(-0.2, 0.2), life: 0.4, size: 0.06, color: '#81d4fa', alpha: 0.8 * ctx.flash, alphaEnd: 0, attract: 4, ax: ctx.x, ay: 0.5, az: ctx.z + 0.15, swirl: 10 });
        },
      };
    },
  },
  {
    id: 'elimFx.popcorn_explosion',
    duration: 1.9,
    sound: (ctx) => {
      for (let i = 0; i < 12; i++) play([{ noise: 2500 + ctx.rand.range(-800, 800), dur: 0.04, at: 0.15 + i * 0.06 + ctx.rand.range(0, 0.03), vol: 0.4, q: 3 }])();
    },
    create(ctx) {
      const a = ctx.actor;
      const kernels = Array.from({ length: 12 }, () => ctx.prop('popcorn'));
      const vel = kernels.map(() => ({ vx: ctx.rand.range(-1.5, 1.5), vy: ctx.rand.range(2.5, 4.5), vz: ctx.rand.range(-1.5, 1.5), at: 0.15 + ctx.rand.range(0, 0.7) }));
      return {
        update(t) {
          a.body.position.y = Math.abs(Math.sin(t * 30)) * 0.05 * ctx.motion * (t < 0.6 ? 1 : 0);
          a.setTint('#fff3c4', seg(t, 0.1, 0.6));
          a.body.scale.setScalar(1 - seg(t, 0.4, 0.9));
          a.setOpacity(t < 0.88 ? 1 : 0);
          kernels.forEach((k, i) => {
            const v = vel[i];
            const dt = Math.max(0, t - v.at);
            place(k, ctx, v.vx * dt, 0.7 + v.vy * dt - 4.9 * dt * dt, v.vz * dt, dt > 0 ? 2.2 : 0.001);
            k.rotation.set(dt * 9, dt * 7, 0);
          });
          fade(kernels[0], 1 - seg(t, 1.5, 1.85));
        },
      };
    },
  },
  {
    id: 'elimFx.rocket_launch',
    duration: 2.2,
    sound: play([{ tone: 880, dur: 0.1, type: 'square', vol: 0.05 }, { tone: 880, dur: 0.1, at: 0.25, type: 'square', vol: 0.05 }, { tone: 1320, dur: 0.15, at: 0.5, type: 'square', vol: 0.05 }, { noise: 300, slide: 1600, dur: 1.4, at: 0.6, vol: 0.5, q: 0.8 }]),
    create(ctx) {
      const a = ctx.actor;
      const rocket = ctx.prop('rocket');
      return {
        update(t) {
          const up = Math.max(0, t - 0.6);
          const y = 0.5 * 6 * up * up;
          place(rocket, ctx, 0.05, y, -0.3, ease.back(seg(t, 0, 0.3)) * 1.3);
          rocket.rotation.z = Math.sin(t * 40) * 0.02 * ctx.motion * (t < 0.6 ? 1 : 0);
          a.root.position.set(ctx.x, y + 0.1 * seg(t, 0.2, 0.4), ctx.z);
          a.parts.armL.rotation.set(-2.9, 0, -0.3);
          a.parts.armR.rotation.set(-2.9, 0, 0.3);
          a.setOpacity(1 - seg(t, 1.8, 2.1));
          if (t > 0.55) {
            burst(ctx, { y: y + 0.05, oz: -0.3, n: 3, speed: 0.6, up: -2.5, colors: ['#ffd600', '#ff9100', '#ff3d00'], life: 0.4, size: 0.2, sizeEnd: 0.05, spread: 0.05 });
            if (ctx.rand.next() < 0.5) ctx.smoke.spawn({ x: ctx.x + ctx.rand.range(-0.1, 0.1), y: y, z: ctx.z - 0.3, vy: -1, vx: ctx.rand.range(-0.4, 0.4), life: 1.0, size: 0.3, sizeEnd: 0.9, color: '#cfcfcf', alpha: 0.6, alphaEnd: 0 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.pizza_slice',
    duration: 2.0,
    beat: { dur: 0.3, kind: 'squash', color: '#ffcc66', sparks: ['#ffcc66', '#c62828'] },
    sound: play([{ noise: 1800, dur: 0.12, vol: 0.4, q: 2 }, { tone: 200, slide: 120, dur: 0.2, at: 0.05, type: 'square', vol: 0.06 }, { tone: 660, dur: 0.1, at: 0.9, type: 'triangle', vol: 0.05 }, { tone: 880, dur: 0.15, at: 1.0, type: 'triangle', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const pizza = ctx.prop('pizza');
      return {
        update(t) {
          // Squashed flat like dough, becomes a pizza slice that spins away like a frisbee.
          const sq = ease.out(seg(t, 0, 0.25));
          a.body.scale.set(1 + sq * 0.8, Math.max(0.03, 1 - sq), 1 + sq * 0.8);
          a.setOpacity(t < 0.3 ? 1 : 0);
          const fly = ease.in(seg(t, 0.8, 1.9));
          place(pizza, ctx, fly * 2.5, 0.05 + ease.back(seg(t, 0.25, 0.5)) * 0.1 + fly * 1.6, -fly * 0.8, ease.back(seg(t, 0.25, 0.5)) * 1.5);
          pizza.rotation.y = t > 0.8 ? (t - 0.8) * 18 * ctx.motion : 0;
          pizza.rotation.z = fly * 0.4;
          fade(pizza, 1 - seg(t, 1.7, 1.98));
          if (t > 0.25 && t < 0.3) burst(ctx, { y: 0.1, n: 12, speed: 1.2, up: 1, colors: ['#ffcc66', '#c62828', '#ffffff'], life: 0.5, size: 0.08, gravity: 5, shape: 1 });
        },
      };
    },
  },
  {
    id: 'elimFx.balloon_pop',
    duration: 1.9,
    sound: play([{ noise: 400, slide: 1500, dur: 0.8, vol: 0.18, q: 5 }, { noise: 5000, dur: 0.06, at: 0.85, vol: 0.7 }, { tone: 300, slide: 1500, dur: 0.4, at: 0.9, type: 'sine', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      let popped = false;
      return {
        update(t) {
          // Inflates into a round balloon, floats up, pops into tatters.
          const inf = ease.out(seg(t, 0, 0.6));
          a.body.scale.set(1 + inf * 1.0, 1 + inf * 0.25, 1 + inf * 1.0);
          a.setTint('#ff4f9a', inf * 0.6);
          a.root.position.y = ease.inOut(seg(t, 0.3, 0.85)) * 1.0;
          a.body.rotation.z = Math.sin(t * 5) * 0.15 * ctx.motion;
          flail(ctx, t, 0.3);
          if (!popped && t > 0.85) {
            popped = true;
            a.setOpacity(0);
            shatter(ctx, { n: 20, colors: ['#ff4f9a', '#d81b60', ...ctx.colors], speed: 2.6, up: 1, size: [0.06, 0.12], gravity: 4, life: 1.0, spin: 14 });
            burst(ctx, { y: 1.7, n: 14, speed: 2, colors: ['#ffffff'], life: 0.25, size: 0.1 });
            ring(ctx, { y: 1.7, from: 0.3, to: 1.2, life: 0.25, color: '#ffffff', tilt: 1.57 });
          }
          if (popped && ctx.rand.next() < 0.1) burst(ctx, { y: 1.5, n: 1, speed: 0.2, colors: ['#ffd23f'], life: 0.5, size: 0.08, spread: 0.5 });
        },
      };
    },
  },
  {
    id: 'elimFx.clown_box',
    duration: 2.2,
    sound: play([...[523, 587, 659, 523, 659, 698, 784].map((f, i) => ({ tone: f, dur: 0.1, at: i * 0.1, type: 'triangle' as const, vol: 0.05 })), { tone: 300, slide: 2000, dur: 0.25, at: 0.75, type: 'square', vol: 0.06 }, { tone: 200, slide: 900, dur: 0.6, at: 1.0, type: 'sine', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const box = ctx.prop('jackbox');
      const spring = ctx.prop('spring');
      return {
        update(t) {
          // Ducks into a jack-in-the-box (tune plays), springs out sky-high on a coil.
          place(box, ctx, 0, 0, 0, ease.back(seg(t, 0, 0.25)) * 1.1 * (1 - ease.in(seg(t, 1.8, 2.15))));
          const duck = ease.in(seg(t, 0.1, 0.35));
          const out = Math.max(0, t - 0.75);
          const yOut = out > 0 ? 0.6 + 5 * out - 4 * out * out : 0;
          a.root.position.y = t < 0.75 ? -duck * 1.3 : yOut;
          a.body.scale.setScalar(t < 0.75 ? 1 - duck * 0.3 : 1);
          a.body.rotation.z = out * 6 * ctx.motion;
          flail(ctx, t, out > 0 ? 1 : 0);
          place(spring, ctx, 0, 0.6, 0, out > 0 ? 1 : 0.001);
          spring.scale.y = out > 0 ? Math.min(3, 1 + out * 6) : 0.001;
          a.setOpacity(1 - seg(t, 1.7, 2.0));
          if (t > 0.75 && t < 0.8) burst(ctx, { y: 0.8, n: 20, speed: 2, colors: ['#ffd23f', '#3d8bff', '#e53935'], life: 0.5, size: 0.1, shape: 1 });
        },
      };
    },
  },
  {
    id: 'elimFx.ragdoll_spin',
    duration: 2.0,
    sound: play([{ noise: 400, dur: 0.15, vol: 0.4, filter: 'lowpass' }, { tone: 1200, slide: 400, dur: 1.2, at: 0.1, type: 'sine', vol: 0.05 }, ...[0.55, 0.95].map((at) => ({ noise: 300, dur: 0.1, at, vol: 0.3, filter: 'lowpass' as BiquadFilterType }))]),
    create(ctx) {
      const a = ctx.actor;
      const dir = ctx.rand.range(0, Math.PI * 2);
      return {
        update(t) {
          // Limp, floppy limbs, bounces twice cartwheeling off the edge.
          const f = seg(t, 0, 1.9);
          const b1 = Math.abs(Math.sin(f * Math.PI * 2.2)) * (1 - f) * 1.2;
          a.root.position.set(ctx.x + Math.cos(dir) * f * 2.4, b1 - Math.max(0, f - 0.7) * Math.max(0, f - 0.7) * 12, ctx.z + Math.sin(dir) * f * 2.4);
          a.body.rotation.set(t * 7 * ctx.motion, 0, t * 9 * ctx.motion);
          const p = a.parts;
          p.armL.rotation.set(Math.sin(t * 13) * 1.6, 0, -0.6 + Math.sin(t * 9) * 0.8);
          p.armR.rotation.set(Math.cos(t * 11) * 1.6, 0, 0.6 + Math.cos(t * 10) * 0.8);
          p.legL.rotation.x = Math.sin(t * 12) * 1.2;
          p.legR.rotation.x = Math.cos(t * 14) * 1.2;
          a.setOpacity(1 - seg(t, 1.7, 1.98));
          if (b1 < 0.05 && t > 0.2 && t < 1.2) burst(ctx, { y: 0.05, ox: a.root.position.x - ctx.x, oz: a.root.position.z - ctx.z, n: 3, speed: 0.6, colors: ['#bcaaa4'], life: 0.5, size: 0.2, sizeEnd: 0.5, pool: 'smoke', alpha: 0.5 });
        },
      };
    },
  },
  // ───────── Digital ─────────
  {
    id: 'elimFx.matrix_dissolve',
    duration: 2.1,
    sound: (ctx) => {
      for (let i = 0; i < 14; i++) play([{ tone: ctx.rand.pick([880, 1175, 1568, 1760]), dur: 0.04, at: i * 0.09, type: 'square', vol: 0.025 }])();
    },
    create(ctx) {
      const a = ctx.actor;
      const digits = Array.from({ length: 10 }, (_, i) => ctx.prop(i % 2 ? 'digit1' : 'digit0'));
      const cols = digits.map(() => ({ x: ctx.rand.range(-0.35, 0.35), z: ctx.rand.range(-0.2, 0.3), sp: ctx.rand.range(1.2, 2.4), d: ctx.rand.range(0, 0.6) }));
      return {
        update(t) {
          a.setTint('#00e676', seg(t, 0, 0.5) * 0.85);
          a.setEmissive('#00c853', seg(t, 0.1, 0.6) * 0.8 * ctx.flash);
          // Dissolves top-down into green code rain.
          const k = seg(t, 0.4, 1.4);
          a.body.scale.y = Math.max(0.01, 1 - k);
          a.setOpacity(k < 0.97 ? 1 - k * 0.3 : 0);
          digits.forEach((d, i) => {
            const c = cols[i];
            const tt = Math.max(0, t - 0.3 - c.d);
            place(d, ctx, c.x, 2.0 - ((tt * c.sp) % 2.2), c.z, tt > 0 && t < 1.9 ? 1 : 0.001);
            d.rotation.y = 0.45;
          });
          glowProp(digits[0], '#00e676', 0.9 * ctx.flash);
          if (t > 0.4 && t < 1.6) ctx.glow.spawn({ x: ctx.x + ctx.rand.range(-0.25, 0.25), y: 1.3 * (1 - k), z: ctx.z + ctx.rand.range(-0.15, 0.15), vy: -2.2, life: 0.6, size: 0.06, color: '#69f0ae', alpha: ctx.flash, alphaEnd: 0, shape: 1 });
        },
      };
    },
  },
  {
    id: 'elimFx.blue_screen',
    duration: 2.1,
    sound: play([{ tone: 523, dur: 0.15, type: 'square', vol: 0.06 }, { tone: 392, dur: 0.15, at: 0.15, type: 'square', vol: 0.06 }, { tone: 262, dur: 0.4, at: 0.3, type: 'square', vol: 0.06 }, { noise: 60, dur: 0.5, at: 1.3, vol: 0.3, filter: 'lowpass' }]),
    create(ctx) {
      const a = ctx.actor;
      const bsod = ctx.prop('bsod', true);
      return {
        update(t) {
          // Freezes mid-pose, a blue error panel slams in front, everything crashes down.
          a.setTint('#1565c0', seg(t, 0.15, 0.35) * 0.5);
          const pop = ease.back(seg(t, 0.15, 0.45));
          place(bsod, ctx, 0, 0.5 + pop * 0.3, 0.35, pop * 1.1);
          bsod.rotation.y = 0.4;
          glowProp(bsod, '#1e88e5', 0.4 * ctx.flash);
          const crash = ease.in(seg(t, 1.2, 1.9));
          bsod.position.y -= crash * 3;
          bsod.rotation.x = -crash * 1.5;
          a.root.position.y = -crash * 3;
          a.setOpacity(1 - seg(t, 1.6, 1.9));
          fade(bsod, 1 - seg(t, 1.7, 2.0));
        },
      };
    },
  },
  {
    id: 'elimFx.hologram_fade',
    duration: 2.0,
    sound: play([{ tone: 1000, dur: 1.5, type: 'sine', vol: 0.03, detune: 25 }, { tone: 1006, dur: 1.5, type: 'sine', vol: 0.03 }, { noise: 4000, dur: 0.4, at: 1.3, vol: 0.1, filter: 'highpass' }]),
    create(ctx) {
      const a = ctx.actor;
      return {
        update(t) {
          // Turns into a flickering cyan hologram with scan lines, then fades from the top.
          a.setTint('#4dd0e1', seg(t, 0, 0.3));
          a.setEmissive('#00e5ff', 0.7 * ctx.flash);
          const flick = Math.sin(t * 50) > 0.7 ? 0.3 : 0.65;
          a.setOpacity(flick * (1 - seg(t, 1.2, 1.7)));
          a.body.position.x = Math.sin(t * 90) > 0.95 ? 0.05 * ctx.motion : 0;
          a.body.rotation.y = t * 0.8;
          stand(ctx);
          if (t < 1.6) {
            const y = (t * 1.6) % 1.4;
            for (let i = 0; i < 3; i++) ctx.glow.spawn({ x: ctx.x + (i - 1) * 0.18, y, z: ctx.z + 0.18, life: 0.1, size: 0.12, color: '#84ffff', alpha: 0.6 * ctx.flash, alphaEnd: 0, shape: 1 });
            ctx.glow.spawn({ x: ctx.x + ctx.rand.range(-0.3, 0.3), y: 0.02, z: ctx.z + ctx.rand.range(-0.3, 0.3), vy: 0.8, life: 0.6, size: 0.05, color: '#00e5ff', alpha: ctx.flash, alphaEnd: 0 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.system_shutdown',
    duration: 1.8,
    sound: play([{ tone: 880, slide: 55, dur: 0.6, type: 'sawtooth', vol: 0.06 }, { noise: 8000, dur: 0.05, at: 0.6, vol: 0.3, filter: 'highpass' }]),
    create(ctx) {
      const a = ctx.actor;
      const tv = ctx.prop('tv', true);
      return {
        update(t) {
          // Old-TV switch-off: squeezed to a bright horizontal line, then a dot, then dark.
          place(tv, ctx, 0, 0.1, -0.1, ease.back(seg(t, 0, 0.2)) * 1.5 * (1 - ease.in(seg(t, 1.3, 1.7))));
          tv.rotation.y = 0.4;
          fade(tv, 0.35);
          const sq = ease.in(seg(t, 0.2, 0.55));
          const dot = ease.in(seg(t, 0.55, 0.75));
          a.root.position.y = sq * 0.5;
          a.body.scale.set(Math.max(0.01, 1 - dot * 0.99) * (1 + sq * 0.5), Math.max(0.01, 1 - sq * 0.99), 1);
          a.setTint('#ffffff', sq);
          a.setEmissive('#ffffff', sq * 2 * ctx.flash);
          a.setOpacity(t < 0.78 ? 1 : 0);
          if (t > 0.75 && t < 0.8) burst(ctx, { y: 0.9, n: 8, speed: 0.5, colors: ['#ffffff'], life: 0.3, size: 0.1 });
        },
      };
    },
  },
  {
    id: 'elimFx.digital_virus',
    duration: 2.1,
    sound: (ctx) => {
      for (let i = 0; i < 8; i++) play([{ tone: 220 + i * 40, slide: 100, dur: 0.12, at: 0.1 + i * 0.15, type: 'square', vol: 0.04 }, { noise: 3000, dur: 0.04, at: 0.12 + i * 0.15, vol: 0.2, q: 6 }])();
      void ctx;
    },
    create(ctx) {
      const a = ctx.actor;
      const vir = Array.from({ length: 6 }, () => ctx.prop('virus'));
      const orbit = vir.map((_, i) => ({ ang: (i / 6) * Math.PI * 2, y: 0.3 + (i % 3) * 0.4 }));
      let eaten = 0;
      return {
        update(t) {
          // Green virus blobs swarm in and eat the player cube by cube.
          vir.forEach((v, i) => {
            const o = orbit[i];
            const inn = ease.out(seg(t, 0, 0.5));
            const r = 1.2 - inn * 0.9;
            place(v, ctx, Math.cos(o.ang + t * 3) * r, o.y + Math.sin(t * 6 + i) * 0.05, Math.sin(o.ang + t * 3) * r, (1 - seg(t, 1.6, 2.0)) * 1.3);
            v.rotation.z = t * 4;
          });
          const k = seg(t, 0.5, 1.5);
          a.setTint('#76ff03', k * 0.5);
          a.body.scale.set(Math.max(0.02, 1 - k), Math.max(0.02, 1 - k * 0.7), Math.max(0.02, 1 - k));
          a.setOpacity(k < 0.97 ? 1 : 0);
          while (eaten < Math.floor(k * 16)) {
            eaten++;
            ctx.debris.spawn({ kind: 'solid', x: ctx.x + ctx.rand.range(-0.2, 0.2), y: ctx.rand.range(0.1, 1.2), z: ctx.z + ctx.rand.range(-0.14, 0.14), vx: 0, vy: 0.4, vz: 0, sx: 0.09, sy: 0.09, sz: 0.09, color: ctx.rand.pick(ctx.colors), life: 0.6, gravity: 0, spin: 3, attract: 4, ax: ctx.x + Math.cos(t * 3) * 0.3, ay: 0.7, az: ctx.z + Math.sin(t * 3) * 0.3 }, ctx.rand.next);
          }
        },
      };
    },
  },
  {
    id: 'elimFx.data_corruption',
    duration: 1.9,
    beat: { dur: 0.35, kind: 'glitch', color: '#ff4081', sparks: ['#ff4081', '#4fc3ff'] },
    sound: (ctx) => {
      for (let i = 0; i < 10; i++) play([{ noise: ctx.rand.range(300, 5000), dur: ctx.rand.range(0.03, 0.08), at: i * 0.11, vol: 0.3, q: 10 }])();
      play([{ tone: 70, dur: 0.4, at: 1.1, type: 'square', vol: 0.06 }])();
    },
    create(ctx) {
      const a = ctx.actor;
      const strips = [0.2, 0.45, 0.7, 0.95, 1.2].map((y, i) => ({ y, dir: i % 2 ? 1 : -1, m: ctx.prop('toy_block') }));
      return {
        update(t) {
          // The body splits into horizontal slices that slide apart and glitch colours, then blink out.
          a.setOpacity(t < 0.15 ? 1 : 0);
          const k = seg(t, 0.1, 1.2);
          strips.forEach((s, i) => {
            const off = s.dir * ease.inOut(k) * (0.3 + i * 0.15) + (ctx.rand.next() < 0.1 ? 0.1 : 0) * ctx.motion;
            place(s.m, ctx, off, s.y, 0, 1);
            s.m.scale.set(2.3, 1.2, 1.4);
            s.m.visible = t > 0.12 && t < 1.25 && !(t > 1.0 && Math.sin(t * 60) > 0);
          });
          glowProp(strips[0].m, Math.sin(t * 20) > 0 ? '#ff2bd6' : '#00e5ff', 0.6 * ctx.flash);
          if (t > 1.2 && t < 1.25) burst(ctx, { y: 0.7, n: 20, speed: 1.6, colors: ['#ff2bd6', '#00e5ff', '#ffffff'], life: 0.4, size: 0.08, shape: 1 });
        },
      };
    },
  },
  {
    id: 'elimFx.bit_explosion',
    duration: 1.9,
    beat: { dur: 0.35, kind: 'glitch', color: '#3ddc84', sparks: ['#3ddc84', '#b9f6ca'] },
    sound: play([{ tone: 60, dur: 0.2, type: 'square', vol: 0.1 }, ...[1047, 1319, 1568, 2093, 1568, 2093].map((f, i) => ({ tone: f, dur: 0.05, at: 0.1 + i * 0.06, type: 'square' as const, vol: 0.04 }))]),
    create(ctx) {
      const a = ctx.actor;
      const bits = Array.from({ length: 14 }, (_, i) => ctx.prop(i % 2 ? 'digit1' : 'digit0'));
      const vel = bits.map(() => ({ ang: ctx.rand.range(0, Math.PI * 2), sp: ctx.rand.range(1.5, 3), up: ctx.rand.range(1.5, 4) }));
      return {
        update(t) {
          a.setOpacity(t < 0.1 ? 1 : 0);
          bits.forEach((b, i) => {
            const v = vel[i];
            const dt = Math.max(0, t - 0.1);
            place(b, ctx, Math.cos(v.ang) * v.sp * dt, 0.7 + v.up * dt - 3 * dt * dt, Math.sin(v.ang) * v.sp * dt, dt > 0 ? 1.4 * (1 - seg(t, 1.4, 1.85)) : 0.001);
            b.rotation.set(0, 0.45 + dt * 4, dt * 6);
          });
          glowProp(bits[0], '#3ddc84', 0.7 * ctx.flash);
          if (t > 0.1 && t < 0.15) {
            ring(ctx, { y: 0.7, from: 0.2, to: 1.4, life: 0.35, color: '#3ddc84', tilt: 1.57 });
            burst(ctx, { y: 0.7, n: 24, speed: 2.4, colors: ['#69f0ae', '#ffffff'], life: 0.4, size: 0.08, shape: 1 });
          }
        },
      };
    },
  },
];
