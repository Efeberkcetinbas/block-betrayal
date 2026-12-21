import type { Loadout } from '@bb/shared';
import type { CharacterRefs } from '../three/Characters';
import { personalFx } from '../three/effects/personal/runtime';
import { COSTUMES } from './costumes';

/**
 * Motion styles (walk / run / push / victory / emote cosmetics). A style only adds VISUAL pose / body
 * offsets on top of the procedural animation — never root motion, speed, push power or timing
 * (positions and results come from the server). Same rules for every style.
 */
export type MotionAnim = 'idle' | 'walk' | 'run' | 'sprint' | 'push' | 'victory' | 'emote' | 'elim' | 'trail';
export interface MotionInput {
  anim: MotionAnim | string;
  t: number;
  stride: number;
  amp: number;
  /** Seconds since the animation started (victory / emote clips). */
  el: number;
  /** Push jab 0…1 (Block Brawl press feedback). */
  k?: number;
  /** World position of the feet (for particle extras). */
  wx?: number;
  wz?: number;
}
export interface MotionOutput {
  x?: number;
  y?: number;
  z?: number;
  pitch?: number;
  yaw?: number;
  roll?: number;
  /** Final limb adjustments after the base animation. */
  limbs?: (r: CharacterRefs) => void;
}
type Style = (i: MotionInput) => MotionOutput;
export interface MotionStyle {
  apply(i: MotionInput): MotionOutput;
}

const S = Math.sin;
const set = (o: { rotation: { set(x: number, y: number, z: number): unknown } } | null | undefined, x: number, y = 0, z = 0) => o?.rotation.set(x, y, z);
const q = (v: number, step: number) => Math.round(v / step) * step;
/** Rate-limited sparkle using the personal-effect pools (visual only, never during secret phases for others). */
let lastSpark = 0;
function spark(i: MotionInput, y: number, colors: string[], n = 6, every = 0.35, speed = 1.6) {
  const m = personalFx.manager;
  if (!m || i.wx === undefined || i.wz === undefined) return;
  const now = performance.now();
  if (now - lastSpark < every * 1000) return;
  lastSpark = now;
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2;
    m.glow.spawn({ x: i.wx, y, z: i.wz, vx: Math.cos(a) * speed, vy: Math.random() * speed, vz: Math.sin(a) * speed, life: 0.7, size: 0.12, sizeEnd: 0.02, color: colors[k % colors.length], alpha: 1, alphaEnd: 0, gravity: 2 });
  }
}

// ───────── walking styles (anim = walk) ─────────
const WALK: Record<string, Style> = {
  robot: (i) => ({
    y: 0,
    limbs: (r) => {
      const sw = q(S(i.stride) * i.amp, 0.3);
      set(r.legL, sw);
      set(r.legR, -sw);
      set(r.armL, -1.3 - sw * 0.5, 0, -0.1);
      set(r.armR, -1.3 + sw * 0.5, 0, 0.1);
    },
  }),
  zombie: (i) => ({
    pitch: 0.18,
    roll: S(i.stride * 0.5) * 0.12,
    limbs: (r) => {
      set(r.armL, -1.45 + S(i.t * 2) * 0.08, 0, -0.05);
      set(r.armR, -1.4 + S(i.t * 2 + 1) * 0.08, 0, 0.05);
      set(r.legL, S(i.stride) * i.amp * 0.5);
      set(r.legR, Math.min(0.1, -S(i.stride) * i.amp * 0.5));
    },
  }),
  moonwalk: (i) => ({
    pitch: -0.12,
    limbs: (r) => {
      const sw = S(i.stride) * i.amp;
      set(r.legL, -Math.max(0, sw) * 0.9, 0, 0);
      set(r.legR, -Math.max(0, -sw) * 0.9, 0, 0);
      set(r.armL, 0.3 + sw * 0.2, 0, -0.2);
      set(r.armR, 0.3 - sw * 0.2, 0, 0.2);
    },
  }),
  penguin: (i) => ({
    roll: S(i.stride) * 0.2 * Math.min(1, i.amp * 2),
    y: 0,
    limbs: (r) => {
      set(r.legL, S(i.stride) * 0.15);
      set(r.legR, -S(i.stride) * 0.15);
      set(r.armL, 0, 0, -0.5 - S(i.t * 12) * 0.12);
      set(r.armR, 0, 0, 0.5 + S(i.t * 12) * 0.12);
    },
  }),
  prancing: (i) => ({
    y: Math.abs(S(i.stride)) * 0.12 * i.amp,
    limbs: (r) => {
      set(r.legL, -Math.max(0, S(i.stride)) * 1.1 * i.amp);
      set(r.legR, -Math.max(0, -S(i.stride)) * 1.1 * i.amp);
      set(r.armL, -1.2 - S(i.stride) * 0.6, 0, -0.3);
      set(r.armR, -1.2 + S(i.stride) * 0.6, 0, 0.3);
    },
  }),
  cowboy: (i) => ({
    roll: S(i.stride) * 0.1,
    limbs: (r) => {
      set(r.legL, S(i.stride) * i.amp * 0.8, 0, -0.16);
      set(r.legR, -S(i.stride) * i.amp * 0.8, 0, 0.16);
      set(r.armL, -S(i.stride) * 0.25, 0, -0.3);
      set(r.armR, S(i.stride) * 0.25, 0, 0.3);
    },
  }),
  sneaky: (i) => ({
    y: -0.07,
    pitch: 0.28,
    limbs: (r) => {
      set(r.legL, S(i.stride * 0.6) * i.amp * 1.1);
      set(r.legR, -S(i.stride * 0.6) * i.amp * 1.1);
      set(r.armL, -0.9 + S(i.stride * 0.6) * 0.2, 0, -0.2);
      set(r.armR, -0.9 - S(i.stride * 0.6) * 0.2, 0, 0.2);
    },
  }),
  bouncy: (i) => ({
    y: Math.abs(S(i.stride)) * 0.18 * Math.min(1, i.amp * 1.5),
    limbs: (r) => {
      set(r.armL, -0.4 - Math.abs(S(i.stride)) * 1.2, 0, -0.4);
      set(r.armR, -0.4 - Math.abs(S(i.stride)) * 1.2, 0, 0.4);
    },
  }),
  royal: (i) => ({
    pitch: -0.08,
    limbs: (r) => {
      set(r.legL, S(i.stride) * i.amp * 0.6);
      set(r.legR, -S(i.stride) * i.amp * 0.6);
      set(r.armL, 0.5, 0, 0.35);
      set(r.armR, S(i.stride) * 0.2, 0, 0.12);
    },
  }),
  military: (i) => ({
    limbs: (r) => {
      const sw = S(i.stride) * i.amp;
      set(r.legL, sw > 0 ? -sw * 1.6 : sw * 0.3);
      set(r.legR, sw < 0 ? sw * 1.6 : -sw * 0.3);
      set(r.armL, sw * 1.4, 0, -0.05);
      set(r.armR, -sw * 1.4, 0, 0.05);
    },
  }),
  ghost: (i) => ({
    y: 0.08 + S(i.t * 3) * 0.05,
    pitch: 0.1,
    limbs: (r) => {
      set(r.legL, 0.15);
      set(r.legR, 0.15);
      set(r.armL, -1.3 + S(i.t * 3) * 0.15, 0, -0.1);
      set(r.armR, -1.3 + S(i.t * 3 + 0.8) * 0.15, 0, 0.1);
    },
  }),
};

// ───────── running styles (anim = run / sprint) ─────────
const RUN: Record<string, Style> = {
  ninja: (i) => ({
    pitch: 0.42,
    limbs: (r) => {
      set(r.armL, 1.35, 0, -0.12);
      set(r.armR, 1.35, 0, 0.12);
    },
  }),
  funny: (i) => ({
    roll: S(i.stride * 0.5) * 0.18,
    y: Math.abs(S(i.stride)) * 0.1,
    limbs: (r) => {
      set(r.armL, i.t * 16, 0, -0.6);
      set(r.armR, i.t * 16 + Math.PI, 0, 0.6);
    },
  }),
  cartoon: (i) => ({
    pitch: 0.32,
    limbs: (r) => {
      set(r.legL, i.t * 26);
      set(r.legR, i.t * 26 + Math.PI);
      set(r.armL, -1.2 + S(i.t * 30) * 0.4, 0, -0.2);
      set(r.armR, -1.2 - S(i.t * 30) * 0.4, 0, 0.2);
    },
  }),
};

// ───────── push styles (anim = push; k = jab) ─────────
const PUSH: Record<string, Style> = {
  sumo: (i) => {
    const k = i.k ?? 0;
    const left = Math.floor(i.t * 4) % 2 === 0;
    return {
      y: -0.08,
      limbs: (r) => {
        set(r.legL, 0.1, 0, -0.45);
        set(r.legR, -0.1, 0, 0.45);
        set(r.armL, left ? -1.6 - k * 0.5 : -0.8, 0, -0.2);
        set(r.armR, left ? -0.8 : -1.6 - k * 0.5, 0, 0.2);
      },
    };
  },
  robot: (i) => ({
    limbs: (r) => {
      const k = q(i.k ?? 0, 0.5);
      set(r.armL, -1.57 - k * 0.4, 0, 0);
      set(r.armR, -1.57 - k * 0.4, 0, 0);
    },
  }),
  boxer: (i) => {
    const k = i.k ?? 0;
    const left = Math.floor(i.t * 5) % 2 === 0;
    return {
      roll: S(i.t * 5) * 0.06,
      limbs: (r) => {
        set(r.armL, left ? -1.6 - k * 0.3 : -2.2, 0, -0.5);
        set(r.armR, left ? -2.2 : -1.6 - k * 0.3, 0, 0.5);
      },
    };
  },
  double_hand: (i) => ({
    pitch: 0.18 + (i.k ?? 0) * 0.1,
    limbs: (r) => {
      set(r.armL, -1.5 - (i.k ?? 0) * 0.3, 0, 0.12);
      set(r.armR, -1.5 - (i.k ?? 0) * 0.3, 0, -0.12);
    },
  }),
  cartoon: (i) => ({
    limbs: (r) => {
      const st = 1 + (i.k ?? 0) * 0.7;
      r.armL?.scale.set(1, st, 1);
      r.armR?.scale.set(1, st, 1);
    },
  }),
  ninja_palm: (i) => ({
    y: -0.05,
    limbs: (r) => {
      set(r.armR, -1.6 - (i.k ?? 0) * 0.35, 0, 0.1);
      set(r.armL, 0.6, 0, 0.4);
      set(r.legL, 0.5, 0, -0.1);
      set(r.legR, -0.5, 0, 0.1);
    },
  }),
  shoulder: (i) => ({
    yaw: 0.8,
    roll: 0.12 + (i.k ?? 0) * 0.12,
    limbs: (r) => {
      set(r.armL, -0.3, 0, -0.1);
      set(r.armR, -0.4, 0, 0.6);
    },
  }),
};

// ───────── victory animations (anim = victory) ─────────
const VICTORY: Record<string, Style> = {
  victory_dance: (i) => ({
    roll: S(i.t * 6) * 0.18,
    y: Math.abs(S(i.t * 6)) * 0.08,
    limbs: (r) => {
      set(r.armL, -2.5 + S(i.t * 6) * 0.6, 0, -0.4);
      set(r.armR, -0.6 - S(i.t * 6) * 0.6, 0, 0.4);
      set(r.legL, S(i.t * 6) * 0.3);
      set(r.legR, -S(i.t * 6) * 0.3);
    },
  }),
  golden_crown: (i) => {
    spark(i, 1.9, ['#ffd23f', '#fff6b0'], 6, 0.3, 0.8);
    return {
      pitch: -0.1,
      limbs: (r) => {
        set(r.armL, -2.9, 0, -0.2);
        set(r.armR, -2.9, 0, 0.2);
      },
    };
  },
  champion_pose: () => ({
    pitch: -0.12,
    limbs: (r) => {
      set(r.armL, -1.6, 0, -1.3);
      set(r.armR, -1.6, 0, 1.3);
      set(r.legL, 0, 0, -0.15);
      set(r.legR, 0, 0, 0.15);
    },
  }),
  confetti: (i) => {
    spark(i, 1.6, ['#ff4f6d', '#ffd23f', '#3ddc84', '#3d8bff'], 10, 0.5, 2);
    return { y: Math.max(0, S(i.t * 5)) * 0.35, limbs: (r) => (set(r.armL, -2.9, 0, -0.3), set(r.armR, -2.9, 0, 0.3)) };
  },
  robot_dance: (i) => ({
    yaw: q(S(i.t * 2), 0.5) * 0.4,
    limbs: (r) => {
      const a = q(S(i.t * 4), 0.5);
      set(r.armL, -1.57, 0, -0.2 + a * 0.6);
      set(r.armR, -1.57 * Math.abs(a), 0, 0.2);
    },
  }),
  bow: (i) => ({
    pitch: Math.max(0, S(i.t * 2)) * 0.8,
    limbs: (r) => {
      set(r.armR, -0.9 * Math.max(0, S(i.t * 2)), 0, 0.6);
      set(r.armL, 0.5, 0, 0.2);
    },
  }),
  floating_throne: (i) => {
    spark(i, 0.3, ['#b388ff', '#ffd23f'], 4, 0.25, 0.5);
    return {
      y: 0.4 + S(i.t * 2) * 0.06,
      limbs: (r) => {
        set(r.legL, -1.45);
        set(r.legR, -1.45);
        set(r.armL, -0.4, 0, -0.4);
        set(r.armR, -0.4, 0, 0.4);
      },
    };
  },
  fireworks: (i) => {
    spark(i, 2.6, i.t % 2 > 1 ? ['#ff4f6d', '#ffd23f'] : ['#3d8bff', '#b46bff'], 18, 0.6, 2.4);
    return { limbs: (r) => (set(r.armL, -2.8, 0, -0.5), set(r.armR, -2.8, 0, 0.5)) };
  },
  backflip: (i) => {
    const c = (i.t % 1.4) / 1.4;
    const flip = c < 0.5 ? c / 0.5 : 0;
    return { y: S(flip * Math.PI) * 0.7, pitch: -flip * Math.PI * 2, limbs: (r) => (set(r.legL, -flip * 1.2), set(r.legR, -flip * 1.2)) };
  },
  royal_salute: () => ({
    pitch: -0.05,
    limbs: (r) => {
      set(r.armR, -2.6, 0, 1.1);
      set(r.armL, 0, 0, -0.05);
    },
  }),
  level_twenty: (i) => {
    spark(i, 0.1, ['#fff3c4', '#ffd23f'], 8, 0.2, 0.4);
    return { yaw: i.t * 2, limbs: (r) => (set(r.armL, -2.9, 0, -0.3), set(r.armR, -2.9, 0, 0.3)) };
  },
};

// ───────── emotes (anim = emote) ─────────
const EMOTE: Record<string, Style> = {
  wave: (i) => ({ limbs: (r) => set(r.armR, -2.7, 0, 0.6 + S(i.t * 12) * 0.4) }),
  laugh: (i) => ({ pitch: -0.15 + S(i.t * 20) * 0.05, y: Math.abs(S(i.t * 10)) * 0.03, limbs: (r) => (set(r.armL, -0.4, 0, -0.3), set(r.armR, -0.6, 0, 0.5)) }),
  clap: (i) => {
    const c = Math.abs(S(i.t * 10));
    return { limbs: (r) => (set(r.armL, -1.4, 0, 0.3 + c * 0.6 - 0.6), set(r.armR, -1.4, 0, -0.3 - c * 0.6 + 0.6)) };
  },
  heart: (i) => {
    spark(i, 1.8, ['#ff4f9a', '#ff80ab'], 3, 0.4, 0.5);
    return { limbs: (r) => (set(r.armL, -2.6, 0, 0.6), set(r.armR, -2.6, 0, -0.6)) };
  },
  dance: (i) => ({ roll: S(i.t * 8) * 0.2, y: Math.abs(S(i.t * 8)) * 0.1, limbs: (r) => (set(r.armL, -2.6, 0, -0.5 + S(i.t * 8) * 0.4), set(r.armR, -2.6, 0, 0.5 + S(i.t * 8) * 0.4)) }),
  facepalm: (i) => ({ pitch: 0.25, limbs: (r) => set(r.armR, -2.0, 0, -0.75 + S(i.t * 3) * 0.05) }),
  flex: (i) => ({ pitch: -0.08, y: Math.abs(S(i.t * 3)) * 0.02, limbs: (r) => (set(r.armL, -1.6, 0, -1.35 - S(i.t * 6) * 0.1), set(r.armR, -1.6, 0, 1.35 + S(i.t * 6) * 0.1)) }),
  salute: () => ({ limbs: (r) => set(r.armR, -2.6, 0, 1.1) }),
  gg: (i) => {
    spark(i, 2.0, ['#3ddc84', '#ffffff'], 4, 0.45, 0.6);
    return { limbs: (r) => (set(r.armL, -2.9, 0, -0.2), set(r.armR, -2.9, 0, 0.2)), y: Math.abs(S(i.t * 5)) * 0.06 };
  },
  shrug: (i) => ({ y: Math.max(0, S(i.t * 3)) * 0.03, limbs: (r) => (set(r.armL, -0.6, 0, -0.9), set(r.armR, -0.6, 0, 0.9)) }),
  thumbs_up: () => ({ limbs: (r) => (set(r.armR, -1.9, 0, 0.2), set(r.armL, 0, 0, -0.06)) }),
  evil_laugh: (i) => {
    spark(i, 1.2, ['#7c4dff', '#4a148c'], 4, 0.3, 0.7);
    return { pitch: -0.2, limbs: (r) => (set(r.armL, -1.2, 0, 0.55 + S(i.t * 14) * 0.1), set(r.armR, -1.2, 0, -0.55 - S(i.t * 14) * 0.1)) };
  },
};

const key = (id: string | null | undefined) => (id ? id.slice(id.indexOf('.') + 1) : 'default');
const none: Style = () => ({});
export const MOTION_TABLES = { walk: WALK, run: RUN, push: PUSH, victory: VICTORY, emote: EMOTE };

/**
 * How much of the base leg swing a walk / run style really uses (and its own phase multiplier), so the shared gait
 * can pick a cadence where the planted foot keeps pace with the ground (P14.2). Styles not listed use the default
 * legs (1). Moonwalk, penguin, ghost and cartoon slide / float / spin on purpose.
 */
export const LEG_GAIT: Record<string, { gain: number; phase?: number }> = {
  'walk.zombie': { gain: 0.5 },
  'walk.sneaky': { gain: 1.1, phase: 0.6 },
  'walk.royal': { gain: 0.6 },
  'walk.cowboy': { gain: 0.8 },
  'walk.prancing': { gain: 0.55 },
  'walk.military': { gain: 0.95 },
  'walk.penguin': { gain: 0.25 },
};
export function legGaitFor(look: Loadout | null, running: boolean): { gain: number; phase: number } {
  const id = running ? look?.run : look?.walk;
  const g = id ? LEG_GAIT[id] : undefined;
  return { gain: g?.gain ?? 1, phase: g?.phase ?? 1 };
}

/** The motion style of a look: picks the walk / run / push / victory / emote style by animation. */
export function motionFor(look: Loadout | null): MotionStyle {
  const walk = WALK[key(look?.walk)] ?? none;
  const run = RUN[key(look?.run)] ?? none;
  const push = PUSH[key(look?.push)] ?? none;
  const victory = VICTORY[key(look?.victory)] ?? none;
  const emote = EMOTE[key(look?.emote)] ?? EMOTE.wave;
  // P14.1: costumes have their own idle (robot servo steps, ghost hover …).
  const idle = look?.costume ? COSTUMES[key(look.costume)]?.idle : undefined;
  return {
    apply(i) {
      switch (i.anim) {
        case 'walk':
          return walk(i);
        case 'run':
        case 'sprint':
          return run(i);
        case 'push':
          return push(i);
        case 'victory':
          return victory(i);
        case 'emote':
          return emote(i);
        case 'idle':
          return idle ? idle(i.t) : {};
        default:
          return {};
      }
    },
  };
}
