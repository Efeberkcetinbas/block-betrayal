import type { Loadout } from '@bb/shared';
import type { CharacterRefs } from '../three/Characters';

/**
 * Motion styles (walk / run / push / victory / emote cosmetics). A style only adds VISUAL offsets to
 * the procedural animation — never root motion, speed or push power (positions come from the server).
 */
export interface MotionInput {
  anim: string;
  t: number;
  stride: number;
  amp: number;
  el: number;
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
export interface MotionStyle {
  apply(i: MotionInput): MotionOutput;
}

const none: MotionStyle = { apply: () => ({}) };

export function motionFor(_look: Loadout | null): MotionStyle {
  return none;
}
