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
  /** Personal trails: cycle colours over time (rainbow) / sideways flutter / spawn height. */
  cycle?: boolean;
  wobble?: number;
  y?: number;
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

/**
 * Personal trail cosmetics (Party Royale P6): replace the world theme for the wearer only. Same pool,
 * same budget and the same rules (own trail only in the secret phase, nothing over the void).
 */
export const PERSONAL_TRAILS: Record<string, TrailTheme> = {
  fire: { perBlockWalk: 3.5, perBlockSprint: 7, colors: ['#ffd600', '#ff9100', '#ff3d00'], colorEnd: '#4a1000', size: [0.22, 0.04], life: [0.45, 0.8], vy: [0.9, 1.6], gravity: -0.8, drag: 1.4, alpha: 1, shape: 0, spread: 0.12 },
  ice: { perBlockWalk: 3, perBlockSprint: 6, colors: ['#ffffff', '#cdefff', '#8fd3ff'], colorEnd: '#5ab0ff', size: [0.12, 0.04], life: [0.35, 0.6], vy: [0.4, 0.8], gravity: 5, drag: 1.5, alpha: 1, shape: 1, spread: 0.1 },
  rainbow: { perBlockWalk: 4, perBlockSprint: 8, colors: ['#ff4040'], colorEnd: '#ffffff', size: [0.2, 0.12], life: [0.5, 0.8], vy: [0.1, 0.25], gravity: 0, drag: 3, alpha: 0.9, shape: 0, spread: 0.04, cycle: true },
  neon: { perBlockWalk: 3.5, perBlockSprint: 7, colors: ['#00e5ff', '#ff2bd6'], colorEnd: '#2a0a4a', size: [0.14, 0.04], life: [0.3, 0.5], vy: [0.05, 0.15], gravity: 0, drag: 4, alpha: 1, shape: 2, spread: 0.06 },
  cosmic: { perBlockWalk: 3, perBlockSprint: 6, colors: ['#b388ff', '#82b1ff', '#ffffff'], colorEnd: '#311b92', size: [0.13, 0.03], life: [0.7, 1.2], vy: [0.2, 0.5], gravity: -0.2, drag: 0.8, alpha: 1, shape: 0, spread: 0.2 },
  lightning: { perBlockWalk: 5, perBlockSprint: 10, colors: ['#ffffff', '#9fe0ff'], colorEnd: '#3d8bff', size: [0.1, 0.02], life: [0.12, 0.25], vy: [0.2, 1.2], gravity: 0, drag: 6, alpha: 1, shape: 2, spread: 0.25 },
  flower: { perBlockWalk: 2.5, perBlockSprint: 5, colors: ['#ff7bc0', '#ffb3d9', '#ffffff'], colorEnd: '#ff4f9a', size: [0.11, 0.08], life: [0.8, 1.3], vy: [0.5, 0.9], gravity: 0.9, drag: 2.5, alpha: 1, shape: 1, spread: 0.15, wobble: 0.6 },
  golden_coins: { perBlockWalk: 2.5, perBlockSprint: 5, colors: ['#ffc928', '#ffe680'], colorEnd: '#c98a00', size: [0.12, 0.1], life: [0.5, 0.7], vy: [1.4, 2.0], gravity: 7, drag: 0.8, alpha: 1, shape: 1, spread: 0.1 },
  pixel: { perBlockWalk: 3, perBlockSprint: 6, colors: ['#ff4040', '#3ddc84', '#3d8bff', '#ffd23f', '#b46bff'], colorEnd: '#111111', size: [0.14, 0.14], life: [0.4, 0.7], vy: [0, 0.05], gravity: 0, drag: 6, alpha: 1, shape: 1, spread: 0.12 },
  ghost: { perBlockWalk: 2, perBlockSprint: 4, colors: ['#e0f7ff', '#ffffff'], colorEnd: '#b0bec5', size: [0.35, 0.6], life: [0.8, 1.2], vy: [0.25, 0.4], gravity: -0.1, drag: 1.5, alpha: 0.35, shape: 0, spread: 0.08, y: 0.4 },
  butterfly: { perBlockWalk: 2, perBlockSprint: 4, colors: ['#ff8a3d', '#ffcf3d', '#ff3d8a'], colorEnd: '#ffffff', size: [0.1, 0.06], life: [0.9, 1.4], vy: [0.5, 0.8], gravity: -0.15, drag: 1.2, alpha: 1, shape: 1, spread: 0.18, wobble: 1.2 },
  music: { perBlockWalk: 1.8, perBlockSprint: 3.5, colors: ['#ffffff', '#ffd23f', '#82b1ff'], colorEnd: '#7c4dff', size: [0.13, 0.08], life: [0.9, 1.3], vy: [0.6, 0.9], gravity: -0.2, drag: 1.2, alpha: 1, shape: 0, spread: 0.12, wobble: 0.8, y: 0.3 },
  paint: { perBlockWalk: 3, perBlockSprint: 6, colors: ['#e53935', '#3d8bff', '#ffd23f', '#3ddc84'], colorEnd: '#333333', size: [0.12, 0.3], life: [0.7, 1.1], vy: [0, 0.02], gravity: 0, drag: 8, alpha: 0.9, shape: 0, spread: 0.08, y: 0.015 },
  shadow: { perBlockWalk: 3, perBlockSprint: 6, colors: ['#2a1f4a', '#160b22'], colorEnd: '#000000', size: [0.3, 0.55], life: [0.5, 0.8], vy: [0.05, 0.2], gravity: 0, drag: 2.5, alpha: 0.7, shape: 0, spread: 0.1 },
  cloud: { perBlockWalk: 2.4, perBlockSprint: 4.8, colors: ['#ffffff', '#f2f2f2'], colorEnd: '#e0e0e0', size: [0.28, 0.7], life: [0.6, 1.0], vy: [0.1, 0.3], gravity: -0.05, drag: 2, alpha: 0.75, shape: 0, spread: 0.14 },
  stardust: { perBlockWalk: 3.5, perBlockSprint: 7, colors: ['#ffffff', '#fff3a0', '#ffd23f'], colorEnd: '#ff9f1c', size: [0.09, 0.02], life: [0.8, 1.4], vy: [0.1, 0.35], gravity: 0.1, drag: 1.2, alpha: 1, shape: 0, spread: 0.2 },
};
const RAINBOW = ['#ff4040', '#ff9f1c', '#ffd23f', '#3ddc84', '#3d8bff', '#b46bff'];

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

  /** `personal` = equipped trail cosmetic key (e.g. 'fire'); null / 'world' = the world's theme. */
  emit(owner: string, mapId: MapId, s: TrailSample, dt: number, personal?: string | null) {
    const theme = (personal && PERSONAL_TRAILS[personal]) || TRAIL_THEMES[mapId] || TRAIL_THEMES.grass;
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
      const wob = theme.wobble ? Math.sin(performance.now() / 120 + this.emitted) * theme.wobble : 0;
      this.pool.spawn({
        x: wx,
        y: theme.y ?? 0.04,
        z: wz,
        vx: -s.dirX * 0.25 * r() + (r() - 0.5) * 0.2 + wob * -s.dirZ,
        vy: lerp(theme.vy),
        vz: -s.dirZ * 0.25 * r() + (r() - 0.5) * 0.2 + wob * s.dirX,
        life: lerp(theme.life),
        size: theme.size[0],
        sizeEnd: theme.size[1],
        color: theme.cycle ? RAINBOW[Math.floor(performance.now() / 90) % RAINBOW.length] : theme.colors[Math.floor(r() * theme.colors.length)],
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
