import type * as THREE from 'three';

/**
 * Gait + pose blending (P14.2). Pure presentation: nothing here feeds back into position, speed or the hitbox
 * (those come from the shared physics / server). Kept free of React so it can be unit-tested.
 *
 * Foot sync: a leg of length L swinging ±amp around the hip moves the planted foot back by 2·L·sin(amp) per half
 * cycle. With leg phase rate ω (rad/s) a half cycle lasts π/ω, so the foot's mean ground speed is
 * 2·L·sin(amp)·ω/π. Choosing ω = π·v / (2·L·sin(amp)) makes it equal the body speed v → no sliding.
 */
export const LEG_LEN = 0.36; // hip (leg group at y 0.36) to sole (y −0.36 in the leg group)
export const MAX_STRIDE_RATE = 30;

/** Leg swing (radians) for a ground speed — continuous, so the cadence never jumps between walk and run. */
export function gaitAmp(speed: number, sprinting: boolean): number {
  if (speed < 0.15) return 0;
  const base = Math.min(0.85, 0.3 + speed * 0.19); // 1.6 b/s → 0.60, 2.7 → 0.81, 3.2 → 0.85
  return sprinting ? Math.min(1.12, base + 0.25) : base; // sprint: longer, more driven strides
}

/**
 * Leg phase rate (rad/s) for a ground speed and leg swing. `legGain` = how much of the base swing a motion style's
 * legs actually use (zombie shuffle 0.5, royal 0.6 …), `phase` = its own phase multiplier (sneaky 0.6).
 */
export function strideRate(speed: number, amp: number, legGain = 1, phase = 1): number {
  if (speed < 0.05 || amp <= 0) return 0;
  const eff = Math.min(1.3, Math.max(0.12, amp * legGain));
  return Math.min(MAX_STRIDE_RATE, (Math.PI * speed) / (2 * LEG_LEN * Math.sin(eff) * phase));
}

/** Planted-foot ground speed / body speed (1 = no sliding). Used by the tests and the Lab readout. */
export function footSlipRatio(speed: number, amp: number, rate: number, legGain = 1, phase = 1): number {
  if (speed <= 0) return 1;
  return (2 * LEG_LEN * Math.sin(Math.min(1.3, amp * legGain)) * rate * phase) / Math.PI / speed;
}

/** Wrap a − b into (−π, π]. */
const wrap = (d: number) => Math.atan2(Math.sin(d), Math.cos(d));

export interface Blendable {
  rotation: THREE.Euler;
  position: THREE.Vector3;
}
/**
 * Pose blending: when the pose key changes (move → push, push → teeter, idle → walk, panic → fall …) the limbs and
 * body ease from where they were to the new animation over `dur` seconds instead of snapping. Inside one pose the
 * animation runs untouched (fast swings stay crisp).
 */
export class PoseBlend {
  key = '';
  w = 1;
  private from = new Float32Array(0);
  private last = new Float32Array(0);
  constructor(private dur = 0.16) {}

  /** Call AFTER all animation for this frame was applied to `parts` (null entries are skipped). */
  apply(parts: readonly (Blendable | null | undefined)[], key: string, dt: number, dur = this.dur) {
    const n = parts.length * 4;
    if (this.last.length !== n) {
      this.last = new Float32Array(n);
      this.from = new Float32Array(n);
      this.key = '';
    }
    if (key !== this.key) {
      if (this.key) {
        this.from.set(this.last);
        this.w = 0;
      }
      this.key = key;
    }
    if (this.w < 1) {
      this.w = Math.min(1, this.w + dt / Math.max(0.01, dur));
      const e = this.w * this.w * (3 - 2 * this.w);
      parts.forEach((p, i) => {
        if (!p) return;
        const f = this.from;
        const o = i * 4;
        const r = p.rotation;
        r.set(f[o] + wrap(r.x - f[o]) * e, f[o + 1] + wrap(r.y - f[o + 1]) * e, f[o + 2] + wrap(r.z - f[o + 2]) * e);
        p.position.y = f[o + 3] + (p.position.y - f[o + 3]) * e;
      });
    }
    parts.forEach((p, i) => {
      if (!p) return;
      const o = i * 4;
      this.last[o] = p.rotation.x;
      this.last[o + 1] = p.rotation.y;
      this.last[o + 2] = p.rotation.z;
      this.last[o + 3] = p.position.y;
    });
  }
}
