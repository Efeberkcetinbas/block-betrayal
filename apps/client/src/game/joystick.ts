/** Pure joystick math for Mobile Controls 2.0 (unit-tested in joystick.test.ts). */
export const JOY_DEADZONE = 0.12;
/** Thumb travel (px) for full speed at sensitivity 1. */
export const JOY_RADIUS = 58;

/**
 * Maps a thumb offset (px from where it landed) to a movement vector: clamped to length 1, zero inside
 * the dead zone, rescaled so speed ramps smoothly from the dead-zone edge. Higher sensitivity = full
 * speed with a smaller thumb movement.
 */
export function joystickVector(dxPx: number, dyPx: number, sensitivity = 1): { x: number; y: number; knobX: number; knobY: number } {
  const radius = JOY_RADIUS / Math.max(0.1, sensitivity);
  let dx = dxPx / radius;
  let dy = dyPx / radius;
  const len = Math.hypot(dx, dy);
  if (len > 1) {
    dx /= len;
    dy /= len;
  }
  const m = Math.min(1, len);
  if (m < JOY_DEADZONE) return { x: 0, y: 0, knobX: dx, knobY: dy };
  const k = (m - JOY_DEADZONE) / (1 - JOY_DEADZONE) / m;
  return { x: dx * k, y: dy * k, knobX: dx, knobY: dy };
}
