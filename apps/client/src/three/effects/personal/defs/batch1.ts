import type { PersonalFxDef } from '../PersonalEffectManager';
import { burst, ease, fade, flail, glowProp, place, play, ring, seg, shatter, stand } from '../kit';

/**
 * Personal elimination effects — P4 batch 1 (Elemental / Cosmic / Funny / Digital, 3 each).
 * Each has its own timeline, motion, particles and procedural sound. t = seconds since the confirmed
 * elimination; the actor is a copy of the player's character that the effect may transform freely.
 */
export const BATCH1: PersonalFxDef[] = [
  // ───────── Elemental ─────────
  {
    id: 'elimFx.fire_soul',
    duration: 2.0,
    sound: play([{ noise: 500, slide: 1800, dur: 0.9, vol: 0.35, q: 0.8 }, { tone: 180, slide: 720, dur: 1.1, at: 0.4, type: 'sawtooth', vol: 0.08 }, { noise: 2400, dur: 0.5, at: 0.7, vol: 0.2, filter: 'highpass' }]),
    create(ctx) {
      const a = ctx.actor;
      let acc = 0;
      return {
        update(t, dt) {
          const burn = seg(t, 0, 0.7);
          a.setEmissive('#ff6d00', (0.4 + Math.sin(t * 30) * 0.25) * (1 - seg(t, 0.9, 1.3)) * ctx.flash + burn * 0.6);
          a.setTint('#2a1408', seg(t, 0.5, 1.0));
          a.setOpacity(1 - seg(t, 0.9, 1.4));
          a.body.position.y = Math.sin(t * 40) * 0.01 * ctx.motion;
          acc += dt;
          while (acc > 0.025 && t < 1.6) {
            acc -= 0.025;
            // Flame body (alpha-blended so it stays orange on a bright sky) + additive sparks.
            burst(ctx, { y: 0.2 + ctx.rand.next() * 1.0, n: 2, speed: 0.4, up: 1.6 + t, colors: ['#ff9100', '#ff6d00', '#ff3d00'], colorEnd: '#4a1000', life: 0.6, size: 0.26, sizeEnd: 0.04, drag: 1.5, spread: 0.18, pool: 'smoke', alpha: 0.95 });
            burst(ctx, { y: 0.3 + ctx.rand.next() * 1.0, n: 1, speed: 0.6, up: 2 + t, colors: ['#ffd600', '#fff3c4'], life: 0.5, size: 0.07, sizeEnd: 0.01, spread: 0.2 });
          }
          if (t > 0.9 && t < 1.8) {
            const k = (t - 0.9) / 0.9;
            const ang = t * 7;
            ctx.smoke.spawn({ x: ctx.x + Math.cos(ang) * 0.25 * (1 - k), y: 1.0 + k * 2.2, z: ctx.z + Math.sin(ang) * 0.25 * (1 - k), vy: 0.6, life: 0.5, size: 0.4 * (1 - k * 0.5), sizeEnd: 0.05, color: '#ffb300', colorEnd: '#ff3d00', alpha: 0.9, alphaEnd: 0 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.ice_shatter',
    duration: 1.8,
    sound: play([{ tone: 1760, slide: 2400, dur: 0.5, type: 'sine', vol: 0.08 }, { tone: 2637, dur: 0.4, at: 0.15, type: 'sine', vol: 0.05 }, { noise: 4500, dur: 0.35, at: 0.55, vol: 0.45, filter: 'highpass' }, { noise: 900, dur: 0.6, at: 0.6, vol: 0.2 }]),
    create(ctx) {
      const a = ctx.actor;
      const ice = ctx.prop('ice', true);
      let broke = false;
      return {
        update(t) {
          const f = ease.out(seg(t, 0, 0.45));
          a.setTint('#8fd8ff', f * 0.85);
          a.setEmissive('#bfefff', f * 0.25);
          place(ice, ctx, 0, 0, 0, 1);
          ice.scale.set(1, Math.max(0.001, f), 1);
          fade(ice, 0.45 * f);
          glowProp(ice, '#bfefff', 0.4 * f);
          if (t > 0.3 && t < 0.55) a.body.position.x = Math.sin(t * 90) * 0.012 * ctx.motion;
          if (t >= 0.55 && !broke) {
            broke = true;
            a.setOpacity(0);
            ice.visible = false;
            shatter(ctx, { n: 34, kind: 'glass', colors: ['#d9f3ff', '#9fdcff', '#ffffff'], speed: 2.4, up: 3, size: [0.06, 0.16], life: 1.2 });
            shatter(ctx, { n: 14, speed: 1.6, up: 2, size: [0.05, 0.1], life: 1.0 });
            burst(ctx, { y: 0.7, n: 26, speed: 2, colors: ['#ffffff', '#cdefff'], life: 0.6, size: 0.12, gravity: 2, shape: 1 });
            ring(ctx, { from: 0.2, to: 1.4, life: 0.45, color: '#cdefff' });
            burst(ctx, { y: 0.3, n: 10, speed: 0.6, colors: ['#eaf7ff'], life: 1.1, size: 0.5, sizeEnd: 1.1, pool: 'smoke', alpha: 0.5 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.tornado',
    duration: 2.1,
    sound: play([{ noise: 380, slide: 950, dur: 1.8, vol: 0.4, q: 2.5, attack: 0.25 }, { noise: 1400, slide: 600, dur: 1.4, at: 0.4, vol: 0.12, q: 4 }]),
    create(ctx) {
      const a = ctx.actor;
      let spin = 0;
      let acc = 0;
      return {
        update(t, dt) {
          const k = ease.in(seg(t, 0.1, 1.9));
          spin += dt * (4 + t * 22) * ctx.motion;
          a.body.rotation.y = spin;
          a.root.position.set(ctx.x + Math.cos(spin * 0.5) * 0.3 * k, k * 3.4, ctx.z + Math.sin(spin * 0.5) * 0.3 * k);
          a.body.scale.setScalar(Math.max(0.05, 1 - k * 0.7));
          a.setOpacity(1 - seg(t, 1.6, 2.0));
          flail(ctx, t, 0.6);
          acc += dt;
          while (acc > 0.03 && t < 1.8) {
            acc -= 0.03;
            const ang = ctx.rand.range(0, Math.PI * 2);
            const h = ctx.rand.range(0, 2.6);
            const rad = 0.25 + h * 0.3;
            ctx.smoke.spawn({ x: ctx.x + Math.cos(ang) * rad, y: h, z: ctx.z + Math.sin(ang) * rad, vy: 0.8, life: 0.9, size: 0.25 + h * 0.15, sizeEnd: 0.6, color: '#b8b2a6', alpha: 0.45, alphaEnd: 0, attract: 1, ax: ctx.x, ay: h, az: ctx.z, swirl: 7 });
          }
          if (t < 0.2) shatter(ctx, { n: 1, colors: ['#6fbf4a', '#8d6e63'], speed: 0.5, up: 2, size: [0.04, 0.08], gravity: -1, attract: 2, swirl: 6, ay: 2, life: 1.6 });
        },
      };
    },
  },
  // ───────── Cosmic ─────────
  {
    id: 'elimFx.black_hole',
    duration: 1.9,
    // P14.3 story: a black hole tears open next to the victim; bits of the block and the victim's feet are dragged
    // in first — the victim spirals around the rim (tilted toward it, stretching), is swallowed, and the hole snaps
    // shut with a flash.
    sound: play([{ tone: 90, slide: 28, dur: 1.3, type: 'sawtooth', vol: 0.12 }, { noise: 220, slide: 60, dur: 1.2, vol: 0.4, q: 1.5 }, { tone: 1400, slide: 80, dur: 0.45, at: 1.05, type: 'sine', vol: 0.05 }, { noise: 600, dur: 0.12, at: 1.38, vol: 0.35 }, { tone: 220, slide: 880, dur: 0.15, at: 1.4, type: 'sine', vol: 0.04 }]),
    create(ctx) {
      const a = ctx.actor;
      const hole = ctx.prop('hole');
      const ha = ctx.rand.range(0, Math.PI * 2);
      const hx = Math.cos(ha) * 0.34;
      const hz = Math.sin(ha) * 0.34;
      let spin = 0;
      let closed = false;
      return {
        update(t, dt) {
          const open = ease.back(seg(t, 0, 0.3)) * (1 - ease.in(seg(t, 1.3, 1.45)));
          place(hole, ctx, hx, 0.03, hz, Math.max(0.001, open * 1.15));
          hole.rotation.y = -t * 2;
          const pull = ease.in(seg(t, 0.25, 1.2));
          spin += dt * (1 + pull * 14) * ctx.motion;
          // Spiral: from the victim's spot (radius 0.34 around the hole) down to the centre.
          const r = 0.34 * (1 - pull);
          const ang = ha + Math.PI + spin;
          a.root.position.set(ctx.x + hx + Math.cos(ang) * r, 0, ctx.z + hz + Math.sin(ang) * r);
          // Tilt toward the hole, stretch thin and tall, then sink into it.
          const toX = -Math.cos(ang);
          const toZ = -Math.sin(ang);
          const tilt = 0.25 + pull * 0.5;
          a.body.rotation.set(toZ * tilt * ctx.motion, spin * 0.6, -toX * tilt * ctx.motion);
          a.body.scale.set(Math.max(0.05, 1 - pull * 0.85), 1 + pull * 0.8, Math.max(0.05, 1 - pull * 0.85));
          a.body.position.y = -ease.in(seg(t, 0.85, 1.25)) * 1.5;
          a.setTint('#4b2a6b', pull);
          a.setEmissive('#7c4dff', pull * 0.4 * ctx.flash);
          a.setOpacity(1 - seg(t, 1.12, 1.27));
          flail(ctx, t, 1 - pull * 0.6);
          if (t > 0.2 && t < 1.2) {
            for (let i = 0; i < 2; i++) {
              const ga = ctx.rand.range(0, Math.PI * 2);
              const gr = ctx.rand.range(0.8, 1.6);
              ctx.glow.spawn({ x: ctx.x + hx + Math.cos(ga) * gr, y: ctx.rand.range(0.05, 0.9), z: ctx.z + hz + Math.sin(ga) * gr, life: 0.6, size: 0.09, sizeEnd: 0.02, color: '#ffb36b', colorEnd: '#7c4dff', alpha: ctx.flash, alphaEnd: 0, attract: 9, ax: ctx.x + hx, ay: 0, az: ctx.z + hz, swirl: 8 });
            }
            if (ctx.rand.next() < 0.25) {
              const da = ctx.rand.range(0, Math.PI * 2);
              ctx.debris.spawn({ kind: 'solid', x: ctx.x + hx + Math.cos(da) * 0.5, y: 0.04, z: ctx.z + hz + Math.sin(da) * 0.5, vx: 0, vy: 0.6, vz: 0, sx: 0.07, sy: 0.07, sz: 0.07, color: ctx.rand.pick(['#6d4c41', '#7cb342', '#8d6e63']), life: 0.7, gravity: 0, spin: 9, attract: 7, ax: ctx.x + hx, ay: 0, az: ctx.z + hz, swirl: 6, shrink: true }, ctx.rand.next);
            }
          }
          if (!closed && t >= 1.38) {
            closed = true;
            burst(ctx, { y: 0.1, ox: hx, oz: hz, n: 22, speed: 2.4, up: 0.6, colors: ['#ffffff', '#e1d5ff', '#b388ff'], life: 0.35, size: 0.1 });
            ctx.rings.spawn({ x: ctx.x + hx, y: 0.05, z: ctx.z + hz, from: 0.05, to: 1.3, life: 0.4, color: '#b388ff', width: 0.25, opacity: 0.9 * ctx.flash });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.alien_abduction',
    duration: 2.3,
    sound: play([{ tone: 620, slide: 880, dur: 0.5, type: 'sine', vol: 0.08 }, { tone: 880, slide: 600, dur: 0.5, at: 0.5, type: 'sine', vol: 0.08 }, { tone: 600, slide: 1300, dur: 0.6, at: 1.0, type: 'sine', vol: 0.08 }, { tone: 200, slide: 2600, dur: 0.5, at: 1.7, type: 'square', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const ufo = ctx.prop('ufo', true);
      const beam = ctx.prop('beam', true);
      return {
        update(t) {
          const arrive = ease.out(seg(t, 0, 0.5));
          const leave = ease.in(seg(t, 1.7, 2.2));
          place(ufo, ctx, leave * 4, 3.8 - arrive * 1.75 + leave * 3, -leave * 1.5, 0.85);
          ufo.rotation.y = t * 3;
          const on = seg(t, 0.45, 0.6) * (1 - seg(t, 1.5, 1.7));
          place(beam, ctx, 0, 0, 0, 1);
          beam.scale.set(1, Math.max(0.001, on), 1);
          fade(beam, 0.3 * on);
          glowProp(beam, '#7cf2c6', 0.8 * ctx.flash);
          const lift = ease.inOut(seg(t, 0.6, 1.55));
          a.root.position.y = lift * 1.5;
          a.body.rotation.y = lift * 6 * ctx.motion;
          a.body.scale.setScalar(Math.max(0.05, 1 - lift * 0.6));
          a.setEmissive('#7cf2c6', on * 0.4 * ctx.flash);
          a.setOpacity(1 - seg(t, 1.45, 1.6));
          flail(ctx, t, 0.5);
          if (on > 0.5) burst(ctx, { y: 0.2 + lift * 1.5, n: 1, speed: 0.2, up: 1.2, colors: ['#b8ffe9', '#ffffff'], life: 0.6, size: 0.08, spread: 0.35 });
        },
      };
    },
  },
  {
    id: 'elimFx.supernova',
    duration: 1.8,
    sound: play([{ tone: 160, slide: 1300, dur: 0.55, type: 'sawtooth', vol: 0.08 }, { noise: 120, dur: 0.9, at: 0.55, vol: 0.6, filter: 'lowpass' }, { noise: 3000, slide: 400, dur: 0.8, at: 0.56, vol: 0.25 }]),
    create(ctx) {
      const a = ctx.actor;
      let boom = false;
      return {
        update(t) {
          const c = ease.in(seg(t, 0, 0.55));
          a.body.scale.setScalar(1 - c * 0.55);
          a.body.position.y = c * 0.4;
          a.setEmissive('#fff6c0', (0.3 + c * 2 + Math.sin(t * 50) * 0.3 * c) * ctx.flash);
          a.setTint('#ffffff', c);
          if (!boom && t >= 0.55) {
            boom = true;
            a.setOpacity(0);
            burst(ctx, { y: 0.8, n: 70, speed: 4, colors: ['#ffffff', '#fff3a0', '#ffb347'], colorEnd: '#7c4dff', life: 0.9, size: 0.2, drag: 2 });
            burst(ctx, { y: 0.8, n: 20, speed: 1.2, colors: ['#ffd9a0'], life: 1.3, size: 0.8, sizeEnd: 0.1, drag: 3 });
            ring(ctx, { y: 0.8, from: 0.2, to: 2.4, life: 0.6, color: '#fff3a0', width: 0.4, tilt: 0.0 });
            ring(ctx, { y: 0.8, from: 0.2, to: 1.8, life: 0.8, color: '#b388ff', width: 0.3, tilt: 1.2, delay: 0.08 });
            ring(ctx, { from: 0.4, to: 2.0, life: 0.6, color: '#ffb347' });
          }
          if (boom && t < 1.6) burst(ctx, { y: 0.8, n: 1, speed: 0.6, colors: ['#b388ff', '#ff8a3d'], life: 0.9, size: 0.06, spread: 0.8 });
        },
      };
    },
  },
  // ───────── Funny ─────────
  {
    id: 'elimFx.banana_slip',
    duration: 2.0,
    sound: play([{ tone: 1100, slide: 260, dur: 0.22, type: 'square', vol: 0.06 }, { tone: 140, dur: 0.12, at: 0.55, type: 'square', vol: 0.12 }, { tone: 1500, slide: 300, dur: 0.9, at: 0.9, type: 'sine', vol: 0.07 }]),
    create(ctx) {
      const a = ctx.actor;
      const peel = ctx.prop('banana');
      return {
        update(t) {
          place(peel, ctx, 0.05, 0.01, 0.12, 1);
          peel.position.z = ctx.z + 0.12 + ease.out(seg(t, 0.05, 0.5)) * 0.9;
          peel.rotation.y = t * 8 * ctx.motion;
          // Feet fly up, flat on the back, one bounce, then slide off the block.
          const slip = ease.out(seg(t, 0, 0.35));
          a.body.rotation.x = -slip * 1.45;
          a.body.position.y = slip * 0.25 + Math.max(0, Math.sin(seg(t, 0.35, 0.75) * Math.PI)) * 0.35 * ctx.motion;
          const p = a.parts;
          p.legL.rotation.x = -1.2 * slip + Math.sin(t * 20) * 0.3;
          p.legR.rotation.x = -0.9 * slip - Math.sin(t * 20) * 0.3;
          p.armL.rotation.set(-2.2 * slip, 0, -0.9);
          p.armR.rotation.set(-2.2 * slip, 0, 0.9);
          const off = ease.in(seg(t, 0.8, 1.9));
          a.root.position.z = ctx.z - off * 1.6;
          a.root.position.y = -off * off * 6;
          a.body.rotation.z = off * 4 * ctx.motion;
          fade(peel, 1 - seg(t, 1.6, 1.95));
          if (t > 0.5 && t < 0.56) burst(ctx, { y: 0.2, n: 8, speed: 1, colors: ['#ffffff', '#ffe135'], life: 0.4, size: 0.1, shape: 1 });
        },
      };
    },
  },
  {
    id: 'elimFx.chicken_escape',
    duration: 2.2,
    // P14.3 story: feathers sprout, the victim flaps its arms and bobs its head like a hen ("bawk!"), POOF — a big
    // chicken stands there, panics, zig-zags across the block and tumbles off the edge.
    sound: (ctx) => {
      play([{ tone: 760, slide: 520, dur: 0.09, at: 0.06, type: 'square', vol: 0.045 }, { tone: 820, slide: 560, dur: 0.09, at: 0.26, type: 'square', vol: 0.045 }, { noise: 900, dur: 0.25, at: 0.45, vol: 0.4 }])();
      for (let i = 0; i < 5; i++) play([{ tone: 700 + ctx.rand.range(-80, 180), slide: 520, dur: 0.09, at: 0.6 + i * 0.22, type: 'square', vol: 0.05 }])();
    },
    create(ctx) {
      const a = ctx.actor;
      const chick = ctx.prop('chicken');
      const dir = ctx.rand.range(0, Math.PI * 2);
      let poof = false;
      return {
        update(t) {
          const fea = seg(t, 0, 0.4);
          if (t < 0.45) {
            a.setTint('#ffffff', fea * 0.75);
            const flap = Math.sin(t * 30) * 0.5 * ctx.motion;
            a.parts.armL.rotation.set(0, 0, -0.7 - flap);
            a.parts.armR.rotation.set(0, 0, 0.7 + flap);
            a.body.rotation.x = Math.max(0, Math.sin(t * 14)) * 0.14 * ctx.motion;
            if (ctx.rand.next() < 0.4) burst(ctx, { y: ctx.rand.range(0.4, 1.2), n: 1, speed: 0.4, up: 0.3, colors: ['#ffffff', '#fafafa'], life: 0.6, size: 0.07, gravity: 0.6, spread: 0.3 });
          }
          if (!poof && t >= 0.45) {
            poof = true;
            a.setOpacity(0);
            burst(ctx, { y: 0.6, n: 18, speed: 1.4, colors: ['#ffffff', '#e0e0e0'], life: 0.6, size: 0.35, sizeEnd: 0.6, pool: 'smoke', alpha: 0.8 });
            shatter(ctx, { n: 10, colors: ['#ffffff', '#fafafa'], speed: 1.2, up: 2.5, size: [0.05, 0.08], gravity: 1.2, life: 1.6, spin: 10 });
          }
          const run = seg(t, 0.55, 1.7);
          const zig = Math.sin(run * 18) * 0.25 * ctx.motion;
          const dist = run * 1.9;
          const fall = ease.in(seg(t, 1.55, 2.15));
          const appear = t < 0.45 ? 0.001 : ease.back(seg(t, 0.45, 0.55));
          place(chick, ctx, Math.cos(dir) * dist - Math.sin(dir) * zig, Math.abs(Math.sin(t * 22)) * 0.1 * (t > 0.55 ? 1 : 0) - fall * 6, Math.sin(dir) * dist + Math.cos(dir) * zig, appear * 2.2);
          chick.rotation.y = Math.PI / 2 - dir + Math.cos(run * 18) * 0.5;
          chick.rotation.x = fall * 3;
        },
      };
    },
  },
  {
    id: 'elimFx.rubber_duck',
    duration: 2.0,
    beat: { dur: 0.35, kind: 'squash', color: '#ffd23f', sparks: ['#ffd23f', '#4fc3f7'] },
    sound: play([{ tone: 1300, slide: 900, dur: 0.16, at: 0.32, type: 'square', vol: 0.06 }, { tone: 1250, slide: 850, dur: 0.16, at: 0.75, type: 'square', vol: 0.06 }, { noise: 700, dur: 0.5, at: 1.2, vol: 0.2, q: 3 }]),
    create(ctx) {
      const a = ctx.actor;
      const duck = ctx.prop('duck');
      return {
        update(t) {
          const s = 1 - ease.in(seg(t, 0, 0.3));
          a.body.scale.set(1 + (1 - s) * 0.4, Math.max(0.02, s), 1 + (1 - s) * 0.4);
          a.setOpacity(s > 0.05 ? 1 : 0);
          const pop = ease.elastic(seg(t, 0.28, 0.8));
          const hop = Math.abs(Math.sin(seg(t, 0.3, 1.1) * Math.PI * 2)) * 0.35 * ctx.motion;
          const sink = ease.in(seg(t, 1.2, 1.95));
          place(duck, ctx, 0, hop - sink * 0.9, 0, pop * 1.3);
          duck.rotation.z = Math.sin(t * 9) * 0.2 * (1 - sink);
          fade(duck, 1 - seg(t, 1.6, 1.95));
          if (t > 1.2 && t < 1.25) {
            ring(ctx, { from: 0.2, to: 1.0, life: 0.6, color: '#4fc3f7' });
            ring(ctx, { from: 0.1, to: 0.7, life: 0.7, color: '#81d4fa', delay: 0.15 });
            burst(ctx, { y: 0.1, n: 14, speed: 1.2, up: 2, colors: ['#4fc3f7', '#ffffff'], life: 0.5, size: 0.08, gravity: 6 });
          }
        },
      };
    },
  },
  // ───────── Digital ─────────
  {
    id: 'elimFx.pixel_death',
    duration: 1.8,
    sound: play([523, 440, 349, 262, 196, 131].map((f, i) => ({ tone: f, dur: 0.09, at: 0.1 + i * 0.1, type: 'square' as const, vol: 0.06 }))),
    create(ctx) {
      const a = ctx.actor;
      const rows = 7;
      let done = 0;
      return {
        update(t) {
          a.body.position.x = (Math.round(t * 30) % 2 ? 0.02 : -0.02) * ctx.motion * (t < 0.25 ? 1 : 0);
          // The body dissolves bottom-up into big pixels, row by row.
          const k = seg(t, 0.25, 0.95);
          a.body.scale.y = Math.max(0.01, 1 - k);
          a.body.position.y = k * 1.25;
          a.setOpacity(k < 0.98 ? 1 : 0);
          while (done < Math.floor(k * rows) && done < rows) {
            const y = 0.1 + done * 0.18;
            for (let i = 0; i < ctx.count(5, 2); i++)
              ctx.debris.spawn({ kind: 'solid', x: ctx.x + ctx.rand.range(-0.22, 0.22), y, z: ctx.z + ctx.rand.range(-0.14, 0.14), vx: 0, vy: ctx.rand.range(0.3, 0.9), vz: 0, sx: 0.14, sy: 0.14, sz: 0.14, color: ctx.rand.pick(ctx.colors), life: 1.1, gravity: 4, spin: 0, shrink: true }, ctx.rand.next);
            done++;
          }
        },
      };
    },
  },
  {
    id: 'elimFx.glitch_delete',
    duration: 1.6,
    sound: (ctx) => {
      for (let i = 0; i < 7; i++) play([{ noise: ctx.rand.range(800, 6000), dur: 0.05, at: i * 0.12 + ctx.rand.range(0, 0.05), vol: 0.35, q: 8 }])();
      play([{ tone: 1800, dur: 0.12, at: 1.05, type: 'square', vol: 0.05 }, { tone: 60, dur: 0.25, at: 1.1, type: 'square', vol: 0.08 }])();
    },
    create(ctx) {
      const a = ctx.actor;
      return {
        update(t) {
          const g = t < 1.0;
          const r = ctx.rand;
          if (g) {
            const jump = r.next() < 0.35;
            a.body.position.set(jump ? r.range(-0.18, 0.18) * ctx.motion : 0, jump ? r.range(-0.05, 0.05) : 0, 0);
            a.body.scale.set(jump ? r.range(0.7, 1.5) : 1, 1, 1);
            a.setTint(r.next() < 0.5 ? '#ff2bd6' : '#00e5ff', jump ? 0.7 : 0.15);
            a.setOpacity(r.next() < 0.12 ? 0.2 : 1);
          } else {
            const c = ease.in(seg(t, 1.0, 1.15));
            a.body.scale.set(1 + c * 0.6, Math.max(0.01, 1 - c), 1);
            a.body.position.set(0, 0.6 * c, 0);
            a.setEmissive('#ffffff', c * 2 * ctx.flash);
            a.setOpacity(t > 1.18 ? 0 : 1);
            if (t > 1.15 && t < 1.2) burst(ctx, { y: 0.6, n: 26, speed: 2.2, colors: ['#00e5ff', '#ff2bd6', '#ffffff'], life: 0.5, size: 0.08, shape: 1, spread: 0.02 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.error_404',
    duration: 2.1,
    sound: play([{ tone: 196, dur: 0.22, type: 'square', vol: 0.09 }, { tone: 147, dur: 0.35, at: 0.24, type: 'square', vol: 0.09 }, { noise: 3000, dur: 0.6, at: 0.7, vol: 0.08, filter: 'highpass' }]),
    create(ctx) {
      const a = ctx.actor;
      const sign = ctx.prop('sign404', true);
      return {
        update(t) {
          stand(ctx);
          a.setTint('#9e9e9e', seg(t, 0, 0.2));
          const pop = ease.back(seg(t, 0.15, 0.5));
          place(sign, ctx, 0, 1.5 + Math.sin(t * 4) * 0.03, 0.1, pop * 0.85);
          sign.rotation.y = 0.45;
          const gone = seg(t, 0.7, 1.3);
          a.setOpacity(1 - gone);
          if (t > 0.7 && t < 1.3) {
            const y = 1.3 - gone * 1.3;
            ctx.debris.spawn({ kind: 'solid', x: ctx.x + ctx.rand.range(-0.22, 0.22), y, z: ctx.z + ctx.rand.range(-0.14, 0.14), vx: 0, vy: 0.3, vz: 0, sx: 0.08, sy: 0.08, sz: 0.08, color: ctx.rand.next() < 0.5 ? '#bdbdbd' : '#ffffff', life: 0.6, gravity: 0, spin: 0 }, ctx.rand.next);
          }
          const fall = ease.in(seg(t, 1.4, 2.0));
          sign.position.y -= fall * 4;
          sign.rotation.z = fall * 2;
        },
      };
    },
  },
];
