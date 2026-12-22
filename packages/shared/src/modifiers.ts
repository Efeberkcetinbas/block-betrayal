/**
 * P15.9 Random Madness — one temporary rule per round. The server draws it at the start of the round (before
 * anything else of the round is decided), announces it to everyone during the observation phase and forgets it
 * when the round ends. Pure functions; every number lives in GameBalanceConfig.modes.madness.
 */
import { GameBalanceConfig } from "./balance";
import type { Rng } from "./rules";

export type ModifierId =
  | "short_timer"
  | "long_timer"
  | "double_destroyer"
  | "fast_feet"
  | "low_stamina"
  | "super_stamina"
  | "single_strike"
  | "heavy_strike"
  | "edge_danger"
  | "edge_protection"
  | "early_shrink"
  | "power_round"
  | "brawl_round";

export const MODIFIER_IDS: ModifierId[] = [
  "short_timer",
  "long_timer",
  "double_destroyer",
  "fast_feet",
  "low_stamina",
  "super_stamina",
  "single_strike",
  "heavy_strike",
  "edge_danger",
  "edge_protection",
  "early_shrink",
  "power_round",
  "brawl_round",
];

/** Pairs that would contradict each other (relevant if more than one modifier per round is ever allowed). */
export const CONFLICTS: [ModifierId, ModifierId][] = [
  ["short_timer", "long_timer"],
  ["low_stamina", "super_stamina"],
  ["single_strike", "heavy_strike"],
  ["edge_danger", "edge_protection"],
];

export const MODIFIER_TEXT: Record<
  ModifierId,
  { icon: string; tr: [string, string]; en: [string, string] }
> = {
  short_timer: {
    icon: "⏱️",
    tr: ["SHORT TIMER", "Gizli hareket 3 sn kısa"],
    en: ["SHORT TIMER", "Secret movement 3 s shorter"],
  },
  long_timer: {
    icon: "⏳",
    tr: ["LONG TIMER", "Gizli hareket 4 sn uzun"],
    en: ["LONG TIMER", "Secret movement 4 s longer"],
  },
  double_destroyer: {
    icon: "👥",
    tr: ["DOUBLE DESTROYER", "Bu tur iki gizli ebe"],
    en: ["DOUBLE DESTROYER", "Two hidden destroyers this round"],
  },
  fast_feet: {
    icon: "👟",
    tr: ["FAST FEET", "Herkes %20 daha hızlı"],
    en: ["FAST FEET", "Everyone moves 20 % faster"],
  },
  low_stamina: {
    icon: "🪫",
    tr: ["LOW STAMINA", "Sprint yalnızca 1,5 sn"],
    en: ["LOW STAMINA", "Only 1.5 s of sprint"],
  },
  super_stamina: {
    icon: "💪",
    tr: ["SUPER STAMINA", "5 saniyelik sprint"],
    en: ["SUPER STAMINA", "5 s of sprint"],
  },
  single_strike: {
    icon: "🎯",
    tr: ["SINGLE STRIKE", "Yalnızca tek blok saldırı"],
    en: ["SINGLE STRIKE", "Single-block attack only"],
  },
  heavy_strike: {
    icon: "🔨",
    tr: ["HEAVY STRIKE", "Büyük saldırı şekli"],
    en: ["HEAVY STRIKE", "A big attack shape"],
  },
  edge_danger: {
    icon: "⚠️",
    tr: ["EDGE DANGER", "Dış kenardan düşülür"],
    en: ["EDGE DANGER", "You can fall off the outer edge"],
  },
  edge_protection: {
    icon: "🛡️",
    tr: ["EDGE PROTECTION", "Dış kenar korumalı"],
    en: ["EDGE PROTECTION", "The outer edge is protected"],
  },
  early_shrink: {
    icon: "🔻",
    tr: ["EARLY SHRINK", "Dış halka bu tur çöker"],
    en: ["EARLY SHRINK", "The outer ring collapses this round"],
  },
  power_round: {
    icon: "🔋",
    tr: ["POWER ROUND", "Herkese bu turluk bir güç"],
    en: ["POWER ROUND", "Everyone gets a power for this round"],
  },
  brawl_round: {
    icon: "🥊",
    tr: ["BRAWL ROUND", "Bu turdan sonraki mücadeleler kısa"],
    en: ["BRAWL ROUND", "Brawls after this round are short"],
  },
};

export interface ModifierContext {
  alive: number;
  previous: ModifierId | null;
  /** The room's Edge Falling setting and whether the host allowed Madness to override it. */
  edgeFalling: boolean;
  allowEdgeOverride: boolean;
  /** An early shrink would remove blocks (shrinkRing non-empty) and sudden death is not already shrinking. */
  canShrink: boolean;
  suddenDeath: boolean;
  /** Attack shapes in use ('classic' = single only). */
  mixedAttacks: boolean;
}

/** Modifiers that make sense for this round (never the previous one). */
export function modifierPool(c: ModifierContext): ModifierId[] {
  const cfg = GameBalanceConfig.modes.madness;
  return MODIFIER_IDS.filter((m) => {
    if (m === c.previous) return false;
    switch (m) {
      case "double_destroyer":
        return c.alive >= cfg.doubleDestroyerMinAlive;
      case "edge_danger":
        // Only meaningful when the room has Edge Falling OFF — and then only with the host's explicit consent.
        return !c.edgeFalling && c.allowEdgeOverride;
      case "edge_protection":
        return c.edgeFalling;
      case "early_shrink":
        return c.canShrink && !c.suddenDeath;
      case "single_strike":
        return c.mixedAttacks && !c.suddenDeath;
      case "heavy_strike":
        return !c.suddenDeath;
      case "short_timer":
      case "long_timer":
        return !c.suddenDeath;
      case "brawl_round":
        return c.alive >= 3;
      default:
        return true;
    }
  });
}

export function pickModifier(c: ModifierContext, rng: Rng): ModifierId | null {
  const pool = modifierPool(c);
  return pool.length ? pool[rng(pool.length)] : null;
}

/** Movement changes of a modifier (same on server and client prediction). */
export function modifierMove(mod: ModifierId | null | undefined): {
  speedMul: number;
  staminaMax?: number;
} {
  const cfg = GameBalanceConfig.modes.madness;
  if (mod === "fast_feet") return { speedMul: cfg.fastFeetMul };
  if (mod === "low_stamina")
    return { speedMul: 1, staminaMax: cfg.lowStaminaMax };
  if (mod === "super_stamina")
    return { speedMul: 1, staminaMax: cfg.superStaminaMax };
  return { speedMul: 1 };
}

/** Edge Falling for a round: the room setting, unless EDGE DANGER / EDGE PROTECTION is this round's rule. */
export function edgeFallingFor(
  roomEdgeFalling: boolean,
  mod: ModifierId | null | undefined,
): boolean {
  if (mod === "edge_danger") return true;
  if (mod === "edge_protection") return false;
  return roomEdgeFalling;
}
