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

export const MODE_ESTIMATES: Partial<Record<ModeId, ModeEstimate>> = {};
