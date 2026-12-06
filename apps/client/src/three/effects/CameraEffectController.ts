import { useSettings } from '../../store/settings';

/**
 * Central place for camera feedback (shake, zoom punches, cinematic focus). Effects only REQUEST
 * feedback; the camera rig/shake group read it each frame. Everything is skipped when the player
 * turned camera effects off or enabled Reduced Motion. Never rotates the camera (WASD stays
 * camera-relative and predictable).
 */
interface Shake {
  amp: number;
  dur: number;
  age: number;
}
interface Punch {
  amount: number;
  dur: number;
  age: number;
}

const shakes: Shake[] = [];
const punches: Punch[] = [];

export const cinematic = {
  /** World-space point the camera should drift toward (winner, multi-elimination), or null. */
  focus: null as { x: number; z: number; weight: number } | null,
  /** Extra zoom multiplier requested by a cinematic moment (1 = none). */
  zoom: 1,
};

function allowed() {
  const s = useSettings.getState();
  return s.cameraFx && !s.reducedMotion;
}

export const cameraFx = {
  /** Controlled shake: amplitude in world units (0.02 subtle … 0.12 strong), capped. */
  shake(amp: number, dur = 0.45) {
    if (!allowed()) return;
    shakes.push({ amp: Math.min(0.14, amp), dur, age: 0 });
    if (shakes.length > 6) shakes.shift();
  },
  /** Brief zoom punch (positive = in). */
  punch(amount: number, dur = 0.35) {
    if (!allowed()) return;
    punches.push({ amount: Math.max(-0.08, Math.min(0.08, amount)), dur, age: 0 });
    if (punches.length > 4) punches.shift();
  },
  /** Current offset (call once per frame with dt). */
  sample(dt: number, out: { x: number; y: number; z: number; zoom: number }) {
    let amp = 0;
    for (let i = shakes.length - 1; i >= 0; i--) {
      const s = shakes[i];
      s.age += dt;
      if (s.age >= s.dur) {
        shakes.splice(i, 1);
        continue;
      }
      const k = 1 - s.age / s.dur;
      amp = Math.max(amp, s.amp * k * k);
    }
    let zoom = 1;
    for (let i = punches.length - 1; i >= 0; i--) {
      const p = punches[i];
      p.age += dt;
      if (p.age >= p.dur) {
        punches.splice(i, 1);
        continue;
      }
      zoom += p.amount * Math.sin((p.age / p.dur) * Math.PI);
    }
    out.x = (Math.random() - 0.5) * amp;
    out.y = (Math.random() - 0.5) * amp * 0.6;
    out.z = (Math.random() - 0.5) * amp;
    out.zoom = zoom;
    return out;
  },
  clear() {
    shakes.length = 0;
    punches.length = 0;
    cinematic.focus = null;
    cinematic.zoom = 1;
  },
  get activeShakes() {
    return shakes.length;
  },
};
