import type { PersonalFxDef } from '../PersonalEffectManager';
import { burst, ease, fade, flail, glowProp, place, play, ring, seg, shatter, stand } from '../kit';

/** Personal elimination effects — P6 batch 4 (Magic / Luxury / Cartoon / Mystery, the remaining 7 each). */
export const BATCH4: PersonalFxDef[] = [
  // ───────── Magic ─────────
  {
    id: 'elimFx.dark_portal',
    duration: 2.1,
    sound: play([{ tone: 55, slide: 41, dur: 1.6, type: 'sawtooth', vol: 0.1, attack: 0.3 }, { noise: 150, dur: 1.4, vol: 0.35, filter: 'lowpass', attack: 0.3 }, { tone: 880, slide: 110, dur: 0.6, at: 1.2, type: 'sine', vol: 0.04 }]),
    create(ctx) {
      const a = ctx.actor;
      const portal = ctx.prop('hole', true);
      const hands = [0, 1, 2].map(() => ctx.prop('hand'));
      return {
        update(t) {
          // A black-violet pool opens, tendrils rise around, the player is dragged down slowly.
          const open = ease.out(seg(t, 0, 0.4)) * (1 - ease.in(seg(t, 1.6, 2.05)));
          place(portal, ctx, 0, 0.02, 0, open * 1.25);
          glowProp(portal, '#4a148c', 0.2 * ctx.flash);
          hands.forEach((h, i) => {
            const ang = (i / 3) * Math.PI * 2 + 0.5;
            const g = ease.back(seg(t, 0.2 + i * 0.08, 0.6 + i * 0.08)) * (1 - seg(t, 1.3, 1.6));
            place(h, ctx, Math.cos(ang) * 0.35, -0.1 + g * 0.3, Math.sin(ang) * 0.35, g * 1.3);
            h.rotation.set(0, -ang + Math.PI / 2, Math.sin(t * 6 + i) * 0.3);
          });
          const sink = ease.inOut(seg(t, 0.5, 1.6));
          a.root.position.y = -sink * 1.5;
          a.setTint('#4a148c', sink * 0.7);
          a.setOpacity(1 - seg(t, 1.3, 1.6));
          flail(ctx, t, 1 - sink * 0.5);
          if (t < 1.7 && ctx.rand.next() < 0.6) ctx.smoke.spawn({ x: ctx.x + ctx.rand.range(-0.5, 0.5), y: 0.05, z: ctx.z + ctx.rand.range(-0.5, 0.5), vy: 0.5, life: 0.9, size: 0.25, sizeEnd: 0.6, color: '#2a0f3d', alpha: 0.6, alphaEnd: 0 });
        },
      };
    },
  },
  {
    id: 'elimFx.magic_dust',
    duration: 2.0,
    sound: play([2637, 2349, 2093, 1760, 1568, 1319, 1175].map((f, i) => ({ tone: f, dur: 0.18, at: i * 0.08, type: 'sine' as const, vol: 0.035 }))),
    create(ctx) {
      const a = ctx.actor;
      let acc = 0;
      return {
        update(t, dt) {
          // A wand-tap sparkle, then the body sifts away into glittering dust that drifts down.
          if (t < 0.08) burst(ctx, { y: 1.5, n: 12, speed: 1, colors: ['#ffffff', '#fff59d'], life: 0.3, size: 0.12 });
          const k = seg(t, 0.15, 1.2);
          a.setOpacity(1 - k);
          a.setEmissive('#fff59d', k * 0.6 * ctx.flash);
          acc += dt;
          while (acc > 0.012 && t < 1.3) {
            acc -= 0.012;
            ctx.glow.spawn({ x: ctx.x + ctx.rand.range(-0.22, 0.22), y: 1.25 - k * 1.2 + ctx.rand.range(-0.1, 0.1), z: ctx.z + ctx.rand.range(-0.14, 0.14), vx: ctx.rand.range(-0.3, 0.3), vy: ctx.rand.range(-0.4, 0.1), vz: ctx.rand.range(-0.3, 0.3), life: 1.0, size: 0.05, sizeEnd: 0.015, color: ctx.rand.pick(['#fff59d', '#ffffff', '#f48fb1', '#b388ff']), alpha: ctx.flash, alphaEnd: 0, gravity: 0.3 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.phoenix_flame',
    duration: 2.3,
    sound: play([{ noise: 600, slide: 2200, dur: 0.7, vol: 0.35 }, { tone: 523, slide: 1047, dur: 0.5, at: 0.6, type: 'sawtooth', vol: 0.05 }, { tone: 1568, slide: 2093, dur: 0.6, at: 0.9, type: 'sine', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const bird = ctx.prop('phoenix');
      return {
        update(t) {
          // Bursts into flame, a phoenix rises from the ashes and flies off trailing fire.
          a.setEmissive('#ff6d00', seg(t, 0, 0.4) * 1.2 * ctx.flash);
          a.setTint('#3e2723', seg(t, 0.3, 0.6));
          a.body.scale.y = Math.max(0.02, 1 - ease.in(seg(t, 0.5, 0.8)));
          a.setOpacity(t < 0.8 ? 1 : 0);
          if (t < 0.8) burst(ctx, { y: 0.3 + ctx.rand.next(), n: 2, speed: 0.4, up: 2, colors: ['#ff9100', '#ff3d00'], life: 0.5, size: 0.24, sizeEnd: 0.04, pool: 'smoke', alpha: 0.9 });
          const rise = ease.inOut(seg(t, 0.65, 2.2));
          place(bird, ctx, Math.sin(rise * 4) * 0.6, 0.6 + rise * 2.6, -rise * 1.4, ease.back(seg(t, 0.6, 0.85)) * 1.8 * (1 - seg(t, 1.95, 2.25)));
          bird.rotation.set(-0.3, rise * 3, Math.sin(t * 16) * 0.35 * ctx.motion);
          glowProp(bird, '#ff6d00', 0.7 * ctx.flash);
          if (t > 0.65 && t < 2.1) burst(ctx, { y: bird.position.y, ox: bird.position.x - ctx.x, oz: bird.position.z - ctx.z, n: 2, speed: 0.3, colors: ['#ffd600', '#ff6d00'], life: 0.5, size: 0.14, sizeEnd: 0.02, spread: 0.12 });
        },
      };
    },
  },
  {
    id: 'elimFx.dragon_spirit',
    duration: 2.4,
    sound: play([{ tone: 110, slide: 165, dur: 1.4, type: 'sawtooth', vol: 0.07, attack: 0.3 }, { noise: 600, slide: 1800, dur: 1.2, at: 0.2, vol: 0.25, q: 1 }, { tone: 330, dur: 0.6, at: 1.4, type: 'triangle', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const head = ctx.prop('dragon_head');
      const segs = [0, 1, 2, 3, 4, 5].map(() => ctx.prop('dragon_seg'));
      return {
        update(t) {
          // A jade spirit dragon coils around the player and carries them away in its loop.
          const path = (s: number) => {
            const r = 0.7 - s * 0.05;
            const ang = s * 2.4 + t * 4;
            return [Math.cos(ang) * r, 0.2 + s * 0.35 + Math.max(0, t - 1.1) * 2.5, Math.sin(ang) * r] as const;
          };
          const app = ease.out(seg(t, 0, 0.5)) * (1 - seg(t, 2.0, 2.35));
          const [hx, hy, hz] = path(0.6 + t * 1.4);
          place(head, ctx, hx, hy, hz, app * 1.2);
          head.rotation.y = -(0.6 + t * 1.4) * 2.4 - t * 4 + Math.PI;
          segs.forEach((sg, i) => {
            const [x, y, z] = path(0.6 + t * 1.4 - (i + 1) * 0.18);
            place(sg, ctx, x, y, z, app * (1 - i * 0.1));
          });
          glowProp(head, '#26a69a', 0.4 * ctx.flash);
          const carry = seg(t, 0.9, 1.3);
          if (carry > 0) {
            a.root.position.set(ctx.x + hx * carry, hy * carry, ctx.z + hz * carry);
            a.body.scale.setScalar(Math.max(0.05, 1 - carry * 0.4));
          }
          flail(ctx, t, 0.6);
          a.setOpacity(1 - seg(t, 1.9, 2.25));
          if (ctx.rand.next() < 0.5) burst(ctx, { y: hy, ox: hx, oz: hz, n: 1, speed: 0.2, colors: ['#b2dfdb', '#ffd54f'], life: 0.6, size: 0.1 });
        },
      };
    },
  },
  {
    id: 'elimFx.shadow_clone',
    duration: 1.9,
    sound: play([{ noise: 1500, dur: 0.12, vol: 0.4, q: 2 }, { noise: 1500, dur: 0.12, at: 0.35, vol: 0.4, q: 2 }, { noise: 1500, dur: 0.12, at: 0.7, vol: 0.4, q: 2 }, { tone: 300, slide: 150, dur: 0.3, at: 1.0, type: 'sine', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      let n = 0;
      return {
        update(t) {
          // Ninja-style: blinks between three spots leaving dark afterimages, then vanishes in smoke.
          a.setTint('#1b1b2a', seg(t, 0, 0.2) * 0.85);
          const step = Math.min(3, Math.floor(t / 0.35));
          const spots = [
            [0, 0],
            [0.5, 0.3],
            [-0.5, 0.2],
            [0, -0.3],
          ];
          a.root.position.set(ctx.x + spots[step][0], 0, ctx.z + spots[step][1]);
          a.body.rotation.y = step * 1.6;
          a.setOpacity(t < 1.05 ? 1 : 0);
          stand(ctx);
          if (step > n) {
            n = step;
            const [px, pz] = spots[step - 1];
            for (let i = 0; i < ctx.count(14, 5); i++) ctx.smoke.spawn({ x: ctx.x + px + ctx.rand.range(-0.2, 0.2), y: ctx.rand.range(0.1, 1.3), z: ctx.z + pz + ctx.rand.range(-0.15, 0.15), vy: 0.3, life: 0.6, size: 0.25, sizeEnd: 0.5, color: '#2a2a3a', alpha: 0.75, alphaEnd: 0 });
          }
          if (t > 1.05 && t < 1.1) burst(ctx, { y: 0.7, ox: spots[3][0], oz: spots[3][1], n: 24, speed: 1.4, colors: ['#3a3a4a', '#1b1b2a'], life: 0.9, size: 0.4, sizeEnd: 0.8, pool: 'smoke', alpha: 0.8 });
        },
      };
    },
  },
  {
    id: 'elimFx.rainbow_burst',
    duration: 2.0,
    sound: play([523, 587, 659, 698, 784, 880, 988, 1047].map((f, i) => ({ tone: f, dur: 0.12, at: i * 0.075, type: 'triangle' as const, vol: 0.05 }))),
    create(ctx) {
      const a = ctx.actor;
      const arc = ctx.prop('rainbow', true);
      return {
        update(t) {
          const c = ['#ff4040', '#ff9f1c', '#ffd23f', '#3ddc84', '#3d8bff', '#b46bff'][Math.floor(t * 14) % 6];
          a.setTint(c, seg(t, 0, 0.3) * 0.7);
          a.body.scale.setScalar(1 + ease.in(seg(t, 0.35, 0.6)) * 0.3);
          a.body.position.y = ease.out(seg(t, 0, 0.6)) * 0.3;
          a.parts.armL.rotation.set(0, 0, -1.3 * seg(t, 0, 0.3));
          a.parts.armR.rotation.set(0, 0, 1.3 * seg(t, 0, 0.3));
          a.setEmissive(c, seg(t, 0.1, 0.6) * 0.35 * ctx.flash);
          a.setOpacity(t < 0.6 ? 1 : 0);
          const g = ease.back(seg(t, 0.6, 1.0)) * (1 - seg(t, 1.5, 1.95));
          place(arc, ctx, 0, 0, 0, g * 1.3);
          arc.rotation.y = 0.45;
          fade(arc, 0.9);
          glowProp(arc, '#ffffff', 0.25 * ctx.flash);
          if (t > 0.6 && t < 0.65) {
            const cols = ['#ff4040', '#ff9f1c', '#ffd23f', '#3ddc84', '#3d8bff', '#b46bff'];
            burst(ctx, { y: 0.8, n: 48, speed: 2.4, colors: cols, life: 0.9, size: 0.12, gravity: 1 });
            ring(ctx, { from: 0.2, to: 1.6, life: 0.5, color: '#ffd23f' });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.fairy_wings',
    duration: 2.3,
    // P14.3 story: big glittering fairy wings unfold on the victim's back, they flutter, lift off the block and
    // flutter away in a sparkling zig-zag until they are a tiny glint in the sky.
    sound: play([{ tone: 2093, dur: 0.12, type: 'sine', vol: 0.04 }, { tone: 2637, dur: 0.12, at: 0.1, type: 'sine', vol: 0.04 }, { noise: 6000, dur: 1.2, at: 0.45, vol: 0.05, q: 2 }, { tone: 3136, dur: 0.3, at: 1.7, type: 'sine', vol: 0.03 }]),
    create(ctx) {
      const a = ctx.actor;
      const wl = ctx.prop('fairy_wing');
      const wr = ctx.prop('fairy_wing');
      return {
        update(t) {
          const s = 1 - ease.out(seg(t, 0.3, 0.8)) * 0.3;
          const fly = seg(t, 0.45, 2.2);
          const hover = ease.out(seg(t, 0.2, 0.45)) * 0.15;
          const x = Math.sin(fly * 7) * 0.5 * fly;
          const y = hover + fly * 2.2 + Math.sin(fly * 14) * 0.08;
          const z = -fly * 1.2;
          a.root.position.set(ctx.x + x, y, ctx.z + z);
          a.body.scale.setScalar(s);
          a.setOpacity(1 - seg(t, 1.9, 2.2));
          a.setEmissive('#f8bbd0', (0.15 + seg(t, 0, 0.4) * 0.25) * ctx.flash);
          a.parts.armL.rotation.set(0, 0, -0.5 * seg(t, 0.2, 0.5));
          a.parts.armR.rotation.set(0, 0, 0.5 * seg(t, 0.2, 0.5));
          const flap = Math.sin(t * (t < 0.45 ? 14 : 40)) * 0.7 * ctx.motion;
          const g = ease.back(seg(t, 0.05, 0.4)) * 2.0 * s * (1 - seg(t, 1.9, 2.2));
          place(wl, ctx, x, y + 0.78 * s, z - 0.12 * s, g);
          place(wr, ctx, x, y + 0.78 * s, z - 0.12 * s, g);
          wl.rotation.set(0, Math.PI + flap, 0);
          wr.rotation.set(0, -flap, 0);
          fade(wl, 0.75);
          glowProp(wl, '#f8bbd0', 0.35 * ctx.flash);
          if (ctx.rand.next() < 0.7) burst(ctx, { y: y + 0.6 * s, ox: x, oz: z - 0.1, n: 1, speed: 0.15, colors: ['#f8bbd0', '#fff59d', '#ffffff'], life: 0.6, size: 0.06, gravity: 0.4, spread: 0.3 });
        },
      };
    },
  },
  // ───────── Luxury ─────────
  {
    id: 'elimFx.diamond_rain',
    duration: 2.1,
    // P14.3 story: the victim crystallizes from the feet up (facets glinting, a creak), shatters into light, and a
    // shower of big diamonds rains back down and bounces on the block.
    sound: (ctx) => {
      play([{ tone: 2093, slide: 3136, dur: 0.45, type: 'sine', vol: 0.035 }, { noise: 9000, dur: 0.05, at: 0.36, vol: 0.12, filter: 'highpass' }, { noise: 7000, dur: 0.3, at: 0.45, vol: 0.32, filter: 'highpass' }])();
      for (let i = 0; i < 10; i++) play([{ tone: ctx.rand.pick([2093, 2349, 2637, 3136]), dur: 0.08, at: 0.62 + i * 0.09, type: 'sine', vol: 0.03 }])();
    },
    create(ctx) {
      const a = ctx.actor;
      const gems = Array.from({ length: 10 }, () => ctx.prop('diamond'));
      const v = gems.map(() => ({ x: ctx.rand.range(-0.7, 0.7), z: ctx.rand.range(-0.7, 0.7), d: ctx.rand.range(0.55, 1.15) }));
      let broke = false;
      return {
        update(t) {
          const c = seg(t, 0, 0.45);
          a.setTint('#bdefff', c);
          a.setEmissive('#e0f7ff', (0.2 + 0.8 * c) * ctx.flash);
          a.parts.armL.rotation.set(-0.2 * c, 0, -0.06 - 0.3 * c);
          a.parts.armR.rotation.set(-0.2 * c, 0, 0.06 + 0.3 * c);
          a.body.position.x = t > 0.34 && t < 0.45 ? Math.sin(t * 120) * 0.01 * ctx.motion : 0;
          if (t < 0.45 && ctx.rand.next() < 0.7) {
            const ang = ctx.rand.range(0, Math.PI * 2);
            burst(ctx, { y: c * 1.35, ox: Math.cos(ang) * 0.24, oz: Math.sin(ang) * 0.17, n: 1, speed: 0.05, colors: ['#ffffff', '#9ff3ff'], life: 0.25, size: 0.09, shape: 2, spread: 0.02 });
          }
          if (!broke && t >= 0.45) {
            broke = true;
            a.setOpacity(0);
            shatter(ctx, { n: 20, kind: 'glass', colors: ['#bdefff', '#9ff3ff', '#ffffff'], speed: 2.4, up: 2.2, size: [0.05, 0.11], life: 0.9, spin: 12 });
            burst(ctx, { y: 0.7, n: 30, speed: 2.4, up: 2, colors: ['#ffffff', '#9ff3ff'], life: 0.6, size: 0.1 });
          }
          gems.forEach((g, i) => {
            const k = Math.max(0, t - v[i].d);
            const y = 3 - 9.8 * 0.5 * k * k;
            place(g, ctx, v[i].x, Math.max(0.08, y) + (y < 0.08 ? Math.abs(Math.sin(k * 10)) * 0.1 * Math.max(0, 1 - (k - 0.7) * 3) : 0), v[i].z, k > 0 ? 1.5 : 0.001);
            g.rotation.y = t * 3 + i;
          });
          glowProp(gems[0], '#9ff3ff', 0.6 * ctx.flash);
          fade(gems[0], 1 - seg(t, 1.75, 2.05));
        },
      };
    },
  },
  {
    id: 'elimFx.royal_crown',
    duration: 2.1,
    sound: play([{ tone: 523, dur: 0.15, type: 'triangle', vol: 0.06 }, { tone: 659, dur: 0.15, at: 0.15, type: 'triangle', vol: 0.06 }, { tone: 784, dur: 0.4, at: 0.3, type: 'triangle', vol: 0.06 }, { tone: 1568, dur: 0.06, at: 1.2, type: 'square', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const crown = ctx.prop('crown');
      return {
        update(t) {
          // A crown descends onto the head, the player bows and fades to dust; the crown drops with a clink.
          const down = ease.out(seg(t, 0, 0.5));
          const fall = ease.bounce(seg(t, 1.0, 1.5));
          const y = t < 1.0 ? 2.4 - down * 1.15 : 1.25 - fall * 1.22;
          place(crown, ctx, 0, y, 0, 1.15);
          crown.rotation.set(t > 1.0 ? fall * 0.4 : 0, t * 1.5, 0);
          glowProp(crown, '#ffc928', 0.4 * ctx.flash);
          const bow = ease.inOut(seg(t, 0.5, 0.9));
          a.body.rotation.x = bow * 0.7;
          a.parts.armR.rotation.set(-1.3 * bow, 0, 0.3);
          a.setOpacity(1 - seg(t, 0.8, 1.1));
          if (t > 0.8 && t < 1.1) burst(ctx, { y: 0.3 + ctx.rand.next(), n: 2, speed: 0.4, up: 0.5, colors: ['#ffd23f', '#fff6b0'], life: 0.6, size: 0.06 });
          fade(crown, 1 - seg(t, 1.8, 2.05));
        },
      };
    },
  },
  {
    id: 'elimFx.golden_wings',
    duration: 2.3,
    sound: play([{ tone: 784, slide: 1568, dur: 1.2, type: 'sine', vol: 0.05, attack: 0.3 }, { tone: 988, slide: 1976, dur: 1.2, type: 'sine', vol: 0.04, attack: 0.3 }, { noise: 1200, dur: 0.15, at: 0.5, vol: 0.2 }, { noise: 1200, dur: 0.15, at: 0.9, vol: 0.2 }]),
    create(ctx) {
      const a = ctx.actor;
      const wl = ctx.prop('wing_gold');
      const wr = ctx.prop('wing_gold');
      return {
        update(t) {
          // Large golden wings unfold and lift the player gracefully, feathers drifting down.
          const open = ease.back(seg(t, 0, 0.5));
          const lift = ease.inOut(seg(t, 0.5, 2.2));
          const y = lift * 2.6;
          a.root.position.y = y;
          a.setEmissive('#ffd54f', 0.3 * ctx.flash);
          a.parts.armL.rotation.set(0, 0, -0.5);
          a.parts.armR.rotation.set(0, 0, 0.5);
          const flap = Math.sin(t * 9) * 0.5 * lift * ctx.motion;
          place(wl, ctx, 0, y + 0.75, -0.18, open * 1.3);
          place(wr, ctx, 0, y + 0.75, -0.18, open * 1.3);
          wl.rotation.set(0, Math.PI - 0.3 + flap, 0);
          wr.rotation.set(0, 0.3 - flap, 0);
          a.setOpacity(1 - seg(t, 1.9, 2.25));
          fade(wl, 1 - seg(t, 1.9, 2.25));
          if (t > 0.5 && ctx.rand.next() < 0.25) ctx.debris.spawn({ kind: 'solid', x: ctx.x + ctx.rand.range(-0.5, 0.5), y: y + 0.8, z: ctx.z - 0.2, vx: ctx.rand.range(-0.3, 0.3), vy: -0.2, vz: ctx.rand.range(-0.3, 0.3), sx: 0.08, sy: 0.01, sz: 0.04, color: '#ffe98a', life: 1.5, gravity: 0.6, spin: 4, shrink: true }, ctx.rand.next);
        },
      };
    },
  },
  {
    id: 'elimFx.treasure_chest',
    duration: 2.2,
    sound: play([{ noise: 400, dur: 0.2, vol: 0.3, filter: 'lowpass' }, { tone: 220, dur: 0.12, at: 0.5, type: 'square', vol: 0.08 }, { noise: 2000, dur: 0.1, at: 0.52, vol: 0.3 }, ...[0.72, 0.9, 1.04].map((at) => ({ noise: 260, dur: 0.08, at, vol: 0.28, filter: 'lowpass' as BiquadFilterType })), { tone: 1568, dur: 0.2, at: 1.3, type: 'triangle', vol: 0.05 }, { tone: 2093, dur: 0.3, at: 1.42, type: 'triangle', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const chest = ctx.prop('chest');
      const lid = ctx.prop('lid');
      return {
        update(t) {
          // A chest pops up, the player is scooped in, the lid slams; later it creaks open with a golden glow and sinks.
          const pop = ease.back(seg(t, 0, 0.25));
          place(chest, ctx, 0, 0, 0, pop * 1.1);
          const lidOpen = t < 0.5 ? 1 : t < 1.2 ? 1 - ease.out(seg(t, 0.45, 0.55)) : ease.out(seg(t, 1.2, 1.45));
          place(lid, ctx, 0, 0.44 * pop, -0.25, pop * 1.1);
          // Struggle inside: the closed chest jitters and the lid bumps up three times.
          const bump = [0.72, 0.9, 1.04].reduce((m, at) => Math.max(m, Math.max(0, 1 - Math.abs(t - at) / 0.06)), 0);
          const shake = t > 0.6 && t < 1.15 ? Math.sin(t * 60) * 0.03 * ctx.motion * (1 - seg(t, 0.95, 1.15)) : 0;
          chest.position.x += shake;
          lid.position.x += shake;
          lid.rotation.x = -(lidOpen + (t < 1.2 ? bump * 0.22 : 0)) * 1.6;
          const scoop = ease.in(seg(t, 0.15, 0.5));
          a.root.position.y = 0.6 * scoop - scoop * scoop * 0.9;
          a.body.scale.setScalar(Math.max(0.05, 1 - scoop * 0.6));
          a.setOpacity(t < 0.5 ? 1 : 0);
          if (t > 1.25 && t < 1.7) burst(ctx, { y: 0.45, n: 2, speed: 0.3, up: 1.6, colors: ['#ffd23f', '#fff6b0'], life: 0.6, size: 0.12, spread: 0.2 });
          const sink = ease.in(seg(t, 1.6, 2.15));
          chest.position.y -= sink * 1.5;
          lid.position.y -= sink * 1.5;
          fade(chest, 1 - seg(t, 1.9, 2.15));
        },
      };
    },
  },
  {
    id: 'elimFx.ruby_shatter',
    duration: 1.9,
    // P14.3 story: ruby spikes burst out of the block in a ring and close in like a cage; the trapped victim turns
    // red with two heartbeat pulses, then everything shatters — one big ruby is left spinning and drops on the block.
    sound: play([...[0, 0.06, 0.12, 0.18, 0.24, 0.3].map((at) => ({ tone: 1175, slide: 1568, dur: 0.07, at, type: 'sine' as const, vol: 0.03 })), { tone: 70, dur: 0.1, at: 0.3, type: 'sine', vol: 0.16 }, { tone: 70, dur: 0.1, at: 0.48, type: 'sine', vol: 0.16 }, { noise: 3500, dur: 0.25, at: 0.62, vol: 0.45, filter: 'highpass' }, { tone: 2349, dur: 0.12, at: 1.32, type: 'triangle', vol: 0.04 }, ...[0.9, 1.05, 1.2].map((at) => ({ tone: 2600, dur: 0.04, at, type: 'sine' as const, vol: 0.03 }))]),
    create(ctx) {
      const a = ctx.actor;
      const spikes = [0, 1, 2, 3, 4, 5].map(() => ctx.prop('ruby_spike'));
      const gems = Array.from({ length: 6 }, () => ctx.prop('ruby'));
      const big = ctx.prop('ruby');
      const v = gems.map(() => ({ ang: ctx.rand.range(0, Math.PI * 2), sp: ctx.rand.range(0.8, 1.8), up: ctx.rand.range(2, 3.5) }));
      let broke = false;
      return {
        update(t) {
          spikes.forEach((s, i) => {
            const ang = (i / 6) * Math.PI * 2;
            const g = ease.back(seg(t, i * 0.05, 0.25 + i * 0.05));
            const close = ease.out(seg(t, 0.3, 0.5));
            place(s, ctx, Math.cos(ang) * (0.38 - close * 0.08), 0, Math.sin(ang) * (0.38 - close * 0.08), g * 1.3);
            // Lean inward (toward the victim) more as the cage closes.
            s.rotation.set(Math.sin(ang) * (0.2 + close * 0.25), 0, -Math.cos(ang) * (0.2 + close * 0.25));
            s.visible = !broke;
          });
          a.setTint('#e0213a', seg(t, 0.1, 0.5) * 0.8);
          const beat = Math.exp(-Math.pow((t - 0.3) / 0.04, 2)) + Math.exp(-Math.pow((t - 0.48) / 0.04, 2));
          a.setEmissive('#ff1744', (0.15 + beat * 0.8) * ctx.flash);
          a.body.scale.setScalar(1 + beat * 0.05);
          a.parts.armL.rotation.set(-0.3, 0, 0.05);
          a.parts.armR.rotation.set(-0.3, 0, -0.05);
          a.setOpacity(t < 0.62 ? 1 : 0);
          if (!broke && t >= 0.62) {
            broke = true;
            shatter(ctx, { n: 22, kind: 'glass', colors: ['#ff5252', '#e0213a', '#ffcdd2'], speed: 2.2, up: 2, size: [0.05, 0.12], life: 0.9 });
            burst(ctx, { y: 0.8, n: 20, speed: 2.2, colors: ['#ff8a80', '#ffffff'], life: 0.35, size: 0.1, shape: 2 });
          }
          gems.forEach((g, i) => {
            const k = Math.max(0, t - 0.62);
            const y = 0.7 + v[i].up * k - 6 * k * k;
            const by = y > 0.06 ? y : 0.06 + Math.abs(Math.sin(k * 9)) * 0.15 * Math.max(0, 1 - k);
            place(g, ctx, Math.cos(v[i].ang) * v[i].sp * k, by, Math.sin(v[i].ang) * v[i].sp * k, k > 0 ? 1.2 : 0.001);
            g.rotation.set(k * 6, k * 4, 0);
          });
          // The big ruby: rises out of the shards, hangs spinning, then drops and settles on the block.
          const rise = ease.out(seg(t, 0.62, 0.85));
          const drop = ease.bounce(seg(t, 1.1, 1.45));
          place(big, ctx, 0, 0.15 + rise * 0.85 - drop * 0.82, 0, t > 0.62 ? 3.4 : 0.001);
          big.rotation.set(0, t * 4, 0);
          glowProp(big, '#ff1744', 0.5 * ctx.flash);
          fade(big, 1 - seg(t, 1.6, 1.88));
        },
      };
    },
  },
  {
    id: 'elimFx.platinum_burst',
    duration: 1.7,
    // P14.3 story: a bright polish sweep plates the victim in platinum from the feet up (a stiff statue pose),
    // hairline cracks tick across it, then it bursts in an icy platinum shockwave of chrome flakes.
    sound: play([{ tone: 1760, slide: 3520, dur: 0.45, type: 'sine', vol: 0.045 }, ...[0.42, 0.47, 0.51].map((at) => ({ noise: 9000, dur: 0.03, at, vol: 0.15, filter: 'highpass' as BiquadFilterType })), { noise: 9000, dur: 0.4, at: 0.55, vol: 0.35, filter: 'highpass' }, { tone: 440, dur: 0.8, at: 0.55, type: 'sine', vol: 0.06 }]),
    create(ctx) {
      const a = ctx.actor;
      let burstDone = false;
      return {
        update(t) {
          const plate = seg(t, 0, 0.45);
          a.setTint('#e8eef5', plate);
          a.setEmissive('#ffffff', (0.15 + 0.55 * plate) * ctx.flash);
          a.parts.armL.rotation.set(-0.15 * plate, 0, -0.12 * plate);
          a.parts.armR.rotation.set(-0.15 * plate, 0, 0.12 * plate);
          a.parts.legL.rotation.set(0, 0, 0);
          a.parts.legR.rotation.set(0, 0, 0);
          if (t < 0.45) {
            const y = plate * 1.4;
            for (let i = 0; i < 3; i++) {
              const ang = ctx.rand.range(0, Math.PI * 2);
              ctx.glow.spawn({ x: ctx.x + Math.cos(ang) * 0.3, y, z: ctx.z + Math.sin(ang) * 0.22, life: 0.14, size: 0.1, sizeEnd: 0.02, color: '#ffffff', alpha: 0.9 * ctx.flash, alphaEnd: 0 });
            }
          }
          a.body.position.x = t > 0.42 && t < 0.55 ? Math.sin(t * 90) * 0.012 * ctx.motion : 0;
          if (t > 0.42 && t < 0.55 && ctx.rand.next() < 0.5) burst(ctx, { y: ctx.rand.range(0.3, 1.2), n: 1, speed: 0.6, colors: ['#ffffff'], life: 0.12, size: 0.06 });
          a.setOpacity(t < 0.55 ? 1 : 0);
          if (!burstDone && t >= 0.55) {
            burstDone = true;
            for (let i = 0; i < 3; i++) ring(ctx, { y: 0.06 + i * 0.5, from: 0.2, to: 1.6 + i * 0.3, life: 0.5 + i * 0.1, color: i === 1 ? '#ffffff' : '#cfd8dc', width: 0.18, delay: i * 0.06 });
            shatter(ctx, { n: 30, colors: ['#eceff1', '#b0bec5', '#ffffff'], speed: 3, up: 1.5, size: [0.03, 0.07], gravity: 3, life: 1.0, spin: 16 });
            burst(ctx, { y: 0.7, n: 20, speed: 2.6, colors: ['#ffffff', '#e1f5fe'], life: 0.35, size: 0.08, shape: 2 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.royal_ascension',
    duration: 2.5,
    sound: play([{ tone: 523, dur: 0.25, type: 'sawtooth', vol: 0.04 }, { tone: 659, dur: 0.25, at: 0.25, type: 'sawtooth', vol: 0.04 }, { tone: 784, dur: 0.25, at: 0.5, type: 'sawtooth', vol: 0.04 }, { tone: 1047, dur: 0.9, at: 0.75, type: 'sawtooth', vol: 0.05 }, { tone: 1319, dur: 0.9, at: 0.75, type: 'sine', vol: 0.03 }]),
    create(ctx) {
      const a = ctx.actor;
      const tl = ctx.prop('trumpet');
      const tr = ctx.prop('trumpet');
      let acc = 0;
      return {
        update(t, dt) {
          // Trumpets fanfare, a golden beam of light, the player rises up and out of view.
          const ta = ease.back(seg(t, 0, 0.3)) * (1 - seg(t, 2.0, 2.4));
          place(tl, ctx, -0.7, 1.4, 0.1, ta * 1.6);
          place(tr, ctx, 0.7, 1.4, 0.1, ta * 1.6);
          tl.rotation.set(-0.4, -0.6, 0);
          tr.rotation.set(-0.4, 0.6, 0);
          glowProp(tl, '#ffc928', 0.3 * ctx.flash);
          const rise = ease.in(seg(t, 0.7, 2.3));
          a.root.position.y = rise * 4;
          a.setEmissive('#fff3c4', seg(t, 0.5, 1.0) * 0.8 * ctx.flash);
          a.parts.armL.rotation.set(-2.8, 0, -0.3);
          a.parts.armR.rotation.set(-2.8, 0, 0.3);
          a.setOpacity(1 - seg(t, 1.9, 2.3));
          acc += dt;
          while (acc > 0.02 && t > 0.5 && t < 2.2) {
            acc -= 0.02;
            ctx.glow.spawn({ x: ctx.x + ctx.rand.range(-0.35, 0.35), y: ctx.rand.range(0, 4), z: ctx.z + ctx.rand.range(-0.35, 0.35), vy: 1.5, life: 0.5, size: 0.14, sizeEnd: 0.04, color: '#fff3c4', colorEnd: '#ffd23f', alpha: 0.8 * ctx.flash, alphaEnd: 0 });
          }
        },
      };
    },
  },
  // ───────── Cartoon ─────────
  {
    id: 'elimFx.spring_launch',
    duration: 2.0,
    sound: play([{ tone: 200, slide: 120, dur: 0.25, type: 'sine', vol: 0.08 }, { tone: 300, slide: 1800, dur: 0.35, at: 0.3, type: 'sine', vol: 0.08 }, { tone: 1600, slide: 400, dur: 0.9, at: 0.7, type: 'sine', vol: 0.05 }]),
    create(ctx) {
      const a = ctx.actor;
      const spring = ctx.prop('spring');
      return {
        update(t) {
          // A coil pops out under the feet: compress, BOING — launched diagonally off-screen.
          const comp = ease.out(seg(t, 0.05, 0.3));
          const rel = seg(t, 0.3, 0.42);
          place(spring, ctx, 0, 0, 0, ease.back(seg(t, 0, 0.12)) * 1.4);
          spring.scale.y = 1.4 * (1 - comp * 0.6 + rel * 1.4);
          const k = Math.max(0, t - 0.4);
          a.root.position.set(ctx.x + k * 2.2, 0.5 - comp * 0.25 + rel * 0.6 + 5 * k - 2.5 * k * k, ctx.z - k * 1.2);
          a.body.scale.set(1 + comp * 0.3 - rel * 0.2, 1 - comp * 0.35 + rel * 0.4, 1);
          a.body.rotation.z = -k * 8 * ctx.motion;
          if (t > 0.4) flail(ctx, t);
          a.setOpacity(1 - seg(t, 1.6, 1.95));
          fade(spring, 1 - seg(t, 1.5, 1.9));
        },
      };
    },
  },
  {
    id: 'elimFx.paper_plane',
    duration: 2.3,
    beat: { dur: 0.3, kind: 'squash', color: '#ffffff', sparks: ['#ffffff', '#e3f2fd'] },
    sound: play([{ noise: 3000, dur: 0.1, vol: 0.3, q: 2 }, { noise: 3400, dur: 0.1, at: 0.15, vol: 0.3, q: 2 }, { noise: 1200, slide: 2400, dur: 1.4, at: 0.5, vol: 0.12, q: 0.8 }]),
    create(ctx) {
      const a = ctx.actor;
      const plane = ctx.prop('paper_plane');
      return {
        update(t) {
          // Folded flat into a sheet of paper, becomes a paper plane that glides away in a long arc.
          const fl = ease.inOut(seg(t, 0, 0.35));
          a.body.scale.set(1, Math.max(0.02, 1 - fl), 1);
          a.body.rotation.x = -fl * 1.5;
          a.setTint('#ffffff', fl);
          a.setOpacity(t < 0.4 ? 1 : 0);
          const g = seg(t, 0.4, 2.2);
          const x = g * 3.2;
          const y = 0.6 + Math.sin(g * Math.PI) * 1.2 + g * 0.6;
          place(plane, ctx, x, y, -g * 1.2, ease.back(seg(t, 0.35, 0.55)) * 1.8);
          plane.rotation.set(Math.sin(g * Math.PI) * -0.3, Math.PI / 2 - 0.35, Math.sin(t * 3) * 0.2 * ctx.motion);
          fade(plane, 1 - seg(t, 1.95, 2.25));
        },
      };
    },
  },
  {
    id: 'elimFx.squeaky_toy',
    duration: 1.9,
    beat: { dur: 0.3, kind: 'squash', color: '#ffb3d9', sparks: ['#ffffff', '#ffd23f'] },
    sound: play([{ tone: 1500, slide: 1100, dur: 0.15, type: 'square', vol: 0.06 }, { tone: 1400, slide: 1000, dur: 0.12, at: 0.45, type: 'square', vol: 0.05 }, { tone: 1300, slide: 900, dur: 0.1, at: 0.75, type: 'square', vol: 0.04 }]),
    create(ctx) {
      const a = ctx.actor;
      return {
        update(t) {
          // Flattened by an invisible stomp (squeak!), boings back twice smaller, deflates flat.
          const hits = [0.0, 0.45, 0.75];
          let sq = 0;
          for (const h of hits) if (t > h && t < h + 0.3) sq = Math.max(sq, 1 - (t - h) / 0.3);
          const shrink = 1 - seg(t, 0.4, 1.3) * 0.5;
          a.body.scale.set(shrink * (1 + sq * 0.6), shrink * Math.max(0.1, 1 - sq * 0.85), shrink * (1 + sq * 0.6));
          a.setTint('#ffb3d9', seg(t, 0, 0.3) * 0.6);
          const flat = ease.in(seg(t, 1.1, 1.5));
          if (t > 1.1) a.body.scale.y = Math.max(0.02, shrink * (1 - flat));
          a.setOpacity(1 - seg(t, 1.45, 1.75));
          stand(ctx);
          for (const h of hits) if (t > h && t < h + 0.04) burst(ctx, { y: 0.1, n: 6, speed: 1.2, colors: ['#ffffff', '#ffd23f'], life: 0.25, size: 0.08, shape: 1 });
        },
      };
    },
  },
  {
    id: 'elimFx.ink_splash',
    duration: 1.9,
    // P14.3 story: a giant ink drop falls on the victim (who looks up, arms raised) — SPLAT — the ink runs down from
    // the head, the victim melts into the blot, and the blot soaks into the block.
    sound: play([{ tone: 1200, slide: 420, dur: 0.32, type: 'sine', vol: 0.025 }, { noise: 700, slide: 200, dur: 0.35, at: 0.32, vol: 0.5, q: 1 }, { tone: 120, slide: 60, dur: 0.3, at: 0.34, type: 'sine', vol: 0.12 }, { tone: 160, slide: 60, dur: 0.25, at: 0.7, type: 'sine', vol: 0.08 }]),
    create(ctx) {
      const a = ctx.actor;
      const drop = ctx.prop('ink_drop');
      const ink = ctx.prop('ink');
      let splat = false;
      return {
        update(t) {
          const fall = ease.in(seg(t, 0, 0.32));
          place(drop, ctx, 0, 3.2 - fall * 1.95, 0, t < 0.32 ? 1 : 0.001);
          const look = seg(t, 0, 0.25);
          if (t < 0.32) {
            a.body.rotation.x = -0.22 * look;
            a.parts.armL.rotation.set(-2.5 * look, 0, -0.35);
            a.parts.armR.rotation.set(-2.5 * look, 0, 0.35);
          }
          if (!splat && t >= 0.32) {
            splat = true;
            stand(ctx);
            a.body.rotation.x = 0;
            for (let i = 0; i < ctx.count(18, 6); i++) {
              const ang = ctx.rand.range(0, Math.PI * 2);
              ctx.smoke.spawn({ x: ctx.x, y: 1.3, z: ctx.z, vx: Math.cos(ang) * ctx.rand.range(1, 2.2), vy: ctx.rand.range(0.3, 1.6), vz: Math.sin(ang) * ctx.rand.range(1, 2.2), life: 0.6, size: 0.12, sizeEnd: 0.05, color: '#141026', alpha: 0.95, alphaEnd: 0.6, gravity: 9 });
            }
          }
          a.setTint('#141026', seg(t, 0.32, 0.5));
          const melt = ease.in(seg(t, 0.45, 0.95));
          if (t >= 0.32) a.body.scale.set(1 + melt * 0.35, Math.max(0.04, 1 - melt * 0.96), 1 + melt * 0.35);
          a.setOpacity(t < 0.95 ? 1 : 0);
          if (t > 0.35 && t < 0.95 && ctx.rand.next() < 0.5) burst(ctx, { y: ctx.rand.range(0.1, 1.1) * (1 - melt), n: 1, speed: 0.1, up: -1, colors: ['#141026'], life: 0.35, size: 0.08, pool: 'smoke', alpha: 0.9, gravity: 5, spread: 0.22 });
          place(ink, ctx, 0, 0.012, 0, ease.out(seg(t, 0.35, 0.7)) * 1.25);
          ink.scale.y = 1;
          fade(ink, 1 - seg(t, 1.35, 1.85));
        },
      };
    },
  },
  {
    id: 'elimFx.toy_blocks',
    duration: 2.0,
    beat: { dur: 0.35, kind: 'shake', color: '#3d8bff', sparks: ['#ffd23f', '#e53935'] },
    sound: (ctx) => {
      play([{ noise: 900, dur: 0.1, vol: 0.4, q: 3 }])();
      for (let i = 0; i < 8; i++) play([{ tone: ctx.rand.pick([330, 392, 440, 523]), dur: 0.05, at: 0.35 + i * 0.09, type: 'square', vol: 0.04 }])();
    },
    create(ctx) {
      const a = ctx.actor;
      const cols = ['#e53935', '#3d8bff', '#ffd23f'];
      // Three primary toy colours, one material group each (3 materials, not 9).
      const blocks = Array.from({ length: 9 }, (_, i) => ctx.prop('toy_block', `c${i % 3}`));
      const v = blocks.map((_, i) => ({ x: ((i % 3) - 1) * 0.16, y: 0.2 + Math.floor(i / 3) * 0.38, vx: ctx.rand.range(-1.4, 1.4), vz: ctx.rand.range(-1.4, 1.4), vy: ctx.rand.range(1, 2.4), c: cols[i % cols.length] }));
      return {
        update(t) {
          // The character is stacked toy blocks: the stack wobbles, then tumbles apart and bounces.
          a.setOpacity(t < 0.12 ? 1 : 0);
          blocks.forEach((b, i) => {
            const p = v[i];
            const k = Math.max(0, t - 0.35);
            const wob = t < 0.35 ? Math.sin(t * 25 + i) * 0.03 * (t / 0.35) : 0;
            const y = p.y + p.vy * k - 6 * k * k;
            place(b, ctx, p.x + wob + p.vx * k * 0.6, Math.max(0.1, y), p.vz * k * 0.6, t > 0.1 ? 1.6 : 0.001);
            b.rotation.set(k * 5, k * 3, wob * 5);
            (b.material as import('three').MeshStandardMaterial).color.set(p.c);
          });
          fade(blocks[0], 1 - seg(t, 1.6, 1.95));
          for (let i = 1; i < blocks.length; i++) fade(blocks[i], 1 - seg(t, 1.6, 1.95));
        },
      };
    },
  },
  {
    id: 'elimFx.paint_explosion',
    duration: 1.9,
    // P14.3 story: three paint balloons hit the victim from different sides (each splat tints them and knocks them
    // around), the paint-soaked victim swells, and bursts into heavy blobs that splat around the block.
    sound: play([...[0, 0.16, 0.32].map((at) => ({ noise: 600, slide: 220, dur: 0.12, at, vol: 0.32 })), { noise: 500, slide: 150, dur: 0.4, at: 0.55, vol: 0.55, q: 0.8 }, { noise: 1500, dur: 0.2, at: 0.6, vol: 0.3 }]),
    create(ctx) {
      const a = ctx.actor;
      const cols = ['#e53935', '#3d8bff', '#ffd23f', '#3ddc84', '#ff4fa3', '#ff9f1c'];
      const hits = [0, 0.16, 0.32].map((at, i) => ({ at, ang: ctx.rand.range(0, Math.PI * 2), c: cols[i] }));
      const splat = ctx.prop('brush_splat', true);
      (splat.material as unknown as { color: { set(c: string): void } }).color.set(cols[4]);
      let boom = false;
      return {
        update(t) {
          let rock = 0;
          let tint = '#ffffff';
          let tk = 0;
          for (const h of hits) {
            if (t >= h.at) {
              tint = h.c;
              tk = 0.55;
              const since = t - h.at;
              rock += Math.sin(h.ang) * 0.18 * Math.max(0, 1 - since * 5);
              if (since < 0.034) {
                for (let i = 0; i < ctx.count(10, 4); i++) {
                  const a2 = h.ang + ctx.rand.range(-0.8, 0.8);
                  ctx.smoke.spawn({ x: ctx.x + Math.cos(h.ang) * 0.22, y: ctx.rand.range(0.5, 1.1), z: ctx.z + Math.sin(h.ang) * 0.18, vx: Math.cos(a2) * ctx.rand.range(0.6, 1.6), vy: ctx.rand.range(0.4, 1.6), vz: Math.sin(a2) * ctx.rand.range(0.6, 1.6), life: 0.6, size: 0.12, sizeEnd: 0.06, color: h.c, alpha: 1, alphaEnd: 0.7, gravity: 9.8, drag: 0.4 });
                }
              }
            }
          }
          const swell = ease.in(seg(t, 0.36, 0.55));
          if (t > 0.36) {
            tint = cols[Math.floor(t * 22) % cols.length];
            tk = 0.7;
          }
          a.setTint(tint, tk);
          a.setEmissive('#ffffff', swell * 0.3 * ctx.flash);
          a.body.rotation.z = rock * ctx.motion;
          a.body.scale.setScalar(1 + swell * 0.25);
          flail(ctx, t, t < 0.36 ? 0.35 : 0.7);
          a.setOpacity(t < 0.55 ? 1 : 0);
          if (!boom && t >= 0.55) {
            boom = true;
            for (let i = 0; i < ctx.count(40, 12); i++) {
              const ang = ctx.rand.range(0, Math.PI * 2);
              const sp = ctx.rand.range(0.8, 2.4);
              ctx.smoke.spawn({ x: ctx.x, y: 0.7, z: ctx.z, vx: Math.cos(ang) * sp, vy: ctx.rand.range(1, 3.5), vz: Math.sin(ang) * sp, life: 0.9, size: 0.18, sizeEnd: 0.1, color: cols[i % cols.length], alpha: 1, alphaEnd: 0.8, gravity: 9.8, drag: 0.3 });
            }
            cols.forEach((c, i) => ring(ctx, { from: 0.1, to: 0.4 + i * 0.12, life: 1.1, color: c, width: 0.5, delay: 0.25 + i * 0.03 }));
          }
          place(splat, ctx, 0, 0.012, 0, ease.out(seg(t, 0.62, 0.85)) * 1.3);
          fade(splat, 0.95 * (1 - seg(t, 1.45, 1.85)));
        },
      };
    },
  },
  {
    id: 'elimFx.cardboard_cutout',
    duration: 2.1,
    beat: { dur: 0.3, kind: 'squash', color: '#c8a97e', sparks: ['#c8a97e'] },
    sound: play([{ noise: 400, dur: 0.15, vol: 0.35, q: 2 }, { tone: 150, dur: 0.12, at: 0.7, type: 'square', vol: 0.06 }, { noise: 250, dur: 0.25, at: 1.2, vol: 0.35, filter: 'lowpass' }]),
    create(ctx) {
      const a = ctx.actor;
      const card = ctx.prop('cardboard');
      return {
        update(t) {
          // Flattens to a cardboard cutout of itself (reveal!) that topples over flat — slap.
          const flat = ease.inOut(seg(t, 0, 0.35));
          a.body.scale.set(1, 1, Math.max(0.04, 1 - flat));
          a.setTint('#c8a97e', flat * 0.35);
          stand(ctx);
          place(card, ctx, 0, 0, -0.03, flat > 0.95 ? 1 : 0.001);
          const tip = ease.in(seg(t, 0.75, 1.2));
          a.body.rotation.x = -tip * Math.PI / 2;
          card.rotation.x = -tip * Math.PI / 2;
          const sink = ease.in(seg(t, 1.5, 2.05));
          a.root.position.y = -sink * 1.2;
          card.position.y = -sink * 1.2;
          a.setOpacity(1 - seg(t, 1.8, 2.05));
          fade(card, 1 - seg(t, 1.8, 2.05));
          if (t > 1.2 && t < 1.25) burst(ctx, { y: 0.05, n: 12, speed: 1.4, colors: ['#bcaaa4', '#d7ccc8'], life: 0.6, size: 0.3, sizeEnd: 0.6, pool: 'smoke', alpha: 0.6 });
        },
      };
    },
  },
  // ───────── Mystery ─────────
  {
    id: 'elimFx.mirror_break',
    duration: 1.9,
    sound: play([{ tone: 1760, dur: 0.5, type: 'sine', vol: 0.03, detune: 30 }, { noise: 5500, dur: 0.5, at: 0.6, vol: 0.55, filter: 'highpass' }, { noise: 2500, dur: 0.6, at: 0.62, vol: 0.2 }]),
    create(ctx) {
      const a = ctx.actor;
      const mirror = ctx.prop('mirror', true);
      let broke = false;
      return {
        update(t) {
          // A mirror rises in front; the player turns to face it — the "reflection" cracks and both shatter.
          const up = ease.out(seg(t, 0, 0.35));
          place(mirror, ctx, 0, -1.5 + up * 1.5, 0.45, 1);
          mirror.rotation.y = 0;
          fade(mirror, 0.75);
          glowProp(mirror, '#d9f3ff', 0.35 * ctx.flash);
          a.body.rotation.y = ease.inOut(seg(t, 0.2, 0.5)) * Math.PI;
          stand(ctx);
          if (t > 0.45 && t < 0.6) mirror.position.x += Math.sin(t * 80) * 0.01 * ctx.motion;
          if (!broke && t > 0.6) {
            broke = true;
            mirror.visible = false;
            a.setOpacity(0);
            for (let i = 0; i < ctx.count(20, 8); i++)
              ctx.debris.spawn({ kind: 'glass', x: ctx.x + ctx.rand.range(-0.3, 0.3), y: ctx.rand.range(0.05, 1.4), z: ctx.z + 0.45, vx: ctx.rand.range(-1.2, 1.2), vy: ctx.rand.range(0, 2), vz: ctx.rand.range(0.3, 1.6), sx: ctx.rand.range(0.08, 0.2), sy: ctx.rand.range(0.1, 0.25), sz: 0.01, color: '#d9f3ff', life: 1.1, gravity: 9.8, spin: 8 }, ctx.rand.next);
            shatter(ctx, { n: 16, speed: 1.6, up: 1.4, size: [0.05, 0.1], life: 1.0 });
          }
        },
      };
    },
  },
  {
    id: 'elimFx.shadow_hands',
    duration: 2.1,
    sound: play([{ noise: 200, dur: 1.5, vol: 0.3, filter: 'lowpass', attack: 0.4 }, { tone: 98, slide: 73, dur: 1.4, type: 'triangle', vol: 0.08 }, { noise: 1500, slide: 300, dur: 0.4, at: 1.0, vol: 0.2, q: 3 }]),
    create(ctx) {
      const a = ctx.actor;
      const hands = [0, 1, 2, 3, 4].map(() => ctx.prop('hand'));
      return {
        update(t) {
          // Shadow hands reach up from the block, grab the legs and arms and pull the player under.
          hands.forEach((h, i) => {
            const ang = (i / 5) * Math.PI * 2;
            const reach = ease.back(seg(t, 0.1 + i * 0.07, 0.5 + i * 0.07));
            const pull = ease.in(seg(t, 0.8, 1.6));
            place(h, ctx, Math.cos(ang) * 0.22 * (1 - reach * 0.4), -0.35 + reach * (0.5 + (i % 2) * 0.35) - pull * 1.6, Math.sin(ang) * 0.18, 1.4);
            h.rotation.set(Math.sin(ang) * 0.4, -ang + Math.PI / 2, Math.cos(ang) * 0.4);
          });
          const pull = ease.in(seg(t, 0.8, 1.6));
          a.root.position.y = -pull * 1.6;
          flail(ctx, t, 1 - pull);
          a.setTint('#2a1f4a', pull * 0.6);
          a.setOpacity(1 - seg(t, 1.35, 1.6));
          if (t < 1.8 && ctx.rand.next() < 0.5) ctx.smoke.spawn({ x: ctx.x + ctx.rand.range(-0.4, 0.4), y: 0.03, z: ctx.z + ctx.rand.range(-0.4, 0.4), vy: 0.3, life: 0.8, size: 0.3, sizeEnd: 0.7, color: '#160b22', alpha: 0.7, alphaEnd: 0 });
          fade(hands[0], 1 - seg(t, 1.6, 2.0));
        },
      };
    },
  },
  {
    id: 'elimFx.invisible_fade',
    duration: 2.0,
    sound: play([{ tone: 660, slide: 1320, dur: 1.5, type: 'sine', vol: 0.03, attack: 0.5 }, { noise: 6000, slide: 9000, dur: 1.3, vol: 0.05, filter: 'highpass', attack: 0.5 }]),
    create(ctx) {
      const a = ctx.actor;
      return {
        update(t) {
          // Perfectly still: becomes see-through like glass with a faint shimmer outline, then gone.
          stand(ctx);
          a.setTint('#ffffff', 0.4 * seg(t, 0, 0.5));
          a.setOpacity(1 - ease.inOut(seg(t, 0.1, 1.6)) * 0.98);
          a.setEmissive('#e1f5fe', Math.sin(t * 8) * 0.2 * (1 - seg(t, 1.2, 1.6)) * ctx.flash + 0.1);
          if (t < 1.7) for (let i = 0; i < 2; i++) ctx.glow.spawn({ x: ctx.x + (ctx.rand.next() < 0.5 ? -0.25 : 0.25), y: ctx.rand.range(0.05, 1.3), z: ctx.z + ctx.rand.range(-0.14, 0.14), life: 0.2, size: 0.05, color: '#e1f5fe', alpha: 0.5 * ctx.flash * (1 - seg(t, 1.2, 1.7)), alphaEnd: 0 });
          if (t > 1.6 && t < 1.65) burst(ctx, { y: 0.7, n: 8, speed: 0.4, colors: ['#ffffff'], life: 0.4, size: 0.06 });
        },
      };
    },
  },
  {
    id: 'elimFx.puppet_strings',
    duration: 2.3,
    sound: play([{ tone: 196, dur: 0.25, type: 'triangle', vol: 0.05 }, { tone: 233, dur: 0.25, at: 0.3, type: 'triangle', vol: 0.05 }, { tone: 196, dur: 0.25, at: 0.6, type: 'triangle', vol: 0.05 }, { tone: 147, dur: 0.5, at: 0.9, type: 'triangle', vol: 0.05 }, { tone: 400, slide: 1600, dur: 0.6, at: 1.4, type: 'sine', vol: 0.04 }]),
    create(ctx) {
      const a = ctx.actor;
      const cross = ctx.prop('cross');
      const strings = [0, 1, 2, 3].map(() => ctx.prop('puppet_string'));
      return {
        update(t) {
          // Strings drop from above, the player dances a jerky marionette jig, then is yanked up and away.
          const drop = ease.out(seg(t, 0, 0.3));
          const yank = ease.in(seg(t, 1.3, 2.2));
          const cy = 4 - drop * 1.6 + yank * 5;
          place(cross, ctx, 0, cy, 0, 1);
          cross.rotation.z = Math.sin(t * 6) * 0.2 * ctx.motion;
          const jig = t > 0.35 && t < 1.3;
          const p = a.parts;
          const j = jig ? Math.round(Math.sin(t * 9)) : 0;
          p.armL.rotation.set(-1.5 + j * 0.8, 0, -0.5);
          p.armR.rotation.set(-1.5 - j * 0.8, 0, 0.5);
          p.legL.rotation.x = jig ? j * 0.6 : 0;
          p.legR.rotation.x = jig ? -j * 0.6 : 0;
          a.root.position.y = (jig ? Math.abs(j) * 0.12 : 0) + yank * 5;
          a.body.rotation.y = jig ? j * 0.3 : 0;
          const hands = [
            [-0.42, 0.45],
            [0.42, 0.45],
            [-0.11, 0.0],
            [0.11, 0.0],
          ];
          strings.forEach((s, i) => {
            const [hx, hy] = hands[i];
            const top = cy;
            const bot = a.root.position.y + hy + 0.4;
            place(s, ctx, hx, bot, 0, 1);
            s.scale.y = Math.max(0.01, (top - bot) / 3);
            s.visible = drop > 0.05;
          });
          a.setOpacity(1 - seg(t, 1.9, 2.25));
        },
      };
    },
  },
  {
    id: 'elimFx.dimension_rift',
    duration: 1.9,
    beat: { dur: 0.3, kind: 'shake', color: '#b388ff', sparks: ['#e1bee7', '#7c4dff'] },
    sound: play([{ noise: 3000, slide: 300, dur: 0.15, vol: 0.5, q: 4 }, { tone: 1200, slide: 80, dur: 0.6, at: 0.1, type: 'sawtooth', vol: 0.05 }, { noise: 200, dur: 0.6, at: 0.6, vol: 0.3, filter: 'lowpass' }]),
    create(ctx) {
      const a = ctx.actor;
      const top = ctx.prop('shard', true);
      return {
        update(t) {
          // A diagonal rift slices through: the two halves slide apart along the cut and fold into nothing.
          const cut = seg(t, 0.1, 0.2);
          const apart = ease.in(seg(t, 0.25, 1.0));
          a.setOpacity(t < 0.2 ? 1 : 0);
          if (t >= 0.2 && t < 0.25) {
            shatter(ctx, { n: 14, colors: ctx.colors, speed: 0.6, up: 0.6, size: [0.06, 0.12], gravity: 2, life: 1.1, attract: 3, ay: 0.7 });
            ring(ctx, { y: 0.7, from: 0.2, to: 1.3, life: 0.4, color: '#e040fb', tilt: 0.8 });
          }
          // The rift itself: a glowing slit that tears open and closes.
          place(top, ctx, 0, 0.7, 0.15, Math.max(0.001, cut * (1 - seg(t, 1.2, 1.6))) * 2.4);
          top.rotation.set(0, 0.45, 0.8);
          top.scale.x = Math.max(0.001, (cut + apart * 2) * 0.6);
          fade(top, 0.9);
          glowProp(top, '#e040fb', 1.2 * ctx.flash);
          if (t > 0.2 && t < 1.3) ctx.glow.spawn({ x: ctx.x + ctx.rand.range(-0.4, 0.4), y: 0.7 + ctx.rand.range(-0.5, 0.5), z: ctx.z + 0.15, life: 0.3, size: 0.07, color: '#ea80fc', alpha: ctx.flash, alphaEnd: 0, attract: 5, ax: ctx.x, ay: 0.7, az: ctx.z + 0.15 });
        },
      };
    },
  },
  {
    id: 'elimFx.smoke_clone',
    duration: 1.8,
    // P14.3 story: a smoke bomb rolls to the victim's feet (startled hop) — POOF — and when the smoke clears a
    // wooden log stands where they were; it topples over with a thunk (the classic substitution trick).
    sound: play([...[0, 0.08, 0.16].map((at) => ({ noise: 1500, dur: 0.04, at, vol: 0.12 })), { noise: 800, slide: 300, dur: 0.5, at: 0.22, vol: 0.45 }, { tone: 600, slide: 1200, dur: 0.18, at: 0.5, type: 'sine', vol: 0.04 }, { tone: 150, slide: 90, dur: 0.12, at: 1.18, type: 'square', vol: 0.06 }, { noise: 600, dur: 0.1, at: 1.18, vol: 0.25 }, { tone: 320, slide: 240, dur: 0.1, at: 1.32, type: 'triangle', vol: 0.04 }]),
    create(ctx) {
      const a = ctx.actor;
      const bomb = ctx.prop('smoke_bomb');
      const log = ctx.prop('log');
      const dir = ctx.rand.range(0, Math.PI * 2);
      let poof = false;
      return {
        update(t) {
          const roll = seg(t, 0, 0.22);
          place(bomb, ctx, Math.cos(dir) * (1 - roll) * 0.7, Math.abs(Math.sin(roll * 9)) * 0.08 * (1 - roll), Math.sin(dir) * (1 - roll) * 0.7, t < 0.22 ? 1 : 0.001);
          bomb.rotation.set(0, 0, roll * 12);
          if (t < 0.22) {
            flail(ctx, t, 0.6);
            a.body.position.y = Math.sin(seg(t, 0.08, 0.22) * Math.PI) * 0.12;
          }
          if (!poof && t >= 0.22) {
            poof = true;
            stand(ctx);
            a.body.position.y = 0;
            for (let i = 0; i < ctx.count(30, 10); i++) ctx.smoke.spawn({ x: ctx.x + ctx.rand.range(-0.25, 0.25), y: ctx.rand.range(0.1, 1.3), z: ctx.z + ctx.rand.range(-0.2, 0.2), vx: ctx.rand.range(-0.8, 0.8), vy: ctx.rand.range(0.2, 0.9), vz: ctx.rand.range(-0.8, 0.8), life: 1.1, size: 0.35, sizeEnd: 0.9, color: '#bdbdbd', alpha: 0.85, alphaEnd: 0, drag: 1.5 });
            burst(ctx, { y: 0.1, n: 8, speed: 1.6, colors: ['#ff9100', '#ffd600'], life: 0.2, size: 0.06 });
          }
          a.setOpacity(1 - seg(t, 0.22, 0.3));
          // The log: hidden inside the smoke at first, then topples away (pivot at its base).
          const tip = ease.bounce(seg(t, 0.95, 1.3));
          place(log, ctx, 0, 0, 0, t > 0.28 ? 1 : 0.001);
          log.rotation.set(Math.sin(dir) * tip * 1.5, 0, -Math.cos(dir) * tip * 1.5);
          fade(log, 1 - seg(t, 1.38, 1.75));
        },
      };
    },
  },
  {
    id: 'elimFx.chess_pieces',
    duration: 2.2,
    sound: play([{ tone: 392, dur: 0.15, type: 'square', vol: 0.04 }, { tone: 523, dur: 0.15, at: 0.2, type: 'square', vol: 0.04 }, { noise: 1200, dur: 0.15, at: 0.9, vol: 0.4, q: 3 }, { noise: 600, dur: 0.12, at: 1.05, vol: 0.3, q: 3 }]),
    create(ctx) {
      const a = ctx.actor;
      const board = ctx.prop('chess_board');
      const king = ctx.prop('chess_king');
      return {
        update(t) {
          // A checkerboard spreads out, the player becomes a chess king — checkmate: it topples and rolls.
          place(board, ctx, 0, 0.02, 0, ease.back(seg(t, 0, 0.3)) * (1 - ease.in(seg(t, 1.8, 2.15))));
          const turn = ease.inOut(seg(t, 0.2, 0.55));
          a.body.scale.set(Math.max(0.02, 1 - turn), 1, Math.max(0.02, 1 - turn));
          a.setOpacity(turn < 0.95 ? 1 : 0);
          stand(ctx);
          const topple = ease.bounce(seg(t, 0.85, 1.3));
          place(king, ctx, 0, 0.02, 0, ease.back(seg(t, 0.4, 0.7)) * 1.3);
          king.rotation.set(0, 0, -topple * Math.PI / 2);
          king.position.x += topple * 0.2 + Math.max(0, t - 1.3) * 0.6;
          king.rotation.x = Math.max(0, t - 1.3) * 3;
          fade(king, 1 - seg(t, 1.85, 2.15));
        },
      };
    },
  },
];
