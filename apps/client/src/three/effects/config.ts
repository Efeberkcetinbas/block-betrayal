import type { Quality } from '../../store/settings';

/**
 * Central effect timing. t = 0 is the server's logical break moment (COLLAPSE + COLLAPSE_BREAK_AT):
 * blocks disappear and unsupported players start falling at exactly t = 0 for EVERY effect and every
 * quality level. Negative t = anticipation (DANGER + the start of COLLAPSE).
 */
export const EFFECT_TIMING = {
  /** Effects may start their build-up this many seconds before impact (DANGER starts ≈1.2 s before). */
  anticipation: 1.2,
  /** Late build-up (charge, beam, meteor flight) — the part that sells the hit. */
  charge: 0.45,
  /** Debris flies for this long after impact. */
  debris: 1.4,
  /** Aftermath (dust settling, vortex closing, embers). */
  aftermath: 2.4,
  /** Everything is gone (and pooled objects released) by this time. */
  cleanup: 3.2,
} as const;

export type EffectPhase = 'anticipation' | 'impact' | 'debris' | 'aftermath' | 'cleanup';

export function effectPhase(t: number): EffectPhase {
  if (t < 0) return 'anticipation';
  if (t < 0.12) return 'impact';
  if (t < EFFECT_TIMING.debris) return 'debris';
  if (t < EFFECT_TIMING.cleanup) return 'aftermath';
  return 'cleanup';
}

/**
 * Visual budget per quality. Changes only HOW MUCH is drawn — never when blocks break, how long an
 * effect lasts or what the player learns.
 */
export interface EffectBudget {
  /** Multiplier for particle / debris counts. */
  density: number;
  /** Hard caps of the shared pools. */
  maxParticles: number;
  maxDebris: number;
  /** Number of permanently mounted flash lights (constant → no shader recompiles mid-round). */
  lights: number;
  /** Lightning branches / detail. */
  detail: number;
}

export const EFFECT_BUDGET: Record<Quality, EffectBudget> = {
  low: { density: 0.35, maxParticles: 700, maxDebris: 90, lights: 0, detail: 0 },
  medium: { density: 0.65, maxParticles: 1600, maxDebris: 160, lights: 1, detail: 1 },
  high: { density: 1, maxParticles: 3000, maxDebris: 260, lights: 2, detail: 2 },
  ultra: { density: 1.5, maxParticles: 4500, maxDebris: 360, lights: 3, detail: 3 },
};

/** Seeded PRNG (mulberry32): same seed → same procedural variation on every client. */
export function seeded(seed: number) {
  let a = seed >>> 0 || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo: number, hi: number) => lo + (hi - lo) * next(),
    sign: () => (next() < 0.5 ? -1 : 1),
    pick: <T,>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)],
  };
}
export type Rand = ReturnType<typeof seeded>;
