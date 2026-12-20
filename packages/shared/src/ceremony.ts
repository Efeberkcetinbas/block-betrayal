/**
 * Victory Ceremony timing (presentation). The match result is final at GAME_OVER; clients show the
 * ceremony before the results screen. The server never waits for clients: it only uses the same table to
 * hold the rematch (and emotes) until the longest possible ceremony of this winner is over, so an early
 * rematch cannot cut another player's ceremony.
 *
 *   0.0 s  result final, everything stops, camera moves to the winner
 *   0.5 s  WINNER banner + name, fanfare
 *   1.0 s  the winner's equipped victory animation (full clip, its own sound and particles)
 *   end    clip + 0.5 s → results screen (coins / XP, stats, Quick Rematch)
 */
export const CEREMONY = {
  bannerAtMs: 500,
  clipStartMs: 1000,
  outroMs: 500,
  minClipMs: 2800,
  maxClipMs: 4200,
  /** The local Skip button appears after this. */
  skipAfterMs: 1200,
} as const;

/** Clip length of each victory animation (catalog id → ms). Unknown ids use the default. */
export const VICTORY_CLIP_MS: Record<string, number> = {
  'victory.cheer': 3000,
  'victory.victory_dance': 3500,
  'victory.golden_crown': 3500,
  'victory.champion_pose': 3000,
  'victory.confetti': 3500,
  'victory.robot_dance': 3500,
  'victory.bow': 3300,
  'victory.floating_throne': 3600,
  'victory.fireworks': 3800,
  'victory.backflip': 2800,
  'victory.royal_salute': 3000,
  'victory.level_twenty': 3600,
};

export function victoryClipMs(victoryId: string | null | undefined): number {
  const ms = (victoryId && VICTORY_CLIP_MS[victoryId]) || VICTORY_CLIP_MS['victory.cheer'];
  return Math.min(CEREMONY.maxClipMs, Math.max(CEREMONY.minClipMs, ms));
}

/** Total ceremony length for a winner's victory animation (0 for a draw — no ceremony). */
export function ceremonyMs(victoryId: string | null | undefined, draw = false): number {
  return draw ? 0 : CEREMONY.clipStartMs + victoryClipMs(victoryId) + CEREMONY.outroMs;
}

/** Longest possible ceremony. */
export const CEREMONY_MAX_MS = CEREMONY.clipStartMs + CEREMONY.maxClipMs + CEREMONY.outroMs;
