/**
 * Real-time movement — the single source of truth for physics.
 *
 * The same deterministic `stepMovement` runs on the server (authoritative), in the
 * client (prediction + reconciliation) and for bots. Clients only ever send INPUTS
 * (a direction vector and a sprint flag); positions are always computed here.
 *
 * Units: 1 = one block. Block (i, j) covers [i-0.5, i+0.5] × [j-0.5, j+0.5].
 */
import type { BoardInfo } from './rules';

/** Central movement configuration. All speeds are blocks per second. */
export const MOVE_CONFIG = {
  /** Fixed simulation rate shared by client prediction and server. */
  tickRate: 20,
  /** Walking speed presets selectable in room settings. */
  speeds: { slow: 2.0, normal: 2.6, fast: 3.2 },
  defaultSpeed: 'normal' as const,
  sprintMultiplier: 1.5,
  /** Seconds of continuous sprint with a full bar. */
  staminaMax: 3,
  /** Stamina regained per second when not sprinting (full bar in 4 s). */
  staminaRegenPerSec: 0.75,
  /** Pause after sprinting before stamina starts to regenerate. */
  staminaRegenDelay: 0.4,
  /** Acceleration / deceleration (blocks/s²) for smooth starts and stops. */
  acceleration: 16,
  deceleration: 20,
  /** Radius of the character's footprint used for support checks. */
  footRadius: 0.12,
  /** Inputs the server accepts ahead of real time (absorbs network jitter). */
  inputBurst: 6,
  /** Max inputs per network message. */
  maxInputsPerMessage: 12,
} as const;

export type SpeedPreset = keyof typeof MOVE_CONFIG.speeds;
export const SPEED_PRESETS = Object.keys(MOVE_CONFIG.speeds) as SpeedPreset[];
export const TICK_MS = 1000 / MOVE_CONFIG.tickRate;
export const TICK_DT = 1 / MOVE_CONFIG.tickRate;

export interface MoveState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  stamina: number;
  /** Seconds left before stamina regenerates. */
  regenDelay: number;
  sprinting: boolean;
  fallen: boolean;
}

/** One fixed-step input. `x`/`y` are the desired direction in board axes (|v| ≤ 1). */
export interface MoveInput {
  s: number;
  x: number;
  y: number;
  r: boolean;
}

export interface MoveRules {
  speed: number;
  sprintEnabled: boolean;
  board: BoardInfo;
}

export const initialMoveState = (x: number, y: number): MoveState => ({
  x,
  y,
  vx: 0,
  vy: 0,
  stamina: MOVE_CONFIG.staminaMax,
  regenDelay: 0,
  sprinting: false,
  fallen: false,
});

const walkable = (cx: number, cy: number, board: BoardInfo) =>
  cx >= 0 && cy >= 0 && cx < board.size && cy < board.size && !board.holes.has(`${cx},${cy}`);

/**
 * A character stands while any walkable block touches its footprint circle.
 * Small visual gaps between blocks never matter; destroyed blocks and the void do.
 */
export function isSupported(x: number, y: number, board: BoardInfo, r: number = MOVE_CONFIG.footRadius): boolean {
  for (let cx = Math.round(x - r); cx <= Math.round(x + r); cx++) {
    for (let cy = Math.round(y - r); cy <= Math.round(y + r); cy++) {
      if (!walkable(cx, cy, board)) continue;
      const dx = Math.max(Math.abs(x - cx) - 0.5, 0);
      const dy = Math.max(Math.abs(y - cy) - 0.5, 0);
      if (dx * dx + dy * dy <= r * r) return true;
    }
  }
  return false;
}

/** Clamp an input direction to the unit disc (diagonals are never faster). */
export function normalizeInput(x: number, y: number): [number, number] {
  const fx = Number.isFinite(x) ? x : 0;
  const fy = Number.isFinite(y) ? y : 0;
  const len = Math.hypot(fx, fy);
  return len > 1 ? [fx / len, fy / len] : [fx, fy];
}

/** Advance one fixed tick. Pure and deterministic. */
export function stepMovement(s: MoveState, input: MoveInput, rules: MoveRules, dt: number = TICK_DT): MoveState {
  if (s.fallen) return s;
  const [ix, iy] = normalizeInput(input.x, input.y);
  const amount = Math.hypot(ix, iy);
  const moving = amount > 0.05;
  const sprinting = rules.sprintEnabled && input.r && moving && s.stamina > 0;

  let stamina = s.stamina;
  let regenDelay = s.regenDelay;
  if (sprinting) {
    stamina = Math.max(0, stamina - dt);
    regenDelay = MOVE_CONFIG.staminaRegenDelay;
  } else if (regenDelay > 0) {
    regenDelay = Math.max(0, regenDelay - dt);
  } else {
    stamina = Math.min(MOVE_CONFIG.staminaMax, stamina + MOVE_CONFIG.staminaRegenPerSec * dt);
  }

  const max = rules.speed * (sprinting ? MOVE_CONFIG.sprintMultiplier : 1);
  const tx = moving ? ix * max : 0;
  const ty = moving ? iy * max : 0;
  let dvx = tx - s.vx;
  let dvy = ty - s.vy;
  const dvLen = Math.hypot(dvx, dvy);
  const speeding = Math.hypot(tx, ty) > Math.hypot(s.vx, s.vy);
  const limit = (speeding ? MOVE_CONFIG.acceleration : MOVE_CONFIG.deceleration) * dt;
  if (dvLen > limit) {
    dvx = (dvx / dvLen) * limit;
    dvy = (dvy / dvLen) * limit;
  }
  let vx = s.vx + dvx;
  let vy = s.vy + dvy;
  // Hard cap: never faster than the allowed top speed for this tick.
  const cap = rules.speed * MOVE_CONFIG.sprintMultiplier;
  const vLen = Math.hypot(vx, vy);
  if (vLen > cap) {
    vx = (vx / vLen) * cap;
    vy = (vy / vLen) * cap;
  }
  if (!moving && Math.hypot(vx, vy) < 0.01) {
    vx = 0;
    vy = 0;
  }
  const x = s.x + vx * dt;
  const y = s.y + vy * dt;
  const fallen = !isSupported(x, y, rules.board);
  return { x, y, vx, vy, stamina, regenDelay, sprinting, fallen };
}

/** Round to keep payloads small and deterministic across the wire. */
export const q = (n: number) => Math.round(n * 1e4) / 1e4;

export function quantize(s: MoveState): MoveState {
  return { ...s, x: q(s.x), y: q(s.y), vx: q(s.vx), vy: q(s.vy), stamina: q(s.stamina), regenDelay: q(s.regenDelay) };
}
