import type { MapId } from '@bb/shared';
import type { Quality } from '../../store/settings';
import { ParticlePool } from './ParticlePool';

/**
 * World Trail System — presentation only (never touches rules, speed or the network).
 *
 * Emission is tied to the character's REAL ground speed: nothing when idle, light when walking, more
 * when running, most when sprinting (particles per block travelled grows with speed). Particles spawn
 * BEHIND the feet, only over a standing block, never while falling, and fade on their own.
 * One fixed-size pool (same ParticlePool shader → no new program; draw range 0 = no draw call when
 * empty), a per-quality cap and a global emission budget (token bucket) keep the cost bounded.
 */
export interface TrailTheme {
  /** Particles per block travelled at walk / sprint speed (interpolated by speed). */
  perBlockWalk: number;
  perBlockSprint: number;
  colors: string[];
  colorEnd: string;
  size: [number, number];
  life: [number, number];
  /** Initial upward speed and gravity (negative gravity = rises). */
  vy: [number, number];
  gravity: number;
  drag: number;
  alpha: number;
  /** 0 soft, 1 pixel, 2 streak. */
  shape: 0 | 1 | 2;
  /** Sideways scatter of the spawn point. */
  spread: number;
}

/** One theme per existing world (maps.ts WORLDS: grass, lava, frozen, cyber, desert, space). */
export const TRAIL_THEMES: Record<MapId, TrailTheme> = {
  // Grass: little clumps of grass and dirt kicked up, falling back.
  grass: { perBlockWalk: 3, perBlockSprint: 6, colors: ['#5fbf3a', '#3f9a2a', '#8a6a3a'], colorEnd: '#4a7a2a', size: [0.17, 0.1], life: [0.4, 0.65], vy: [0.6, 1.1], gravity: 4.5, drag: 1.5, alpha: 0.95, shape: 1, spread: 0.1 },
  // Lava: hot embers that rise and cool down.
  lava: { perBlockWalk: 3, perBlockSprint: 6.5, colors: ['#ffb347', '#ff7a1a', '#ff4a1a'], colorEnd: '#5a1a0a', size: [0.18, 0.05], life: [0.55, 0.95], vy: [0.5, 1.0], gravity: -0.6, drag: 1.2, alpha: 1, shape: 0, spread: 0.12 },
  // Frozen: frost dust + sparkles that hang in the air.
  frozen: { perBlockWalk: 3, perBlockSprint: 6.5, colors: ['#ffffff', '#d8f2ff', '#a8dcff'], colorEnd: '#bfe9ff', size: [0.16, 0.3], life: [0.55, 0.95], vy: [0.15, 0.4], gravity: 0.3, drag: 2.5, alpha: 0.85, shape: 0, spread: 0.14 },
  // Cyber: neon pixels that blink out.
  cyber: { perBlockWalk: 3, perBlockSprint: 6, colors: ['#3ef2ff', '#ff3ed8', '#7a5cff'], colorEnd: '#1a1a4a', size: [0.16, 0.06], life: [0.35, 0.6], vy: [0.1, 0.35], gravity: 0, drag: 3, alpha: 1, shape: 1, spread: 0.1 },
  // Desert: sand dust clouds that grow and settle.
  desert: { perBlockWalk: 2.6, perBlockSprint: 5.5, colors: ['#e3c68a', '#d6b06a', '#c99a55'], colorEnd: '#e8d4a8', size: [0.24, 0.55], life: [0.55, 0.9], vy: [0.15, 0.35], gravity: 0.2, drag: 2.2, alpha: 0.6, shape: 0, spread: 0.12 },
  // Space: star dust that drifts away weightlessly.
  space: { perBlockWalk: 2.6, perBlockSprint: 5.5, colors: ['#ffffff', '#c9b6ff', '#8fd8ff'], colorEnd: '#5a3a9a', size: [0.15, 0.05], life: [0.6, 1.1], vy: [0.05, 0.2], gravity: -0.05, drag: 0.6, alpha: 1, shape: 0, spread: 0.16 },
};

/** Pool size and global emission budget (particles / s for ALL visible characters) per quality. */
export const TRAIL_BUDGET: Record<Quality, { cap: number; perSecond: number; density: number }> = {
  low: { cap: 96, perSecond: 40, density: 0.45 },
  medium: { cap: 180, perSecond: 80, density: 0.75 },
  high: { cap: 300, perSecond: 140, density: 1 },
  ultra: { cap: 420, perSecond: 200, density: 1.25 },
};

/** Speeds (blocks / s) from MOVE_CONFIG normal preset: walk ≈ 2.7, sprint ≈ 4.05. Below IDLE: no trail. */
export const TRAIL_IDLE_SPEED = 0.3;
const WALK = 2.7;
const SPRINT = 4.05;

export interface TrailSample {
  /** World position of the feet and the movement direction (unit vector, world xz). */
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  /** Real ground speed (blocks / s). */
  speed: number;
  /** Is the spawn point over a standing block? (never over the void) */
  standing: (wx: number, wz: number) => boolean;
}

/** Particles per second for a speed (exported for tests: idle 0, rises monotonically with speed). */
export function trailRate(theme: TrailTheme, speed: number, density = 1): number {
  if (speed < TRAIL_IDLE_SPEED) return 0;
  const k = Math.max(0, Math.min(1, (speed - WALK * 0.6) / (SPRINT - WALK * 0.6)));
  return speed * (theme.perBlockWalk + (theme.perBlockSprint - theme.perBlockWalk) * k) * density;
}

export class TrailEmitter {
  readonly pool: ParticlePool;
  private acc = new Map<string, number>();
  private tokens: number;
  private budget: { cap: number; perSecond: number; density: number };
  private rnd = Math.random;
  /** Emitted / skipped counters (Lab + tests). */
  emitted = 0;
  skippedVoid = 0;
  skippedBudget = 0;

  constructor(quality: Quality) {
    this.budget = TRAIL_BUDGET[quality];
    this.tokens = this.budget.perSecond;
    this.pool = new ParticlePool(this.budget.cap, false);
    this.pool.points.renderOrder = 10;
  }

  /** Refill the global budget (once per frame). */
  tick(dt: number) {
    this.tokens = Math.min(this.budget.perSecond * 0.5, this.tokens + this.budget.perSecond * dt);
    this.pool.update(dt);
  }

  emit(owner: string, mapId: MapId, s: TrailSample, dt: number) {
    const theme = TRAIL_THEMES[mapId] ?? TRAIL_THEMES.grass;
    const rate = trailRate(theme, s.speed, this.budget.density);
    if (rate <= 0) {
      this.acc.set(owner, 0);
      return;
    }
    let a = (this.acc.get(owner) ?? 0) + rate * dt;
    while (a >= 1) {
      a -= 1;
      if (this.tokens < 1) {
        this.skippedBudget++;
        continue;
      }
      const side = (this.rnd() - 0.5) * 2 * theme.spread;
      // Behind the feet (opposite the movement direction), scattered sideways.
      const back = 0.18 + this.rnd() * 0.12;
      const wx = s.x - s.dirX * back - s.dirZ * side;
      const wz = s.z - s.dirZ * back + s.dirX * side;
      if (!s.standing(wx, wz)) {
        this.skippedVoid++;
        continue;
      }
      this.tokens -= 1;
      this.emitted++;
      const r = this.rnd;
      const lerp = (v: [number, number]) => v[0] + (v[1] - v[0]) * r();
      this.pool.spawn({
        x: wx,
        y: 0.04,
        z: wz,
        vx: -s.dirX * 0.25 * r() + (r() - 0.5) * 0.2,
        vy: lerp(theme.vy),
        vz: -s.dirZ * 0.25 * r() + (r() - 0.5) * 0.2,
        life: lerp(theme.life),
        size: theme.size[0],
        sizeEnd: theme.size[1],
        color: theme.colors[Math.floor(r() * theme.colors.length)],
        colorEnd: theme.colorEnd,
        alpha: theme.alpha,
        alphaEnd: 0,
        gravity: theme.gravity,
        drag: theme.drag,
        shape: theme.shape,
      });
    }
    this.acc.set(owner, a);
  }

  /** Secret phase starts: drop every trail particle (only your own new trail appears from now on). */
  clear() {
    this.pool.clear();
    this.acc.clear();
  }

  get active() {
    return this.pool.active;
  }

  dispose() {
    this.pool.dispose();
  }
}
