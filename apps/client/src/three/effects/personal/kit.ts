import * as THREE from 'three';
import type { PCtx } from './PersonalEffectManager';
import type { SynthStep } from '../../../audio/AudioManager';
import { audio } from '../../../audio/AudioManager';

/** Small toolkit shared by the personal effects (families: dissolve, shatter, launch, vortex, transform …). */

export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
export const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
export const ease = {
  out: (t: number) => 1 - Math.pow(1 - clamp01(t), 3),
  in: (t: number) => Math.pow(clamp01(t), 3),
  inOut: (t: number) => {
    const x = clamp01(t);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  },
  back: (t: number) => {
    const x = clamp01(t);
    const c = 1.70158;
    return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
  },
  elastic: (t: number) => {
    const x = clamp01(t);
    return x === 0 || x === 1 ? x : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  },
  bounce: (t: number) => {
    let x = clamp01(t);
    const n = 7.5625;
    const d = 2.75;
    if (x < 1 / d) return n * x * x;
    if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
    if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
    return n * (x -= 2.625 / d) * x + 0.984375;
  },
};

export const play = (steps: SynthStep[], gain = 1) => () => audio.synth(steps, gain);

/** Particle burst from a point. */
export function burst(ctx: PCtx, o: { y?: number; n: number; speed: number; colors: string[]; colorEnd?: string; life: number; size: number; sizeEnd?: number; up?: number; gravity?: number; drag?: number; shape?: 0 | 1 | 2; pool?: 'glow' | 'smoke'; spread?: number; alpha?: number; delay?: number; ox?: number; oz?: number }) {
  const r = ctx.rand;
  const pool = o.pool === 'smoke' ? ctx.smoke : ctx.glow;
  const n = ctx.count(o.n, 2);
  for (let i = 0; i < n; i++) {
    const a = r.range(0, Math.PI * 2);
    const el = r.range(-0.3, 1);
    const sp = o.speed * r.range(0.5, 1.15);
    pool.spawn({
      x: ctx.x + (o.ox ?? 0) + r.range(-1, 1) * (o.spread ?? 0.1),
      y: (o.y ?? 0.7) + r.range(-1, 1) * (o.spread ?? 0.1),
      z: ctx.z + (o.oz ?? 0) + r.range(-1, 1) * (o.spread ?? 0.1),
      vx: Math.cos(a) * Math.cos(el) * sp,
      vy: Math.sin(el) * sp + (o.up ?? 0),
      vz: Math.sin(a) * Math.cos(el) * sp,
      life: o.life * r.range(0.7, 1.2),
      size: o.size,
      sizeEnd: o.sizeEnd ?? o.size * 0.2,
      color: r.pick(o.colors),
      colorEnd: o.colorEnd,
      alpha: (o.alpha ?? 1) * (o.pool === 'smoke' ? 1 : ctx.flash),
      alphaEnd: 0,
      gravity: o.gravity ?? 0,
      drag: o.drag ?? 1.2,
      shape: o.shape ?? 0,
      delay: o.delay,
    });
  }
}

/** Flat shockwave ring on the floor (or tilted). */
export function ring(ctx: PCtx, o: { y?: number; from: number; to: number; life: number; color: string; width?: number; opacity?: number; delay?: number; tilt?: number }) {
  ctx.rings.spawn({ x: ctx.x, y: o.y ?? 0.05, z: ctx.z, from: o.from, to: o.to, life: o.life, color: o.color, width: o.width ?? 0.25, opacity: (o.opacity ?? 0.9) * ctx.flash, delay: o.delay, tilt: o.tilt });
}

/** The character breaks into cubes of its own colours (or given ones). */
export function shatter(ctx: PCtx, o: { n: number; colors?: string[]; kind?: 'solid' | 'glass' | 'glow'; speed: number; up: number; size: [number, number]; gravity?: number; life?: number; spin?: number; attract?: number; ay?: number; swirl?: number; shrink?: boolean }) {
  const r = ctx.rand;
  const n = ctx.count(o.n, 4);
  const colors = o.colors ?? ctx.colors;
  for (let i = 0; i < n; i++) {
    const s = r.range(o.size[0], o.size[1]);
    const ox = r.range(-0.2, 0.2);
    const oz = r.range(-0.14, 0.14);
    const oy = r.range(0.05, 1.25);
    ctx.debris.spawn(
      {
        kind: o.kind ?? 'solid',
        x: ctx.x + ox,
        y: oy,
        z: ctx.z + oz,
        vx: ox * o.speed * 3 + r.range(-0.4, 0.4) * o.speed,
        vy: o.up * r.range(0.4, 1.2),
        vz: oz * o.speed * 3 + r.range(-0.4, 0.4) * o.speed,
        sx: s,
        sy: s,
        sz: s,
        color: r.pick(colors),
        life: (o.life ?? 1.4) * r.range(0.8, 1.15),
        gravity: o.gravity ?? 9.8,
        spin: o.spin ?? 6,
        attract: o.attract,
        ax: ctx.x,
        ay: o.ay ?? 0.6,
        az: ctx.z,
        swirl: o.swirl,
        shrink: o.shrink,
      },
      r.next,
    );
  }
}

/** Arms up + legs kicking (surprised / falling pose on the effect actor). */
export function flail(ctx: PCtx, t: number, k = 1) {
  const p = ctx.actor.parts;
  const f = Math.sin(t * 24) * 0.4 * ctx.motion;
  p.armL.rotation.set(-2.6 * k + f, 0, -0.5);
  p.armR.rotation.set(-2.6 * k - f, 0, 0.5);
  p.legL.rotation.x = 0.5 + f;
  p.legR.rotation.x = -0.3 - f;
}

/** Straight standing pose (resets limbs). */
export function stand(ctx: PCtx) {
  const p = ctx.actor.parts;
  p.armL.rotation.set(0, 0, -0.06);
  p.armR.rotation.set(0, 0, 0.06);
  p.legL.rotation.set(0, 0, 0);
  p.legR.rotation.set(0, 0, 0);
}

/** Positions an owned prop relative to the player (world units). */
export function place(m: THREE.Object3D, ctx: PCtx, dx: number, y: number, dz: number, s = 1) {
  m.position.set(ctx.x + dx, y, ctx.z + dz);
  m.scale.setScalar(Math.max(0.0001, s));
}

/** Fades a prop's (pooled) material. */
export function fade(m: THREE.Mesh, a: number) {
  const mat = m.material as THREE.MeshStandardMaterial;
  mat.opacity = clamp01(a);
  mat.depthWrite = a > 0.98;
  mat.visible = a > 0.01;
}

/** Emissive glow on a prop. */
export function glowProp(m: THREE.Mesh, color: string, k: number) {
  const mat = m.material as THREE.MeshStandardMaterial;
  mat.emissive.set(color);
  mat.emissiveIntensity = k;
}

/** World position of the actor's chest (for particles following a launched actor). */
export function chest(ctx: PCtx, out = new THREE.Vector3()) {
  return ctx.actor.body.getWorldPosition(out).add(new THREE.Vector3(0, 0.7 * ctx.actor.body.scale.y, 0));
}

/**
 * Reaction beat (P14.3): before a sudden transformation the victim gets a short, themed moment on screen (a hit
 * reaction in the effect's colour) so everyone sees WHO was eliminated and what happens. The manager runs it for
 * defs with `beat`, then plays the effect's own timeline slightly faster so the total duration is unchanged.
 */
export interface Beat {
  dur: number;
  kind: 'shake' | 'squash' | 'glitch' | 'spin' | 'float';
  color: string;
  sparks?: string[];
}
export function beatPose(ctx: PCtx, t: number, b: Beat) {
  const a = ctx.actor;
  const k = clamp01(t / b.dur);
  const m = ctx.motion;
  a.setOpacity(1);
  a.setTint(b.color, k * 0.55);
  a.setEmissive(b.color, (0.15 + 0.35 * k) * ctx.flash);
  a.body.position.set(0, 0, 0);
  a.body.rotation.set(0, 0, 0);
  a.body.scale.set(1, 1, 1);
  switch (b.kind) {
    case 'shake':
      a.body.position.x = Math.sin(t * 70) * 0.03 * k * m;
      flail(ctx, t, 0.4 + k * 0.4);
      break;
    case 'squash': {
      const q = Math.sin(k * Math.PI * 2);
      a.body.scale.set(1 + q * 0.18, 1 - q * 0.22, 1 + q * 0.18);
      flail(ctx, t, 0.6);
      break;
    }
    case 'glitch': {
      const step = Math.floor(t * 24);
      const j = ((step * 7919) % 13) / 13 - 0.5;
      a.body.position.x = j * 0.12 * m;
      a.setOpacity(step % 5 === 0 ? 0.55 : 1);
      stand(ctx);
      break;
    }
    case 'spin':
      a.body.rotation.y = ease.in(k) * 6 * m;
      a.body.position.y = ease.out(k) * 0.12;
      flail(ctx, t, 0.5);
      break;
    case 'float':
      a.body.position.y = ease.out(k) * 0.25;
      a.parts.armL.rotation.set(0, 0, -1.2 * k);
      a.parts.armR.rotation.set(0, 0, 1.2 * k);
      break;
  }
  if (b.sparks && ctx.rand.next() < 0.5) burst(ctx, { y: 0.2 + ctx.rand.next() * 1.1, n: 1, speed: 0.5, up: 0.6, colors: b.sparks, life: 0.35, size: 0.07, spread: 0.25 });
}
/** Puts the actor back to neutral so the effect's own timeline starts from a clean state after the beat. */
export function resetActor(ctx: PCtx) {
  const a = ctx.actor;
  a.setOpacity(1);
  a.setTint('#ffffff', 0);
  a.setEmissive('#000000', 0);
  a.body.position.set(0, 0, 0);
  a.body.rotation.set(0, 0, 0);
  a.body.scale.set(1, 1, 1);
  a.root.position.set(ctx.x, 0, ctx.z);
  stand(ctx);
}
/** Plays a sound recipe shifted later by `delay` seconds (the effect's own sound after a reaction beat). */
export function delayed(delay: number, fn: () => void) {
  const orig = audio.synth;
  audio.synth = ((steps: readonly SynthStep[], gain?: number) => orig.call(audio, steps.map((st) => ({ ...st, at: (st.at ?? 0) + delay })), gain)) as typeof audio.synth;
  try {
    fn();
  } finally {
    audio.synth = orig;
  }
}

/** Plays a sound recipe with all step volumes scaled by `gain` (P14.8 loudness levelling). */
export function withGain(gain: number, fn: () => void) {
  const orig = audio.synth;
  audio.synth = ((steps: readonly SynthStep[], g?: number) => orig.call(audio, steps, (g ?? 1) * gain)) as typeof audio.synth;
  try {
    fn();
  } finally {
    audio.synth = orig;
  }
}
