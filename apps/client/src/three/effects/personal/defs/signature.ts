import type { PersonalFxDef } from '../PersonalEffectManager';
import { burst, ease, fade, glowProp, place, play, ring, seg, shatter, stand } from '../kit';

/**
 * Signature kill effects (one per character costume that has one). Lazy chunk like the 80 collection effects.
 *
 * Emerald Spirit (Emerald Druid): green spirit light falls onto the victim, a rune ring opens at their feet
 * and rises while a second one turns at chest height, three vines grow and wrap them, they are lifted and
 * held under the spell, then dissolve into rising green spirit light; the rings close upward in a last flash.
 */
export const SIGNATURE: PersonalFxDef[] = [
  {
    id: 'elimFx.emerald_spirit',
    duration: 2.4,
    sound: play([
      ...[659, 784, 988, 1319].map((f, i) => ({ tone: f, dur: 0.24, at: i * 0.06, type: 'triangle' as const, vol: 0.035 })),
      { tone: 98, slide: 147, dur: 1.4, at: 0.1, type: 'sine', vol: 0.1, attack: 0.2 },
      { tone: 196, slide: 294, dur: 1.2, at: 0.25, type: 'sine', vol: 0.04, attack: 0.3, detune: 7 },
      { noise: 900, slide: 400, dur: 0.55, at: 0.2, vol: 0.14, filter: 'bandpass', q: 2 },
      { noise: 500, slide: 3200, dur: 0.75, at: 1.15, vol: 0.18, filter: 'highpass', attack: 0.25 },
      { tone: 1568, slide: 2637, dur: 0.45, at: 1.85, type: 'sine', vol: 0.045 },
    ]),
    create(ctx) {
      const a = ctx.actor;
      const low = ctx.prop('rune_ring', 'rings');
      const high = ctx.prop('rune_ring', 'rings');
      const vines = [0, 1, 2].map(() => ctx.prop('vine'));
      let acc = 0;
      let shattered = false;
      let flashed = false;
      return {
        update(t, dt) {
          // 1) The spell arrives: spirit motes spiral down onto the victim.
          if (t < 0.35) {
            for (let i = 0; i < 2; i++) {
              const ang = t * 18 + i * Math.PI;
              ctx.glow.spawn({ x: ctx.x + Math.cos(ang) * 0.45, y: 2.1 - t * 3, z: ctx.z + Math.sin(ang) * 0.45, vx: -Math.cos(ang) * 0.8, vy: -1.6, vz: -Math.sin(ang) * 0.8, life: 0.35, size: 0.09, sizeEnd: 0.03, color: i ? '#b9f6ca' : '#69f0ae', alpha: ctx.flash, alphaEnd: 0 });
            }
          }
          // 2) Rune rings: one opens at the feet and rises to the waist, one turns at chest height.
          const open = ease.back(seg(t, 0.05, 0.45));
          const close = ease.in(seg(t, 1.65, 2.15));
          const rise = ease.inOut(seg(t, 0.3, 0.9));
          place(low, ctx, 0, 0.05 + rise * 0.5 + close * 1.1, 0, open * (1 - close) * 1.0);
          low.rotation.y = t * 2.2 * ctx.motion;
          place(high, ctx, 0, 1.05 + close * 0.6, 0, ease.back(seg(t, 0.25, 0.6)) * (1 - close) * 0.72);
          high.rotation.y = -t * 3 * ctx.motion;
          for (const r of [low, high]) {
            glowProp(r, '#00e676', (0.4 + Math.sin(t * 14) * 0.15) * ctx.flash);
            fade(r, 1 - seg(t, 2.0, 2.3));
          }
          // 3) Vines grow out of the floor and wrap around the victim, then sink back.
          const grow = ease.out(seg(t, 0.12, 0.65)) * (1 - ease.in(seg(t, 1.45, 1.95)));
          vines.forEach((v, i) => {
            const ang = (i / 3) * Math.PI * 2 + t * 1.6 * ctx.motion;
            place(v, ctx, Math.cos(ang) * 0.3, 0, Math.sin(ang) * 0.3, 1);
            v.scale.set(1, Math.max(0.0001, grow), 1);
            v.rotation.set(Math.sin(ang) * 0.35, -ang, -Math.cos(ang) * 0.35);
          });
          // 4) Held under the spell: lifted, stiff, a tremble, tinted dark green with a pulsing glow.
          stand(ctx);
          const held = seg(t, 0.3, 0.9);
          a.root.position.y = ease.out(held) * 0.35 * (0.6 + 0.4 * ctx.motion) + (held > 0 && t < 1.2 ? Math.sin(t * 46) * 0.012 * ctx.motion : 0);
          a.body.rotation.y = Math.sin(t * 3) * 0.15 * ctx.motion * held;
          a.setTint('#1b5e20', held * 0.55);
          a.setEmissive('#69f0ae', (0.25 + Math.sin(t * 12) * 0.15) * held * ctx.flash + seg(t, 0.95, 1.2) * 0.6 * ctx.flash);
          // 5) Dissolves into rising green spirit light (glowing cubes + motes).
          a.setOpacity(1 - seg(t, 1.15, 1.6));
          if (t >= 1.15 && !shattered) {
            shattered = true;
            shatter(ctx, { n: 26, colors: ['#69f0ae', '#00e676', '#b9f6ca', '#2e7d32'], kind: 'glow', speed: 0.5, up: 1.2, size: [0.05, 0.11], gravity: -1.6, life: 1.0, spin: 4, swirl: 2.5, shrink: true });
            ring(ctx, { from: 0.2, to: 1.3, life: 0.55, color: '#69f0ae', width: 0.18 });
          }
          acc += dt;
          while (acc > 0.02 && t > 1.1 && t < 1.9) {
            acc -= 0.02;
            ctx.glow.spawn({ x: ctx.x + ctx.rand.range(-0.25, 0.25), y: 0.35 + ctx.rand.range(0, 1.1), z: ctx.z + ctx.rand.range(-0.2, 0.2), vx: ctx.rand.range(-0.2, 0.2), vy: ctx.rand.range(0.8, 1.6), vz: ctx.rand.range(-0.2, 0.2), life: 0.9, size: 0.07, sizeEnd: 0.015, color: ctx.rand.pick(['#69f0ae', '#b9f6ca', '#00e676']), alpha: ctx.flash, alphaEnd: 0 });
          }
          if (acc > 0.02 && (t <= 1.1 || t >= 1.9)) acc = 0;
          // 6) The rings close upward into one last flash.
          if (t >= 2.0 && !flashed) {
            flashed = true;
            burst(ctx, { y: 1.75, n: 16, speed: 1.4, colors: ['#ffffff', '#b9f6ca', '#69f0ae'], life: 0.45, size: 0.12, sizeEnd: 0.02 });
          }
        },
      };
    },
  },
];
