import type * as THREE from 'three';
import type { Cell, DestructionEffectId } from '@bb/shared';
import type { EffectBudget, Rand } from './config';
import type { DebrisSystem } from './DebrisSystem';
import type { LightningGenerator, LightPool, ShockwaveRenderer } from './Fx';
import type { ParticlePool } from './ParticlePool';

/** Intact visual of one target block (shown until t = 0, then hidden by the manager — never by an effect). */
export interface TargetBlock {
  cell: Cell;
  x: number;
  z: number;
  group: THREE.Group;
  top: THREE.Mesh;
  body: THREE.Mesh;
  crack: THREE.Mesh;
}

export interface EffectContext {
  rand: Rand;
  /** Target cells in world space (block top at y = 0). */
  cells: TargetBlock[];
  center: { x: number; z: number };
  /** Radius around `center` that covers all target cells. */
  spread: number;
  budget: EffectBudget;
  /** Additive particles (sparks, fire, energy). */
  glow: ParticlePool;
  /** Alpha-blended particles (dust, smoke). */
  smoke: ParticlePool;
  debris: DebrisSystem;
  rings: ShockwaveRenderer;
  bolt: LightningGenerator;
  lights: LightPool;
  /** World colours. */
  palette: { top: string; side: string; debris: string };
  reducedFlash: boolean;
  /** Density-scaled count (quality), at least `min`. */
  count(n: number, min?: number): number;
  /** Adds an object owned by this effect instance; disposed (geometry + material) at cleanup. */
  own<T extends THREE.Object3D>(o: T): T;
  /** Registers a material/geometry created by the effect for disposal at cleanup. */
  track<T extends { dispose(): void }>(r: T): T;
}

export interface EffectInstance {
  /** t: seconds relative to the logical break (negative = anticipation). */
  update(t: number, dt: number): void;
  /** Called exactly once when t crosses 0 (or immediately if the effect starts late). */
  impact(): void;
}

export interface EffectDef {
  id: DestructionEffectId;
  /** Camera shake amplitude at impact (scaled down for reduced motion / many blocks). */
  shake: number;
  /** Colour of the shared impact flash. */
  flash: string;
  /** Seconds before impact when the effect's own build-up should start (≤ EFFECT_TIMING.anticipation). */
  lead: number;
  create(ctx: EffectContext): EffectInstance;
}

/** Common helper: fragments of a block, sized randomly. */
export function blockFragments(ctx: EffectContext, b: TargetBlock, o: { n: number; kind?: 'solid' | 'glow' | 'glass'; colors: string[]; speed: number; up: number; size: [number, number]; life?: number; gravity?: number }) {
  const r = ctx.rand;
  const n = ctx.count(o.n * 1.3, 3);
  for (let i = 0; i < n; i++) {
    const s = r.range(o.size[0], o.size[1]) * 1.3;
    const ox = r.range(-0.4, 0.4);
    const oz = r.range(-0.4, 0.4);
    const oy = r.range(-1.0, -0.05);
    ctx.debris.spawn(
      {
        kind: o.kind ?? 'solid',
        x: b.x + ox,
        y: oy,
        z: b.z + oz,
        vx: ox * o.speed + r.range(-0.4, 0.4),
        vy: o.up * r.range(0.5, 1.2),
        vz: oz * o.speed + r.range(-0.4, 0.4),
        sx: s,
        sy: s * r.range(0.6, 1.3),
        sz: s * r.range(0.7, 1.2),
        color: r.pick(o.colors),
        life: (o.life ?? 1.6) * r.range(0.75, 1.15),
        gravity: o.gravity ?? 9.8,
      },
      r.next,
    );
  }
}
