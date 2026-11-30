import type { GridSize } from './constants';

export type Cell = readonly [x: number, y: number];

export type Phase =
  | 'LOBBY'
  | 'COUNTDOWN'
  | 'ROLE_ASSIGNMENT'
  | 'PLANNING'
  | 'LOCKED'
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
  planningSeconds: number;
  maxMoves: number;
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
  /** Last publicly revealed position. Never contains planned (secret) positions. */
  position: Cell | null;
  lobbyReady: boolean;
  eliminatedRound: number | null;
}

/** Public reveal data. Only present from the REVEAL phase on. */
export interface RevealData {
  round: number;
  /** Full path per player: index 0 is the start cell. */
  paths: Record<string, Cell[]>;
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
  readyCount: number;
  aliveCount: number;
  /** Number of targets the destroyer may pick this round (public rule, not secret). */
  targetsThisRound: number;
  planningSecondsThisRound: number;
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
  path: Cell[];
  targets: Cell[];
  locked: boolean;
  maxTargets: number;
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
  | 'TOO_MANY_MOVES'
  | 'TOO_MANY_TARGETS'
  | 'INVALID_PATH'
  | 'INVALID_TARGET'
  | 'PLAN_LOCKED'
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
