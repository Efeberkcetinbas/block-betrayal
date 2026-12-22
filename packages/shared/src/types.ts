import type { DestructionEffectId, GameplayMoment, RoundEffect } from './presentation';
import type { GridSize } from './constants';
import type { SpeedPreset } from './movement';
import type { AttackMode, AttackType } from './attacks';
import type { ModeId, TeamId } from './modes';
import type { PowerId } from './powers';
import type { ModifierId } from './modifiers';
import type { TournamentState } from './tournament';

/** Integer block coordinates. */
export type Cell = readonly [x: number, y: number];
/** Continuous position in block units (block (i,j) spans i±0.5, j±0.5). */
export type Vec2 = readonly [x: number, y: number];

export type Phase =
  | 'LOBBY'
  | 'COUNTDOWN'
  | 'ROLE_ASSIGNMENT'
  | 'MOVEMENT'
  | 'FREEZE'
  | 'REVEAL'
  | 'DANGER'
  | 'COLLAPSE'
  | 'ROUND_RESULT'
  /** Final Showdown intro: last two players on the last block, both visible, nobody can move. */
  | 'FINAL_COUNTDOWN'
  /** Final Showdown push duel (max SHOWDOWN.duelMs). */
  | 'FINAL_DUEL'
  /** Loser falls / winner celebrates, then GAME_OVER. */
  | 'FINAL_RESULT'
  | 'GAME_OVER';

export type Role = 'destroyer' | 'runner';

export type MapId = 'grass' | 'lava' | 'frozen' | 'cyber' | 'desert' | 'space';
export type MapChoice = MapId | 'random';
export type GridSizeChoice = GridSize | 'auto';

export interface RoomSettings {
  maxPlayers: number;
  map: MapChoice;
  gridSize: GridSizeChoice;
  /** Length of the secret free-movement phase; 0 = dynamic (GameBalanceConfig.roundTime). */
  moveSeconds: number;
  moveSpeed: SpeedPreset;
  sprint: boolean;
  isPrivate: boolean;
  suddenDeath: boolean;
  /** 'classic' = single block (default); 'mixed' = experimental attack shapes. */
  attackMode: AttackMode;
  /** Optional rule: the target locks in the last seconds of the movement phase. */
  targetLock: boolean;
  botDifficulty: BotDifficulty;
  /**
   * Edge Falling (default ON = original behaviour). OFF: an invisible barrier on the map's original
   * outer perimeter stops players walking off; destroyed blocks / inner holes / shrink still drop them.
   * Older room configs without the field behave as ON (`edgeFalling !== false`).
   */
  edgeFalling: boolean;
  /**
   * P15 Game Mode (server-validated; missing in old configs = 'classic'). The fields below only matter for the
   * modes that list them in their ModeDef.settings.
   */
  mode: ModeId;
  /** Team Betrayal: players per team (2v2 … 5v5). */
  teamSize: number;
  /** Brawl Royale: 1 = single bout, 3 / 5 = best of 3 / 5. */
  series: number;
  /** Brawl Royale: bout clock (seconds). */
  boutSeconds: number;
  /** Infection: round limit (survivors win if one is standing at the end). */
  infectionRounds: number;
  /** Random Madness: the host allows modifiers that change the Edge Falling setting for one round. */
  madnessEdge: boolean;
  /** Tournament: number of matches (or 'random' = random modes). */
  tournamentLength: number | 'random';
  /** Tournament: individual modes played in turn. */
  tournamentModes: ModeId[];
}

export type BotDifficulty = 'easy' | 'normal' | 'hard';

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
  /**
   * Equipped cosmetics (catalog item ids, validated by the server). Static for the whole match (only
   * changeable in the lobby / after the match), carries no position or secret information.
   */
  look?: string[];
  /** Network only (P14.12): the look is unchanged since the last broadcast — clients keep the one they have. */
  lookSame?: true;
  /** Team Betrayal: the player's team (public). */
  team?: TeamId;
  /** Infection: infected (public — the team, never who attacks this round). */
  infected?: boolean;
}

/** Public reveal data. Only present from the REVEAL phase on. */
export interface RevealData {
  round: number;
  /** True final position of every living participant when movement was locked. */
  finals: Record<string, Vec2>;
  /** Players who stepped off the platform during the secret movement (identity + spot revealed now). */
  fellDuringMove: string[];
}

/**
 * Kill Effects (presentation): how an elimination is shown. Decided by the SERVER for every victim so all
 * clients play the same thing. `fx` is the kill effect of the player who caused the elimination (the
 * round's destroyer for an attack, the duel winner in a Block Brawl / Final Showdown) or the standard fall.
 * `killerId` is only present where the killer is public anyway (brawl winner); an attack never names the
 * destroyer before GAME_OVER (the full attribution is in `GameOverData.kills`).
 */
export type KillReason = 'attack' | 'shrink' | 'brawl';
export interface KillEvent {
  victimId: string;
  reason: KillReason;
  fx: string;
  /** Deterministic presentation seed (same for every client). */
  seed: number;
  /** Server time of the elimination (the block break / the push-off), when known. */
  at?: number;
  killerId?: string;
}

/** Public destruction data. Only present from the DANGER phase on. Never names the destroyer. */
export interface DestructionData {
  round: number;
  /** Blocks hit by the destroyer's attack. */
  targets: Cell[];
  /** Blocks of the announced sudden-death shrink. */
  shrink: Cell[];
  /** Players who lose their support when the blocks collapse. */
  eliminated: string[];
  /** One kill event per eliminated player (which effect every client plays). */
  kills?: KillEvent[];
  /**
   * Several attacks in one round (Chaos, Team Betrayal, Infection, Double Destroyer): the blocks of each attack,
   * in a random order — so every client can show the separate target areas. Never says whose attack it is.
   */
  groups?: Cell[][];
}

/** Public summary of a finished round (no destroyer identity until GAME_OVER). */
export interface RoundSummary {
  round: number;
  attackType: AttackType;
  /** Presentation: destruction effect shown this round. */
  effect: DestructionEffectId | null;
  /** Presentation: announced highlight moments (server-verified). */
  moments: GameplayMoment[];
  suddenDeath: boolean;
  eliminated: string[];
  fellDuringMove: string[];
  blocksDestroyed: number;
}

export interface PlayerStats {
  roundsSurvived: number;
  timesDestroyer: number;
  /** Other players eliminated by this player's attacks. */
  eliminationsCaused: number;
  blocksDestroyed: number;
  /** Times this player was caught by their own attack. */
  selfHits: number;
  fellOffEdge: number;
  /** Server-verified close calls / last-second escapes. */
  closeCalls: number;
  /** P15 (only in the modes that use them; absent in Classic). */
  teamKills?: number;
  powersUsed?: number;
  /** Infection: survivors this player turned (as an attacker). */
  infections?: number;
  respawns?: number;
}

export interface RankingEntry {
  playerId: string;
  name: string;
  color: string;
  isBot: boolean;
  place: number;
  roundsSurvived: number;
  eliminatedRound: number | null;
  stats: PlayerStats;
}

export interface DestroyerHistoryEntry {
  round: number;
  playerId: string;
  name: string;
  attackType: AttackType;
  targets: Cell[];
  autoTarget: boolean;
  /** Players this attack eliminated (filled when the round resolves; public at GAME_OVER only). */
  eliminated?: string[];
  /** Several destroyers in the round (P15). */
  destroyers?: number;
}

export type BrawlOutReason = 'push' | 'weakest' | 'tiebreak' | 'random' | 'time' | 'forfeit';
export type BrawlEndReason = 'push' | 'time' | 'draw' | 'forfeit' | 'random' | 'last' | 'team';

/**
 * Public Block Brawl / Final Showdown state (visible to everyone, spectators included). `final` = everyone
 * alive is in it and it decides the match; local brawls run in parallel and the match continues after.
 */
export interface BrawlState {
  id: string;
  final: boolean;
  cell: Cell;
  fighters: { id: string; presses: number; progress: number; angle: number; out: { reason: BrawlOutReason; at: number } | null }[];
  /** ring = 3+ fighters left, duel = the last two (the Final Showdown model). */
  stage: 'ring' | 'duel';
  duel: { a: string; b: string; presses: [number, number]; offset: number } | null;
  leadToWin: number;
  maxPressRate: number;
  startedAt: number | null;
  endsAt: number | null;
  /** Next weakest-player elimination (or the end of a running tie-break window). */
  nextElimAt: number | null;
  tiebreak: { ids: string[]; until: number } | null;
  result: { winnerId: string | null; reason: BrawlEndReason } | null;
  /** Kill events of the players knocked off so far (winner of a two-player duel = killer). */
  kills?: KillEvent[];
  /** Team brawl: the team that kept the block (every remaining fighter is on it). */
  winnerTeam?: TeamId;
}

export interface GameOverData {
  /** Unique id of this finished match (reward dedupe). */
  matchKey?: string;
  winnerId: string | null;
  draw: boolean;
  /** Present when the match was decided (or drawn) by the Final Showdown. */
  final?: { winnerId: string | null; reason: BrawlEndReason; presses: Record<string, number> };
  /** Every Block Brawl of the match (local and final). */
  brawls?: { id: string; final: boolean; cell: Cell; fighters: string[]; winnerId: string | null; reason: BrawlEndReason; eliminated: { id: string; reason: BrawlOutReason }[] }[];
  rounds: number;
  durationMs: number;
  rankings: RankingEntry[];
  destroyerHistory: DestroyerHistoryEntry[];
  /** Server attribution of every elimination of the match (killer = null: edge fall, shrink, self-hit, collective / random brawl out). */
  kills?: { round: number; victimId: string; killerId: string | null; reason: KillReason | 'edge'; fx: string; friendly?: true }[];
  /**
   * Victory Ceremony shown before the results (absent for a draw): the winner's victory animation and its length.
   * `cast` (team wins, tournament podium): every character on the stage with their own victory (ms = the longest).
   */
  ceremony?: { victory: string; ms: number; cast?: { id: string; victory: string; slot: number }[]; kind?: 'team' | 'podium' };
  /** P15: the mode this match was played in. */
  mode?: ModeId;
  teams?: {
    winner: TeamId | null;
    mvp: string | null;
    members: Record<TeamId, string[]>;
    stats: Record<TeamId, { eliminations: number; teamKills: number; survivors: number }>;
  };
  infection?: {
    winner: 'infected' | 'survivors';
    survivors: string[];
    infected: string[];
    /** How each infected player joined (patient zero = 'start'); `self` = fell without an attack. */
    converts: { id: string; round: number; how: 'start' | 'attack' | 'self' }[];
  };
  series?: { needed: number; of: number; bouts: { winnerId: string | null; reason: BrawlEndReason }[]; wins: Record<string, number> };
  tournament?: { index: number; total: number; final: boolean; standings: TournamentState['standings']; key: string; points: Record<string, number> };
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
  /** Attack shape the (secret) destroyer uses this round — public for everybody. */
  attackType: AttackType;
  moveSecondsThisRound: number;
  suddenDeath: boolean;
  /** Announced at the start of a sudden-death round: these blocks collapse at the end of it. */
  shrink: Cell[];
  /** Server time when the destroyer's target locks (optional rule), or null. */
  targetLockAt: number | null;
  matchStartedAt: number | null;
  history: RoundSummary[];
  /** Recent emotes (lobby / after the match only; last few seconds). Presentation only. */
  emotes?: { playerId: string; emote: string; at: number }[];
  /**
   * Kill effects equipped in this room, as an unordered set (for preloading their chunks). Public looks do NOT
   * contain the kill effect slot, so an effect can't be mapped to a player from the room data.
   */
  killFx?: string[];
  /** Presentation: this round's destruction effect. Only present from REVEAL on. */
  effect: RoundEffect | null;
  /** Presentation: highlight moments of this round. Only present in ROUND_RESULT. */
  moments: GameplayMoment[];
  reveal: RevealData | null;
  destruction: DestructionData | null;
  gameOver: GameOverData | null;
  matchId: number;
  /** Block Brawls / Final Showdown (only during FINAL_* phases; empty otherwise). */
  brawls: BrawlState[];
  /** P15: mode of the current match (differs from settings.mode inside a tournament). Absent = classic. */
  matchMode?: ModeId;
  /** P15: announced at the start of a round — how many hidden destroyers (never who) and Random Madness' rule. */
  roundInfo?: { destroyers: number; modifier: ModifierId | null };
  /** Brawl Royale series score. */
  series?: { bout: number; needed: number; of: number; wins: Record<string, number> };
  tournament?: TournamentState;
  /** Infection: round limit of the match. */
  infection?: { limit: number };
}

/** State only ever sent to one specific player. */
export interface PrivateState {
  playerId: string;
  round: number;
  role: Role | null;
  /** Destroyer only: attack shape and the currently selected placement. */
  attackType: AttackType | null;
  target: { anchor: Cell; rotation: number; cells: Cell[] } | null;
  /** P15: most blocks MY attack may take (several destroyers share a budget); absent = the shape's size. */
  attackCap?: number;
  /** Power-Up: my power (only I know it) and its running activation. */
  power?: { id: PowerId; active: { fromSeq: number; toSeq: number } | null; temporary?: boolean } | null;
  /** My own equipped kill effect as the server stored it (public looks omit this slot). */
  killFx?: string | null;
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
  mode?: ModeId;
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
  | 'CEREMONY_RUNNING'
  | 'WRONG_ROUND'
  | 'NOT_ALIVE'
  | 'NOT_IN_MATCH'
  | 'NOT_DESTROYER'
  | 'INVALID_TARGET'
  | 'TARGET_LOCKED'
  | 'NOT_ENOUGH_PLAYERS'
  | 'BAD_NAME'
  | 'BAD_TOKEN'
  | 'BOT_LIMIT'
  | 'INVALID_COSMETIC'
  | 'MODE_UNAVAILABLE'
  | 'MODE_PLAYERS'
  | 'TEAMS_UNEVEN'
  | 'TEAM_FULL'
  | 'NO_POWER'
  | 'POWER_ACTIVE'
  | 'INVALID_POWER'
  | 'TOURNAMENT_RUNNING'
  | 'CLIENT_OUTDATED'
  | 'INTERNAL';

export interface JoinResult {
  playerId: string;
  token: string;
  code: string;
}
