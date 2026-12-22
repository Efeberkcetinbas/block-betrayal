/**
 * Typical match length per mode, MEASURED by the bot simulator (`npx tsx tools/simulate-modes.ts --write-estimates`).
 * Generated file — do not edit by hand. Bots are not people: real matches can be shorter or longer.
 * `lo` / `hi` = 25th / 75th percentile of the match length (seconds) over all simulated player counts.
 */
import type { ModeId } from './modes';

export interface ModeEstimate {
  lo: number;
  hi: number;
  median: number;
  matches: number;
}

export const MODE_ESTIMATES: Partial<Record<ModeId, ModeEstimate>> = {
  classic: {
    lo: 119,
    hi: 239,
    median: 180,
    matches: 2250,
  },
  chaos: {
    lo: 156,
    hi: 243,
    median: 198,
    matches: 1500,
  },
  brawl_royale: {
    lo: 26,
    hi: 26,
    median: 26,
    matches: 2250,
  },
  team: {
    lo: 144,
    hi: 244,
    median: 194,
    matches: 1000,
  },
  speed: {
    lo: 77,
    hi: 144,
    median: 111,
    matches: 2250,
  },
  powerup: {
    lo: 112,
    hi: 234,
    median: 172,
    matches: 2250,
  },
  madness: {
    lo: 101,
    hi: 221,
    median: 162,
    matches: 2250,
  },
  tournament: {
    lo: 401,
    hi: 670,
    median: 543,
    matches: 150,
  },
  infection: {
    lo: 131,
    hi: 185,
    median: 156,
    matches: 2000,
  },
};
