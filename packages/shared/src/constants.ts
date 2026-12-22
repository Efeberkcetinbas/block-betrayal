import { GameBalanceConfig } from './balance';

export const GAME_NAME = 'Block Betrayal';
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const ROOM_CODE_LENGTH = 6;
/**
 * Client ↔ server protocol (sent by the client in the Socket.IO handshake query `v`). 1 = before P15 (no `v`):
 * such a client can still play Classic, but may not join a room in another mode (it would not understand it).
 */
export const PROTOCOL_VERSION = 2;
/** Unambiguous alphabet (no 0/O, 1/I/L). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const NAME_MIN = 2;
export const NAME_MAX = 16;
export const RECONNECT_GRACE_MS = 30_000;
export const MAX_ROUNDS = GameBalanceConfig.match.maxRounds;

export const GRID_SIZES = [5, 6, 7, 8] as const;
export type GridSize = (typeof GRID_SIZES)[number];

/** Length of the secret free-movement phase (seconds). */
export const MOVE_SECONDS_OPTIONS = [0, 6, 9, 12, 15, 20] as const; // 0 = dynamic

/** Phase durations in milliseconds (movement length is dynamic, see tempo.ts). */
export interface PhaseTimings {
  countdown: number;
  /** Observation: everyone visible at their start position + secret role banner. */
  roleAssignment: number;
  freeze: number;
  reveal: number;
  danger: number;
  collapse: number;
  roundResult: number;
  gameOverAutoLobby: number;
  /** Final Showdown: intro + 3-2-1, duel clock, result (fall / victory). */
  finalCountdown: number;
  finalDuel: number;
  finalResult: number;
  /** Local Block Brawl clock override (tests); default = by group size from GameBalanceConfig.showdown. */
  localBrawl?: number;
}

const P = GameBalanceConfig.phases;
export const DEFAULT_TIMINGS: PhaseTimings = {
  countdown: P.countdownMs,
  roleAssignment: P.observeMs,
  freeze: P.freezeMs,
  reveal: P.revealMs,
  danger: P.dangerMs,
  collapse: P.collapseMs,
  roundResult: P.roundResultMs,
  gameOverAutoLobby: P.gameOverAutoLobbyMs,
  finalCountdown: GameBalanceConfig.showdown.introMs,
  finalDuel: GameBalanceConfig.showdown.duelMs,
  finalResult: GameBalanceConfig.showdown.resultMs,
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

/** Milliseconds into COLLAPSE when the blocks break and the victims fall (client COLLAPSE_BREAK_AT = 0.32 s). */
export const COLLAPSE_BREAK_MS = 320;
