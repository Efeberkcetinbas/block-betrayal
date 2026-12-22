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
import { GameBalanceConfig } from './balance';
import { modsAt, type MoveMods, type PowerId } from './powers';

/** Movement configuration — an alias of GameBalanceConfig.movement (single source of truth). */
export const MOVE_CONFIG = GameBalanceConfig.movement;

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
  /**
   * Edge Falling OFF: cells of the map's ORIGINAL exterior (outside the grid + initial holes connected
   * to it). Movement into them is blocked like an invisible wall. Destroyed blocks, shrink and inner
   * holes are never part of it, so players still fall there. null/undefined = Edge Falling ON.
   */
  barrier?: ReadonlySet<string> | null;
  /** P15 Random Madness (LOW / SUPER STAMINA): stamina maximum of this round. Absent = MOVE_CONFIG.staminaMax. */
  staminaMax?: number;
  /** P15 Power-Up: modifiers of an active power for THIS input (see powers.ts). */
  mods?: MoveMods | null;
}

/** Rules for one input of a player with an active power (same on server and client). */
export function rulesForInput(rules: MoveRules, power: { id: PowerId; fromSeq: number } | null | undefined, seq: number): MoveRules {
  const mods = modsAt(power, seq);
  return mods ? { ...rules, mods } : rules;
}

/**
 * The original outer perimeter of a map: flood fill from outside the grid through the initial holes.
 * Holes enclosed by blocks are NOT exterior (falling into them stays possible).
 */
export function exteriorCells(size: number, initialHoles: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  const stack: [number, number][] = [];
  for (let i = 0; i < size; i++) stack.push([i, 0], [i, size - 1], [0, i], [size - 1, i]);
  while (stack.length) {
    const [x, y] = stack.pop()!;
    const k = `${x},${y}`;
    if (x < 0 || y < 0 || x >= size || y >= size || out.has(k) || !initialHoles.has(k)) continue;
    out.add(k);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return out;
}

const blockedBy = (barrier: ReadonlySet<string>, size: number, x: number, y: number) => {
  const cx = Math.round(x);
  const cy = Math.round(y);
  return cx < 0 || cy < 0 || cx >= size || cy >= size || barrier.has(`${cx},${cy}`);
};

export const initialMoveState = (x: number, y: number, staminaMax: number = MOVE_CONFIG.staminaMax): MoveState => ({
  x,
  y,
  vx: 0,
  vy: 0,
  stamina: staminaMax,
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

/**
 * The standing block that supports a position (the one whose square is closest within the foot
 * radius), or null when the position is over the void. Used by the Final Showdown check.
 */
export function supportingCell(x: number, y: number, board: BoardInfo, r: number = MOVE_CONFIG.footRadius): [number, number] | null {
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (let cx = Math.round(x - r); cx <= Math.round(x + r); cx++)
    for (let cy = Math.round(y - r); cy <= Math.round(y + r); cy++) {
      if (!walkable(cx, cy, board)) continue;
      const dx = Math.max(Math.abs(x - cx) - 0.5, 0);
      const dy = Math.max(Math.abs(y - cy) - 0.5, 0);
      const d = dx * dx + dy * dy + 1e-6 * ((x - cx) ** 2 + (y - cy) ** 2);
      if (dx * dx + dy * dy <= r * r && d < bestD) {
        bestD = d;
        best = [cx, cy];
      }
    }
  return best;
}

/**
 * Every standing block reachable on foot from `cell`. Neighbours are the 8 surrounding blocks: with
 * the foot radius a player can walk across a shared CORNER between two diagonal blocks without
 * falling (verified with stepMovement), so diagonal blocks count as reachable.
 */
export function reachableArea(board: BoardInfo, cell: readonly [number, number]): [number, number][] {
  if (!walkable(cell[0], cell[1], board)) return [];
  const seen = new Set<string>([`${cell[0]},${cell[1]}`]);
  const out: [number, number][] = [[cell[0], cell[1]]];
  for (let i = 0; i < out.length; i++) {
    const [x, y] = out[i];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const nx = x + dx;
        const ny = y + dy;
        const k = `${nx},${ny}`;
        if ((dx || dy) && !seen.has(k) && walkable(nx, ny, board)) {
          seen.add(k);
          out.push([nx, ny]);
        }
      }
  }
  return out;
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
  const mods = rules.mods ?? null;
  const smax = rules.staminaMax ?? MOVE_CONFIG.staminaMax;
  // Phase Step: a short dash in the input direction (or the current one) — never off a block (see below).
  const dash = mods?.dashMul ?? 0;
  let dx = ix;
  let dy = iy;
  if (dash && !moving) {
    const v = Math.hypot(s.vx, s.vy);
    dx = v > 0.01 ? s.vx / v : 0;
    dy = v > 0.01 ? s.vy / v : 0;
  }
  const dashing = dash > 0 && Math.hypot(dx, dy) > 0.05;
  const sprinting = !dashing && rules.sprintEnabled && input.r && moving && s.stamina > 0;

  let stamina = mods?.staminaAdd ? Math.min(smax, s.stamina + mods.staminaAdd * smax) : s.stamina;
  let regenDelay = s.regenDelay;
  if (sprinting) {
    stamina = Math.max(0, stamina - dt * (mods?.drainMul ?? 1));
    regenDelay = MOVE_CONFIG.staminaRegenDelay;
  } else if (regenDelay > 0) {
    regenDelay = Math.max(0, regenDelay - dt);
  } else {
    stamina = Math.min(smax, stamina + MOVE_CONFIG.staminaRegenPerSec * dt);
  }

  const sprintMul = MOVE_CONFIG.sprintMultiplier * (mods?.sprintSpeedMul ?? 1);
  const max = dashing ? rules.speed * dash : rules.speed * (sprinting ? sprintMul : 1);
  const tx = dashing ? (dx / Math.max(1, Math.hypot(dx, dy))) * max : moving ? ix * max : 0;
  const ty = dashing ? (dy / Math.max(1, Math.hypot(dx, dy))) * max : moving ? iy * max : 0;
  let dvx = tx - s.vx;
  let dvy = ty - s.vy;
  const dvLen = Math.hypot(dvx, dvy);
  const speeding = Math.hypot(tx, ty) > Math.hypot(s.vx, s.vy);
  const limit = dashing ? Infinity : (speeding ? MOVE_CONFIG.acceleration : MOVE_CONFIG.deceleration) * dt;
  if (dvLen > limit) {
    dvx = (dvx / dvLen) * limit;
    dvy = (dvy / dvLen) * limit;
  }
  let vx = s.vx + dvx;
  let vy = s.vy + dvy;
  // Hard cap: never faster than the allowed top speed for this tick.
  const cap = dashing ? rules.speed * dash : rules.speed * sprintMul;
  const vLen = Math.hypot(vx, vy);
  if (vLen > cap) {
    vx = (vx / vLen) * cap;
    vy = (vy / vLen) * cap;
  }
  if (!moving && Math.hypot(vx, vy) < 0.01) {
    vx = 0;
    vy = 0;
  }
  // Integrate in sub-steps so even a sprinting character can never skip over a gap.
  const dist = Math.hypot(vx, vy) * dt;
  const steps = Math.max(1, Math.ceil(dist / MOVE_CONFIG.maxSubstep));
  let x = s.x;
  let y = s.y;
  let fallen = false;
  const barrier = rules.barrier;
  const EDGE = 0.5 - 1e-3;
  // A dash treats every missing block (destroyed, layout hole, outside the map) as a wall: it can't carry anyone
  // over a gap or off the platform.
  const solid = dashing ? (cx: number, cy: number) => !walkable(Math.round(cx), Math.round(cy), rules.board) : null;
  for (let i = 0; i < steps && !fallen; i++) {
    let nx = x + (vx * dt) / steps;
    let ny = y + (vy * dt) / steps;
    if (barrier) {
      // Axis-separated: stop exactly at the wall on the blocked axis and keep sliding along it.
      if (blockedBy(barrier, rules.board.size, nx, y)) {
        nx = Math.round(x) + (nx > x ? EDGE : -EDGE);
        vx = 0;
      }
      if (blockedBy(barrier, rules.board.size, nx, ny)) {
        ny = Math.round(y) + (ny > y ? EDGE : -EDGE);
        vy = 0;
      }
    }
    if (solid) {
      if (solid(nx, y)) {
        nx = Math.round(x) + (nx > x ? EDGE : -EDGE);
        vx = 0;
      }
      if (solid(nx, ny)) {
        ny = Math.round(y) + (ny > y ? EDGE : -EDGE);
        vy = 0;
      }
    }
    x = nx;
    y = ny;
    fallen = !isSupported(x, y, rules.board);
  }
  if (dashing) {
    // The dash speed is not kept: afterwards the character has (at most) walking momentum.
    const v = Math.hypot(vx, vy);
    if (v > rules.speed) {
      vx = (vx / v) * rules.speed;
      vy = (vy / v) * rules.speed;
    }
  }
  // Quantize the state itself so server and client predictions are bit-identical
  // (no reconciliation jitter caused by rounding on the wire).
  return { x: q(x), y: q(y), vx: q(vx), vy: q(vy), stamina: q(stamina), regenDelay: q(regenDelay), sprinting, fallen };
}

/** Round to keep payloads small and deterministic across the wire. */
export const q = (n: number) => Math.round(n * 1e5) / 1e5;

export function quantize(s: MoveState): MoveState {
  return { ...s, x: q(s.x), y: q(s.y), vx: q(s.vx), vy: q(s.vy), stamina: q(s.stamina), regenDelay: q(s.regenDelay) };
}
