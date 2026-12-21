import type { PersonalFxDef } from '../PersonalEffectManager';
import { burst, ease, fade, flail, glowProp, place, play, ring, seg, shatter, stand } from '../kit';

/** Personal elimination effects — P4 batch 2 (Magic / Luxury / Cartoon / Mystery, 3 each). */
export const BATCH2: PersonalFxDef[] = [
  // ───────── Magic ─────────
  {
    id: 'elimFx.butterfly_escape',
    duration: 2.2,
    sound: play([1047, 1319, 1568, 2093, 1568].map((f, i) => ({ tone: f, dur: 0.35, at: i * 0.14, type: 'sine' as const, vol: 0.045 }))),
    create(ctx) {
      const a = ctx.actor;
      const flies = [0, 1, 2, 3, 4].map(() => ctx.prop('butterfly'));
      const seeds = flies.map(() => ({ ang: ctx.rand.range(0, Math.PI * 2), sp: ctx.rand.range(0.7, 1.3), h: ctx.rand.range(0.4, 1.2) }));
      return {
        update(t) {
          const d = seg(t, 0.1, 0.9);
          a.setOpacity(1 - d);
          a.body.scale.setScalar(1 - d * 0.3);
          a.setEmissive('#ff9ad5', d * 0.5 * ctx.flash);
          flies.forEach((f, i) => {
            const s = seeds[i];
            const k = seg(t, 0.15 + i * 0.06, 2.1);
            const r = 0.2 + k * 1.4 * s.sp;
            const ang = s.ang + k * 5;
            place(f, ctx, Math.cos(ang) * r, s.h + k * 1.6, Math.sin(ang) * r, k > 0 ? 2.4 : 0.001);
            f.rotation.y = -ang;
            f.scale.x = 2.4 * Math.abs(Math.cos(t * 24 + i));
          });
          fade(flies[0], 1 - seg(t, 1.8, 2.15));
          if (t < 1.0) burst(ctx, { y: 0.3 + d * 1.0, n: 1, speed: 0.4, up: 0.6, colors: ['#ff9ad5', '#ffcf3d', '#ffffff'], life: 0.7, size: 0.07, spread: 0.25 });
        },
      };
    },
  },
  {
    id: 'elimFx.ghost_soul',
    duration: 2.2,
    sound: play([{ tone: 392, slide: 523, dur: 0.6, type: 'sine', vol: 0.07, attack: 0.15 }, { tone: 523, slide: 349, dur: 0.9, at: 0.6, type: 'sine', vol: 0.07 }, { tone: 396, slide: 520, dur: 1.2, at: 0.05, type: 'sine', vol: 0.03, detune: 18 }]),
    create(ctx) {
      const a = ctx.actor;
      return {
        update(t) {
          const limp = ease.out(seg(t, 0, 0.5));
          a.body.rotation.x = -limp * 1.4;
          a.body.position.y = limp * 0.15;
          a.setTint('#9e9e9e', limp * 0.6);
          a.setOpacity(1 - seg(t, 1.2, 1.7));
          const p = a.parts;
          p.armL.rotation.set(-0.3, 0, -0.3);
          p.armR.rotation.set(-0.3, 0, 0.3);
          // The soul: a ghost made of particles (round head + wavy tail) floating out of the body.
          if (t > 0.25 && t < 2.0) {
            const k = seg(t, 0.25, 2.0);
            const gx = ctx.x + Math.sin(t * 3) * 0.25 * ctx.motion;
            const gy = 0.5 + k * 1.5;
            ctx.glow.spawn({ x: gx, y: gy, z: ctx.z, life: 0.25, size: 0.55, sizeEnd: 0.4, color: '#e0fbff', colorEnd: '#9fe7ff', alpha: 0.55 * ctx.flash, alphaEnd: 0 });
            for (let i = 1; i <= 3; i++) ctx.glow.spawn({ x: gx + Math.sin(t * 6 + i) * 0.08 * i, y: gy - i * 0.16, z: ctx.z, life: 0.22, size: 0.42 - i * 0.08, sizeEnd: 0.1, color: '#c8f6ff', alpha: 0.4 * ctx.flash, alphaEnd: 0 });
            ctx.glow.spawn({ x: gx - 0.08, y: gy + 0.03, z: ctx.z + 0.2, life: 0.12, size: 0.07, color: '#203040', alpha: 0.9, alphaEnd: 0.9 });
            ctx.glow.spawn({ x: gx + 0.08, y: gy + 0.03, z: ctx.z + 0.2, life: 0.12, size: 0.07, color: '#203040', alpha: 0.9, alphaEnd: 0.9 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.flower_bloom',
    duration: 2.1,
    sound: play([523, 659, 784, 1047, 1319].map((f, i) => ({ tone: f, dur: 0.25, at: 0.2 + i * 0.12, type: 'triangle' as const, vol: 0.06 }))),
    create(ctx) {
      const a = ctx.actor;
      const flowers = [0, 1, 2, 3, 4, 5].map(() => ctx.prop('flower'));
      return {
        update(t) {
          const sink = ease.in(seg(t, 0.1, 1.1));
          a.body.position.y = -sink * 1.4;
          a.setOpacity(1 - seg(t, 0.9, 1.15));
          stand(ctx);
          flowers.forEach((f, i) => {
            const ang = (i / flowers.length) * Math.PI * 2;
            const g = ease.elastic(seg(t, 0.25 + i * 0.07, 1.0 + i * 0.07));
            place(f, ctx, Math.cos(ang) * 0.32, 0, Math.sin(ang) * 0.32, g * 1.6);
            f.rotation.y = ang;
          });
          fade(flowers[0], 1 - seg(t, 1.75, 2.05));
          if (t > 0.9 && t < 0.95) burst(ctx, { y: 0.5, n: 30, speed: 1.4, up: 1.5, colors: ['#ff7bc0', '#ffb3d9', '#ffffff', '#ffd23f'], life: 1.2, size: 0.09, gravity: 1.2, drag: 1.4 });
        },
      };
    },
  },
  // ───────── Luxury ─────────
  {
    id: 'elimFx.golden_statue',
    duration: 2.3,
    sound: play([{ tone: 1397, dur: 0.9, type: 'sine', vol: 0.06 }, { tone: 2093, dur: 0.7, at: 0.1, type: 'sine', vol: 0.04 }, { tone: 110, dur: 1.4, at: 0.45, type: 'sine', vol: 0.18 }, { noise: 200, dur: 0.6, at: 1.5, vol: 0.25, filter: 'lowpass' }]),
    create(ctx) {
      const a = ctx.actor;
      const ped = ctx.prop('pedestal');
      return {
        update(t) {
          const g = ease.out(seg(t, 0, 0.5));
          a.setTint('#ffc928', g);
          a.setEmissive('#ffb300', (0.2 + Math.max(0, Math.sin(t * 6 - 2)) * 0.6) * g * ctx.flash);
          const p = a.parts;
          p.armL.rotation.set(-2.8 * g, 0, -0.3);
          p.armR.rotation.set(-0.4 * g, 0, 0.5);
          p.legL.rotation.x = 0.2 * g;
          p.legR.rotation.x = -0.2 * g;
          const rise = ease.back(seg(t, 0.35, 0.8));
          const sink = ease.in(seg(t, 1.45, 2.2));
          place(ped, ctx, 0, -0.26 + rise * 0.26 - sink * 2.2, 0, 1);
          a.root.position.y = rise * 0.26 - sink * 2.2;
          a.setOpacity(1 - seg(t, 1.9, 2.2));
          fade(ped, 1 - seg(t, 1.9, 2.2));
          if (t > 0.4 && t < 1.4) burst(ctx, { y: 0.3 + ctx.rand.next() * 1.2, n: 1, speed: 0.2, colors: ['#fff6b0', '#ffd23f'], life: 0.5, size: 0.12, sizeEnd: 0.01, spread: 0.3 });
        },
      };
    },
  },
  {
    id: 'elimFx.jackpot',
    duration: 2.2,
    sound: play([{ tone: 1568, dur: 0.12, at: 0.4, type: 'square', vol: 0.05 }, { tone: 1568, dur: 0.12, at: 0.6, type: 'square', vol: 0.05 }, { tone: 2093, dur: 0.3, at: 0.8, type: 'square', vol: 0.06 }, { noise: 5000, dur: 1.0, at: 0.85, vol: 0.18, filter: 'highpass' }, { tone: 2637, dur: 0.5, at: 1.0, type: 'triangle', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const slot = ctx.prop('slot_machine');
      let paid = false;
      return {
        update(t) {
          const pop = ease.back(seg(t, 0, 0.3));
          place(slot, ctx, 0.42, 0, -0.25, pop * 0.8);
          slot.rotation.y = -0.4;
          // The player is pulled into the coin slot.
          const suck = ease.in(seg(t, 0.15, 0.6));
          a.root.position.set(ctx.x + suck * 0.42, suck * 0.5, ctx.z - suck * 0.25);
          a.body.scale.setScalar(Math.max(0.02, 1 - suck));
          a.body.rotation.y = suck * 8 * ctx.motion;
          a.setOpacity(suck < 0.97 ? 1 : 0);
          slot.position.y += Math.sin(t * 60) * 0.01 * seg(t, 0.6, 0.85);
          if (!paid && t > 0.85) {
            paid = true;
            for (let i = 0; i < ctx.count(36, 10); i++) {
              const ang = ctx.rand.range(0, Math.PI * 2);
              const sp = ctx.rand.range(0.6, 2.0);
              ctx.debris.spawn({ kind: 'solid', x: ctx.x + 0.42, y: 0.8, z: ctx.z - 0.25, vx: Math.cos(ang) * sp, vy: ctx.rand.range(2.5, 4.2), vz: Math.sin(ang) * sp, sx: 0.1, sy: 0.02, sz: 0.1, color: ctx.rand.next() < 0.8 ? '#ffc928' : '#fff6b0', life: 1.3, gravity: 9.8, spin: 12, shrink: false }, ctx.rand.next);
            }
            burst(ctx, { y: 0.9, ox: 0.42, oz: -0.25, n: 24, speed: 2, colors: ['#fff6b0', '#ffd23f'], life: 0.6, size: 0.12 });
          }
          fade(slot, 1 - seg(t, 1.8, 2.15));
          slot.scale.setScalar(pop * (1 - ease.in(seg(t, 1.8, 2.15))) + 0.001);
        },
      };
    },
  },
  {
    id: 'elimFx.money_shower',
    duration: 2.3,
    // P14.3 story: KA-CHING — a gold coin pops over the head and the victim turns into cash; bills peel off while
    // the body flattens into a stack of money, it bursts into a shower of notes and the coins rain down after.
    sound: play([{ tone: 2349, dur: 0.1, type: 'square', vol: 0.05 }, { tone: 3136, dur: 0.35, at: 0.08, type: 'triangle', vol: 0.06 }, { noise: 3500, dur: 0.6, at: 0.15, vol: 0.07, q: 0.8 }, { noise: 900, dur: 0.22, at: 0.72, vol: 0.3 }, { noise: 4000, dur: 1.0, at: 0.8, vol: 0.08, q: 0.8 }, ...[1.12, 1.3, 1.48].map((at, i) => ({ tone: 2637 + i * 260, dur: 0.06, at, type: 'sine' as const, vol: 0.03 }))]),
    create(ctx) {
      const a = ctx.actor;
      const coin = ctx.prop('coin');
      const coins = [0, 1, 2, 3, 4].map(() => ctx.prop('coin'));
      const cv = coins.map(() => ({ x: ctx.rand.range(-0.55, 0.55), z: ctx.rand.range(-0.55, 0.55), d: ctx.rand.range(0.85, 1.25), s: ctx.rand.range(5, 9) }));
      let acc = 0;
      let popped = false;
      return {
        update(t, dt) {
          const ping = ease.back(seg(t, 0, 0.2));
          place(coin, ctx, 0, 1.45 + seg(t, 0, 0.7) * 0.25, 0, ping * 2.2 * (1 - seg(t, 0.62, 0.72)));
          coin.rotation.set(0, t * 9, 0);
          glowProp(coin, '#ffd23f', 0.5 * ctx.flash);
          const cash = seg(t, 0.05, 0.7);
          const flat = ease.in(cash);
          a.setTint('#6fbf73', cash * 0.85);
          a.body.scale.set(1 + flat * 0.15, 1 - flat * 0.7, 1 + flat * 0.15);
          a.body.position.x = Math.sin(t * 50) * 0.015 * ctx.motion * cash;
          stand(ctx);
          acc += dt;
          while (acc > 0.035 && t > 0.1 && t < 0.7) {
            acc -= 0.035;
            const ang = ctx.rand.range(0, Math.PI * 2);
            ctx.debris.spawn({ kind: 'solid', x: ctx.x + Math.cos(ang) * 0.2, y: ctx.rand.range(0.2, 1.2 * (1 - flat * 0.7)), z: ctx.z + Math.sin(ang) * 0.15, vx: Math.cos(ang) * 0.9, vy: ctx.rand.range(1.4, 2.4), vz: Math.sin(ang) * 0.9, sx: 0.2, sy: 0.02, sz: 0.1, color: ctx.rand.next() < 0.85 ? '#6fbf73' : '#2e7d32', life: 1.5, gravity: 1.6, spin: 6, shrink: false }, ctx.rand.next);
          }
          if (!popped && t > 0.72) {
            popped = true;
            a.setOpacity(0);
            burst(ctx, { y: 0.4, n: 16, speed: 1.4, colors: ['#a5d6a7', '#ffffff'], life: 0.5, size: 0.3, sizeEnd: 0.6, pool: 'smoke', alpha: 0.6 });
            for (let i = 0; i < ctx.count(40, 12); i++) {
              const ang = ctx.rand.range(0, Math.PI * 2);
              const sp = ctx.rand.range(0.3, 1.6);
              ctx.debris.spawn({ kind: 'solid', x: ctx.x, y: 0.4, z: ctx.z, vx: Math.cos(ang) * sp, vy: ctx.rand.range(2, 3.4), vz: Math.sin(ang) * sp, sx: 0.2, sy: 0.02, sz: 0.1, color: ctx.rand.next() < 0.85 ? '#6fbf73' : '#2e7d32', life: 1.5, gravity: 1.8, spin: 7, shrink: false }, ctx.rand.next);
            }
          }
          coins.forEach((c, i) => {
            const k = t - cv[i].d;
            const yFall = 2.6 - 4.9 * k * k;
            const land = Math.sqrt(2.55 / 4.9);
            const kb = k - land;
            const y = k < land ? yFall : 0.06 + Math.max(0, 0.9 * kb - 4.9 * kb * kb);
            place(c, ctx, cv[i].x, Math.max(0.06, y), cv[i].z, k > 0 ? 1.6 : 0.001);
            c.rotation.set(k < land ? k * cv[i].s : Math.PI / 2, k * 4, 0);
          });
          fade(coin, 1 - seg(t, 1.95, 2.25));
        },
      };
    },
  },
  // ───────── Cartoon ─────────
  {
    id: 'elimFx.comic_boom',
    duration: 1.8,
    sound: play([{ noise: 150, dur: 0.5, vol: 0.6, filter: 'lowpass' }, { noise: 1200, slide: 300, dur: 0.3, vol: 0.3 }, { tone: 300, slide: 1600, dur: 0.6, at: 0.15, type: 'sine', vol: 0.07 }]),
    create(ctx) {
      const a = ctx.actor;
      const bubble = ctx.prop('boom', true);
      const dir = ctx.rand.sign();
      return {
        update(t) {
          if (t < 0.05) burst(ctx, { y: 0.7, n: 14, speed: 2.4, colors: ['#ffffff', '#ffd23f'], life: 0.25, size: 0.3, sizeEnd: 0.05 });
          const pop = ease.back(seg(t, 0, 0.25)) * (1 - ease.in(seg(t, 1.1, 1.5)));
          place(bubble, ctx, -0.2 * dir, 1.2, 0.3, pop * 1.1);
          bubble.rotation.set(0, 0.45, Math.sin(t * 8) * 0.06);
          const fly = seg(t, 0.05, 1.4);
          a.root.position.set(ctx.x + dir * fly * 2.2, 0.3 + fly * 3.2 - fly * fly * 3.0, ctx.z - fly * 0.8);
          a.body.rotation.z = fly * 12 * dir * ctx.motion;
          flail(ctx, t);
          a.setOpacity(1 - seg(t, 1.2, 1.4));
          if (fly > 0 && fly < 1) burst(ctx, { y: a.root.position.y + 0.6, ox: dir * fly * 2.2, oz: -fly * 0.8, n: 1, speed: 0.3, colors: ['#ffd23f', '#ffffff'], life: 0.4, size: 0.12, shape: 1 });
        },
      };
    },
  },
  {
    id: 'elimFx.bubble_prison',
    duration: 2.2,
    sound: play([{ tone: 300, slide: 900, dur: 0.18, type: 'sine', vol: 0.1 }, { tone: 400, slide: 1100, dur: 0.15, at: 0.5, type: 'sine', vol: 0.06 }, { noise: 4000, dur: 0.08, at: 1.6, vol: 0.5, filter: 'highpass' }]),
    create(ctx) {
      const a = ctx.actor;
      const bub = ctx.prop('bubble', true);
      return {
        update(t) {
          const grow = ease.elastic(seg(t, 0, 0.5));
          const up = ease.inOut(seg(t, 0.4, 1.6)) * 1.5;
          place(bub, ctx, Math.sin(t * 3) * 0.15 * ctx.motion, up, 0, grow);
          bub.visible = t < 1.6;
          fade(bub, 0.38);
          glowProp(bub, '#bfefff', 0.25);
          a.root.position.set(ctx.x + Math.sin(t * 3) * 0.15 * ctx.motion, up + 0.12, ctx.z);
          a.body.rotation.z = Math.sin(t * 2) * 0.4 * ctx.motion;
          a.body.scale.setScalar(0.85);
          flail(ctx, t, 0.4);
          if (t >= 1.6) {
            const f = seg(t, 1.6, 2.2);
            a.root.position.y = up - f * f * 8;
            a.setOpacity(1 - seg(t, 1.9, 2.2));
            if (t < 1.65) {
              burst(ctx, { y: up + 0.7, n: 24, speed: 2.4, colors: ['#bfefff', '#ffffff'], life: 0.4, size: 0.08, gravity: 3 });
              ring(ctx, { y: up + 0.7, from: 0.5, to: 1.3, life: 0.3, color: '#e0f7ff', tilt: 1.57 });
            }
          }
        },
      };
    },
  },
  {
    id: 'elimFx.confetti_party',
    duration: 2.2,
    // P14.3 story: a party hat drops onto the head, the victim puffs up like a balloon (arms out, feet lifting),
    // BANG — confetti + streamers, and the hat flies off and lands on the block.
    sound: play([{ tone: 1568, slide: 1175, dur: 0.12, type: 'triangle', vol: 0.04 }, { tone: 300, slide: 900, dur: 0.5, at: 0.25, type: 'sawtooth', vol: 0.045 }, { noise: 2500, dur: 0.14, at: 0.75, vol: 0.55 }, { tone: 784, dur: 0.12, at: 0.86, type: 'square', vol: 0.04 }, { tone: 988, dur: 0.2, at: 0.98, type: 'square', vol: 0.04 }, { tone: 1319, dur: 0.06, at: 1.72, type: 'sine', vol: 0.03 }]),
    create(ctx) {
      const a = ctx.actor;
      const hat = ctx.prop('party_hat');
      const cols = ['#ff4f6d', '#ffd23f', '#3ddc84', '#3d8bff', '#b46bff', '#ff9f1c'];
      const hdir = ctx.rand.range(0, Math.PI * 2);
      const LAND = 0.978; // hat flight: y = 1.58 + 3.2k − 4.9k² reaches the block at k ≈ 0.978
      let popped = false;
      return {
        update(t) {
          const drop = ease.bounce(seg(t, 0, 0.3));
          const inf = ease.inOut(seg(t, 0.25, 0.75));
          const wob = Math.sin(t * 30) * 0.04 * inf * ctx.motion;
          a.body.scale.set(1 + inf * 0.45 + wob, 1 + inf * 0.15 - wob, 1 + inf * 0.45 + wob);
          a.body.position.y = inf * 0.18;
          a.setEmissive('#fff3c4', inf * 0.35 * ctx.flash);
          a.parts.armL.rotation.set(0, 0, -0.2 - inf * 1.1);
          a.parts.armR.rotation.set(0, 0, 0.2 + inf * 1.1);
          a.parts.legL.rotation.set(0, 0, -inf * 0.3);
          a.parts.legR.rotation.set(0, 0, inf * 0.3);
          if (t > 0.3 && t < 0.75 && ctx.rand.next() < 0.35) burst(ctx, { y: 0.4 + ctx.rand.next() * 0.9, n: 1, speed: 0.6, colors: cols, life: 0.4, size: 0.05, spread: 0.35 });
          if (!popped && t >= 0.75) {
            popped = true;
            a.setOpacity(0);
            for (let i = 0; i < ctx.count(70, 18); i++) {
              const ang = ctx.rand.range(0, Math.PI * 2);
              const sp = ctx.rand.range(0.6, 2.6);
              ctx.debris.spawn({ kind: 'solid', x: ctx.x, y: 0.9, z: ctx.z, vx: Math.cos(ang) * sp, vy: ctx.rand.range(2, 5), vz: Math.sin(ang) * sp, sx: 0.08, sy: 0.01, sz: 0.05, color: cols[i % cols.length], life: 1.8, gravity: 2.4, spin: 14, shrink: false }, ctx.rand.next);
            }
            for (let i = 0; i < ctx.count(10, 4); i++) {
              const ang = (i / 10) * Math.PI * 2 + ctx.rand.range(-0.2, 0.2);
              ctx.debris.spawn({ kind: 'solid', x: ctx.x, y: 1.0, z: ctx.z, vx: Math.cos(ang) * 1.4, vy: ctx.rand.range(3, 4.6), vz: Math.sin(ang) * 1.4, sx: 0.035, sy: 0.02, sz: 0.5, color: cols[i % cols.length], life: 1.6, gravity: 3.2, spin: 5, shrink: false }, ctx.rand.next);
            }
            burst(ctx, { y: 0.9, n: 24, speed: 2.4, colors: ['#fff6c0', '#ffffff'], life: 0.45, size: 0.14 });
            ring(ctx, { from: 0.2, to: 1.4, life: 0.45, color: '#ffd23f' });
          }
          if (t < 0.75) {
            place(hat, ctx, 0, 1.22 + (1 - drop) * 1.6 + inf * 0.36, 0, 1);
            hat.rotation.set(0, 0, 0);
          } else {
            const k = t - 0.75;
            const air = Math.min(k, LAND);
            const kb = Math.max(0, k - LAND);
            const y = k < LAND ? 1.58 + 3.2 * k - 4.9 * k * k : 0.02 + Math.max(0, 1.1 * kb - 4.9 * kb * kb);
            const d = air * 0.9 + kb * 0.3;
            place(hat, ctx, Math.cos(hdir) * d, Math.max(0.02, y), Math.sin(hdir) * d, 1);
            hat.rotation.set(0, k * 3, k < LAND ? k * 9 * ctx.motion : 1.25);
          }
          fade(hat, 1 - seg(t, 1.85, 2.15));
        },
      };
    },
  },
  // ───────── Mystery ─────────
  {
    id: 'elimFx.time_rewind',
    duration: 2.2,
    sound: (ctx) => {
      play([{ tone: 220, slide: 880, dur: 1.2, type: 'sawtooth', vol: 0.05, attack: 0.6 }, { noise: 800, slide: 3000, dur: 1.2, vol: 0.15, attack: 0.8, q: 3 }])();
      for (let i = 0; i < 6; i++) play([{ tone: 2000, dur: 0.03, at: 0.1 + i * 0.16, type: 'square', vol: 0.03 }])();
      void ctx;
    },
    create(ctx) {
      const a = ctx.actor;
      const clock = ctx.prop('clock', true);
      return {
        update(t) {
          const pop = ease.back(seg(t, 0, 0.3)) * (1 - ease.in(seg(t, 1.7, 2.1)));
          place(clock, ctx, 0, 1.55, 0, pop * 0.6);
          clock.rotation.set(0, 0.45, -t * 9);
          a.setTint('#c8a46a', seg(t, 0, 0.4));
          // Rewinding: stutters back along a loop, getting smaller, into the clock.
          const k = ease.in(seg(t, 0.2, 1.5));
          const back = Math.round(t * 12) / 12;
          a.root.position.set(ctx.x + Math.sin(back * 7) * 0.35 * (1 - k), k * 1.4 + Math.abs(Math.sin(back * 9)) * 0.2 * (1 - k), ctx.z);
          a.body.rotation.y = -back * 6 * ctx.motion;
          a.body.scale.setScalar(Math.max(0.02, 1 - k));
          a.setOpacity(k < 0.97 ? 1 : 0);
          if (t < 1.5) burst(ctx, { y: a.root.position.y + 0.6, n: 1, speed: 0.1, colors: ['#ffe0a3', '#c8a46a'], life: 0.35, size: 0.12, sizeEnd: 0.02, spread: 0.1 });
          fade(clock, pop > 0.01 ? 1 : 0);
        },
      };
    },
  },
  {
    id: 'elimFx.gravity_reverse',
    duration: 2.0,
    sound: play([{ tone: 260, slide: 1700, dur: 1.4, type: 'sine', vol: 0.08 }, { noise: 300, slide: 2000, dur: 1.2, vol: 0.18, q: 2 }]),
    create(ctx) {
      const a = ctx.actor;
      return {
        update(t) {
          const flip = ease.out(seg(t, 0, 0.35));
          a.body.rotation.z = flip * Math.PI;
          a.body.position.y = flip * 1.3;
          const up = Math.max(0, t - 0.3);
          a.root.position.y = 0.5 * 7 * up * up;
          flail(ctx, t);
          a.setOpacity(1 - seg(t, 1.5, 1.9));
          if (t < 1.0) {
            ctx.debris.spawn({ kind: 'solid', x: ctx.x + ctx.rand.range(-0.5, 0.5), y: 0.02, z: ctx.z + ctx.rand.range(-0.5, 0.5), vx: 0, vy: ctx.rand.range(0.5, 1.5), vz: 0, sx: 0.05, sy: 0.05, sz: 0.05, color: ctx.rand.pick(['#8d6e63', '#6fbf4a', '#a1887f']), life: 1.2, gravity: -5, spin: 4 }, ctx.rand.next);
            if (ctx.rand.next() < 0.5) ctx.smoke.spawn({ x: ctx.x + ctx.rand.range(-0.4, 0.4), y: 0.05, z: ctx.z + ctx.rand.range(-0.4, 0.4), vy: 1.2, life: 0.8, size: 0.2, sizeEnd: 0.5, color: '#bcaaa4', alpha: 0.4, alphaEnd: 0 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.origami_fold',
    duration: 2.3,
    beat: { dur: 0.35, kind: 'spin', color: '#f5f5f5', sparks: ['#ffffff'] },
    sound: (ctx) => {
      for (let i = 0; i < 5; i++) play([{ noise: 3200 + i * 300, dur: 0.07, at: i * 0.09, vol: 0.25, q: 2 }])();
      play([{ noise: 900, slide: 2500, dur: 0.8, at: 0.6, vol: 0.12, q: 1 }])();
      void ctx;
    },
    create(ctx) {
      const a = ctx.actor;
      const crane = ctx.prop('crane');
      return {
        update(t) {
          const flat = ease.inOut(seg(t, 0, 0.3));
          const fold = ease.inOut(seg(t, 0.3, 0.6));
          a.body.scale.set(Math.max(0.01, 1 - fold), 1 - fold * 0.5, Math.max(0.04, 1 - flat * 0.95));
          a.setTint('#f5f5f5', flat * 0.8);
          a.setOpacity(fold < 0.97 ? 1 : 0);
          stand(ctx);
          const open = ease.back(seg(t, 0.5, 0.8));
          const fly = ease.in(seg(t, 0.8, 2.2));
          place(crane, ctx, fly * 2.0, 0.6 + fly * 3.0 + Math.sin(t * 6) * 0.05, -fly * 1.4, open * 1.8);
          crane.rotation.set(0, 0.6, Math.sin(t * 14) * 0.25 * ctx.motion);
          fade(crane, 1 - seg(t, 1.9, 2.25));
          if (t > 0.3 && t < 0.6) shatter(ctx, { n: 2, colors: ['#ffffff', '#eeeeee'], speed: 0.6, up: 1, size: [0.03, 0.05], gravity: 1, life: 1 });
        },
      };
    },
  },
];
