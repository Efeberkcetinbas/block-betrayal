export const GAME_NAME = 'Block Betrayal';
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const ROOM_CODE_LENGTH = 6;
/** Unambiguous alphabet (no 0/O, 1/I/L). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const NAME_MIN = 2;
export const NAME_MAX = 16;
export const RECONNECT_GRACE_MS = 30_000;
export const MAX_ROUNDS = 99;

export const GRID_SIZES = [5, 6, 7, 8] as const;
export type GridSize = (typeof GRID_SIZES)[number];

/** Length of the secret free-movement phase (seconds). */
export const MOVE_SECONDS_OPTIONS = [8, 10, 12, 15, 20, 30] as const;

/** Sudden death: starting at this round the destroyer gets extra targets and less time. */
export const SUDDEN_DEATH_START_ROUND = 6;
export const SUDDEN_DEATH_EVERY = 3;
export const SUDDEN_DEATH_MAX_TARGETS = 4;
export const SUDDEN_DEATH_MIN_MOVE_SECONDS = 6;

/** Phase durations in milliseconds (the movement phase comes from room settings). */
export interface PhaseTimings {
  countdown: number;
  /** Start positions of everyone are visible + secret role banner. */
  roleAssignment: number;
  /** Everyone appears at their true final position; dramatic pause before destruction. */
  reveal: number;
  destruction: number;
  elimination: number;
  roundResult: number;
  gameOverAutoLobby: number;
}

export const DEFAULT_TIMINGS: PhaseTimings = {
  countdown: 3000,
  roleAssignment: 3200,
  reveal: 1600,
  destruction: 2300,
  elimination: 1600,
  roundResult: 2600,
  gameOverAutoLobby: 90_000,
};

export const PLAYER_COLORS = [
  '#ff7a1a', // neon orange
  '#3ec7ff', // light blue
  '#b46bff', // purple
  '#4be37a', // green
  '#ff4f8b', // pink
  '#ffd23f', // yellow
  '#2ee6c8', // teal
  '#ff5a4f', // coral
  '#8a9bff', // periwinkle
  '#f4f4f8', // white
] as const;

export const BOT_NAMES = [
  'Kaya', 'Nova', 'Pixel', 'Tuna', 'Zeyna', 'Bolt', 'Mira', 'Atlas', 'Duman', 'Echo',
] as const;
