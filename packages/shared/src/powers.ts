/**
 * P15.8 Power-Up mode — limited-use abilities (mode-only; never tied to the shop or to real money).
 *
 * Movement powers are DETERMINISTIC on both sides: an activation names the first movement input it applies to
 * (`fromSeq`) and lasts a fixed number of inputs (ticks). The server applies the modifiers inside the shared
 * `stepMovement`, the owner's client predicts the very same steps, so there is nothing to trust and nothing that
 * depends on timing. Nobody else is told about a use during the secret movement (no positions, no sounds).
 *
 * Repair Token is the one non-movement power: during the observation phase (positions are public anyway) it
 * restores one block destroyed by an ATTACK in an earlier round, next to the user's block. It never undoes an
 * attack in progress, never restores sudden-death shrink and the first valid request for a block wins.
 */
import { GameBalanceConfig } from "./balance";

export type PowerId =
  | "energy_boost"
  | "turbo_sprint"
  | "second_breath"
  | "phase_step"
  | "repair_token";
export const POWER_IDS: PowerId[] = [
  "energy_boost",
  "turbo_sprint",
  "second_breath",
  "phase_step",
  "repair_token",
];
/** Powers handed out by a POWER ROUND modifier (movement only — the round is already under way for repairs). */
export const MOVEMENT_POWERS: PowerId[] = [
  "energy_boost",
  "turbo_sprint",
  "second_breath",
  "phase_step",
];

/** What a power does to the physics while it is active (all optional; absent = normal). */
export interface MoveMods {
  /** Stamina added on the first tick (fraction of the maximum). */
  staminaAdd?: number;
  /** Sprint top speed multiplier (only while sprinting). */
  sprintSpeedMul?: number;
  /** Stamina drain multiplier while sprinting. */
  drainMul?: number;
  /** Dash: top speed multiplier, movement keeps the input direction (or the current one), cannot fall. */
  dashMul?: number;
}

export interface PowerDef {
  id: PowerId;
  icon: string;
  /** Active length in movement inputs (20 per second). 0 = instant / not a movement power. */
  ticks: number;
  mods: MoveMods | null;
  /** When it can be used. */
  phase: "MOVEMENT" | "ROLE_ASSIGNMENT";
  name: { tr: string; en: string };
  desc: { tr: string; en: string };
}

export const POWERS: Record<PowerId, PowerDef> = {
  energy_boost: {
    id: "energy_boost",
    icon: "🔋",
    ticks: 1,
    mods: { staminaAdd: 0.6 },
    phase: "MOVEMENT",
    name: { tr: "Energy Boost", en: "Energy Boost" },
    desc: {
      tr: "Stamina’nın %60’ını anında doldurur.",
      en: "Instantly refills 60 % of your stamina.",
    },
  },
  turbo_sprint: {
    id: "turbo_sprint",
    icon: "🚀",
    ticks: 50,
    mods: { sprintSpeedMul: 1.2 },
    phase: "MOVEMENT",
    name: { tr: "Turbo Sprint", en: "Turbo Sprint" },
    desc: {
      tr: "2,5 saniye boyunca sprint %20 daha hızlı (stamina yine harcanır).",
      en: "Sprint is 20 % faster for 2.5 s (still uses stamina).",
    },
  },
  second_breath: {
    id: "second_breath",
    icon: "🌬️",
    ticks: 80,
    mods: { drainMul: 0.4 },
    phase: "MOVEMENT",
    name: { tr: "Second Breath", en: "Second Breath" },
    desc: {
      tr: "4 saniye boyunca sprint staminayı %60 daha az harcar.",
      en: "For 4 s sprinting drains 60 % less stamina.",
    },
  },
  phase_step: {
    id: "phase_step",
    icon: "💨",
    ticks: 5,
    mods: { dashMul: 2.2 },
    phase: "MOVEMENT",
    name: { tr: "Phase Step", en: "Phase Step" },
    desc: {
      tr: "Gidiş yönünde ~1,5 blokluk kısa atılım. Boşluğa ve harita dışına geçemez.",
      en: "A short ~1.5-block dash in your direction. Stops at gaps and the map edge.",
    },
  },
  repair_token: {
    id: "repair_token",
    icon: "🧰",
    ticks: 0,
    mods: null,
    phase: "ROLE_ASSIGNMENT",
    name: { tr: "Repair Token", en: "Repair Token" },
    desc: {
      tr: "Tur başında (gözlem) yanındaki, saldırıyla yıkılmış bir bloğu onarır. Küçülmeyi geri getirmez.",
      en: "At the start of a round (observation) rebuilds a block next to you that an attack destroyed. Not shrink.",
    },
  },
};

/** The modifiers active for input `seq` of an activation (null outside its window). */
export function modsAt(
  active: { id: PowerId; fromSeq: number } | null | undefined,
  seq: number,
): MoveMods | null {
  if (!active) return null;
  const def = POWERS[active.id];
  if (!def.mods || seq < active.fromSeq || seq >= active.fromSeq + def.ticks)
    return null;
  if (def.mods.staminaAdd !== undefined)
    return seq === active.fromSeq ? def.mods : null;
  return def.mods;
}

/** Stamina value after an Energy Boost (shared so server and client agree). */
export const boostedStamina = (
  stamina: number,
  max: number = GameBalanceConfig.movement.staminaMax,
) => Math.min(max, stamina + (POWERS.energy_boost.mods!.staminaAdd ?? 0) * max);
