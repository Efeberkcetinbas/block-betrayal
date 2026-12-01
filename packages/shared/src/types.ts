import type { GridSize } from './constants';
import type { SpeedPreset } from './movement';

/** Integer block coordinates. */
export type Cell = readonly [x: number, y: number];
/** Continuous position in block units (block (i,j) spans i±0.5, j±0.5). */
export type Vec2 = readonly [x: number, y: number];

export type Phase =
  | 'LOBBY'
  | 'COUNTDOWN'
  | 'ROLE_ASSIGNMENT'
  | 'MOVEMENT'
  | 'REVEAL'
  | 'DESTRUCTION'
  | 'ELIMINATION'
  | 'ROUND_RESULT'
  | 'GAME_OVER';

export type Role = 'destroyer' | 'runner';

export type MapId = 'grass' | 'lava' | 'frozen' | 'cyber' | 'desert' | 'space';
export type MapChoice = MapId | 'random';
export type GridSizeChoice = GridSize | 'auto';

export interface RoomSettings {
  maxPlayers: number;
  map: MapChoice;
  gridSize: GridSizeChoice;
  /** Length of the secret free-movement phase. */
  moveSeconds: number;
  moveSpeed: SpeedPreset;
  sprint: boolean;
  isPrivate: boolean;
  suddenDeath: boolean;
}

/** What every member of a room (players and spectators) may know about a player. */
export interface PublicPlayer {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  /** Participates in the current match (false = waiting for the next match / spectator). */
  inMatch: boolean;
  alive: boolean;
  /** Last publicly revealed position. Never a live position during the secret movement phase. */
  position: Vec2 | null;
  lobbyReady: boolean;
  eliminatedRound: number | null;
}

/** Public reveal data. Only present from the REVEAL phase on. */
export interface RevealData {
  round: number;
  /** True final position of every living participant when movement was locked. */
  finals: Record<string, Vec2>;
  /** Players who stepped off the platform during the secret movement (identity + spot revealed now). */
  fellDuringMove: string[];
}

/** Public destruction data. Only present from the DESTRUCTION phase on. Never names the destroyer. */
export interface DestructionData {
  round: number;
  targets: Cell[];
  eliminated: string[];
}

export interface RankingEntry {
  playerId: string;
  name: string;
  color: string;
  isBot: boolean;
  place: number;
  roundsSurvived: number;
  eliminatedRound: number | null;
}

export interface DestroyerHistoryEntry {
  round: number;
  playerId: string;
  name: string;
  targets: Cell[];
  autoTarget: boolean;
}

export interface GameOverData {
  winnerId: string | null;
  draw: boolean;
  rounds: number;
  rankings: RankingEntry[];
  destroyerHistory: DestroyerHistoryEntry[];
}

export interface PublicRoomState {
  code: string;
  hostId: string | null;
  settings: RoomSettings;
  phase: Phase;
  round: number;
  /** Server timestamp (ms) when the current phase ends, or null for untimed phases. */
  phaseEndsAt: number | null;
  phaseDuration: number;
  /** Server clock at send time — used by clients for clock offset. */
  serverNow: number;
  mapId: MapId;
  gridSize: number;
  /** Cells that are not walkable (destroyed or not part of the layout). Keys "x,y". */
  holes: string[];
  players: PublicPlayer[];
  aliveCount: number;
  /** Number of targets the destroyer may pick this round (public rule, not secret). */
  targetsThisRound: number;
  moveSecondsThisRound: number;
  reveal: RevealData | null;
  destruction: DestructionData | null;
  gameOver: GameOverData | null;
  matchId: number;
}

/** State only ever sent to one specific player. */
export interface PrivateState {
  playerId: string;
  round: number;
  role: Role | null;
  /** Destroyer only: currently selected target block(s). */
  targets: Cell[];
  maxTargets: number;
}

/**
 * Authoritative movement state of ONE player, sent only to that player during MOVEMENT
 * (for client-side prediction / reconciliation). Never broadcast.
 */
export interface MoveSnapshot {
  round: number;
  /** Last input sequence number the server applied. */
  seq: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  stamina: number;
  regenDelay: number;
  sprinting: boolean;
  fallen: boolean;
}

export interface RoomSummary {
  code: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  phase: Phase;
  mapId: MapChoice;
  inGame: boolean;
}

export type AckResult<T = null> = { ok: true; data: T } | { ok: false; error: ErrorCode };

export type ErrorCode =
  | 'BAD_PAYLOAD'
  | 'RATE_LIMITED'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'NOT_IN_ROOM'
  | 'ALREADY_IN_ROOM'
  | 'NOT_HOST'
  | 'WRONG_PHASE'
  | 'WRONG_ROUND'
  | 'NOT_ALIVE'
  | 'NOT_IN_MATCH'
  | 'NOT_DESTROYER'
  | 'TOO_MANY_TARGETS'
  | 'INVALID_TARGET'
  | 'NOT_ENOUGH_PLAYERS'
  | 'BAD_NAME'
  | 'BAD_TOKEN'
  | 'BOT_LIMIT'
  | 'INTERNAL';

export interface JoinResult {
  playerId: string;
  token: string;
  code: string;
}
