/**
 * Authoritative per-room game state machine:
 *
 * LOBBY → COUNTDOWN → ROLE_ASSIGNMENT (observe) → MOVEMENT (secret) → FREEZE → REVEAL
 *       → DANGER → COLLAPSE → ROUND_RESULT → (ROLE_ASSIGNMENT | FINAL_COUNTDOWN | GAME_OVER)
 * Block Brawl (2–10 players stranded on one block they cannot walk off) runs in the FINAL_* phases:
 *       FINAL_COUNTDOWN → FINAL_DUEL → FINAL_RESULT → GAME_OVER (final: everyone alive is in it)
 *                                                  → ROLE_ASSIGNMENT (local brawls: the match goes on)
 *
 * The engine is transport-agnostic: it receives already-validated payload shapes and
 * emits PUBLIC state to everyone, PRIVATE state and live movement snapshots to one player
 * via EngineOutput. It owns the single round (phase) timer of a room; during MOVEMENT a
 * fixed-rate simulation tick drives bots and sends each player only their own position.
 */
import { loadoutFromIds, loadoutIds, randomLoadout, validateLoadout } from '../cosmetics/loadout';
import { BOT_NAMES, COLLAPSE_BREAK_MS, DEFAULT_TIMINGS, MAX_PLAYERS, MIN_PLAYERS, PLAYER_COLORS, type PhaseTimings } from '../constants';
import { type Rng } from '../rules';
import { DEFAULT_KILL_FX, fxSeed, killFxOfLook } from '../cosmetics/kill';
import { ceremonyMs } from '../ceremony';
import { cellKey } from '../rules';
import { GameBalanceConfig } from '../balance';
import { computeMoveSeconds, isMatchOverByLimit, pickAttackType, shouldStartSuddenDeath, shrinkRing, type TempoContext } from '../tempo';
import { MOVE_CONFIG, TICK_MS, isSupported, type MoveInput, type MoveRules } from '../movement';
import type {
  BrawlState,
  Cell,
  DestroyerHistoryEntry,
  DestructionData,
  KillEvent,
  ErrorCode,
  GameOverData,
  MoveSnapshot,
  MapId,
  Phase,
  PlayerStats,
  PrivateState,
  PublicRoomState,
  RankingEntry,
  RoomSettings,
  RoundSummary,
  Vec2,
} from '../types';
import type { SettingsPatch } from '../schemas';
import { BOT_PROFILES, BotManager, botViewFromPublic, type BotBrain, type BotProfile } from './BotManager';
import type { Scheduler, TimerHandle } from './infra';
import { MapManager, type Board } from './MapManager';
import { RoleManager } from './RoleManager';
import { RoundManager } from './RoundManager';
import { placeableType } from '../attacks';
import { Brawl, SHOWDOWN, brawlDurationMs } from '../showdown';
import { reachableArea, supportingCell } from '../movement';
import { exteriorCells } from '../movement';
import { computeMoments, pickEffect, type DestructionEffectId } from '../presentation';
import { StateSerializer } from './StateSerializer';
import { MODES, TOURNAMENT_MODES, TEAM_IDS, brawlArenaScale, chaosDestroyers, modeOf, type ModeDef, type ModeId, type TeamId } from '../modes';
import { POWERS, POWER_IDS, MOVEMENT_POWERS, type PowerId } from '../powers';
import { edgeFallingFor, modifierMove, pickModifier, type ModifierId } from '../modifiers';
import { addMatch, rankStandings, tournamentSchedule, type TournamentScore, type TournamentState } from '../tournament';
import { attackSize } from '../attacks';
import { walkableCells } from '../rules';

export interface Member {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  connected: boolean;
  inMatch: boolean;
  alive: boolean;
  position: Vec2 | null;
  lobbyReady: boolean;
  eliminatedRound: number | null;
  /** Order of eliminations inside a brawl (0 = eliminated together with others in a normal round). */
  elimOrder?: number;
  joinOrder: number;
  /** Validated cosmetic ids (presentation only). */
  look: string[] | null;
  /** Team Betrayal: Red / Blue (public). */
  team?: TeamId | null;
  /** Infection: infected (public) — how and when they joined the infected. */
  infected?: boolean;
  infectedHow?: 'start' | 'attack' | 'environment' | 'self';
  /** Infection: respawned at the start of this round (not an attacker this round). */
  respawnedRound?: number;
  /** Power-Up: held power (server only; only its owner is told). `temporary` = POWER ROUND gift, gone at the end of the round. */
  power?: { id: PowerId; temporary: boolean } | null;
}

export interface EngineOutput {
  toAll(state: PublicRoomState): void;
  toPlayer(playerId: string, state: PrivateState): void;
  /** Live movement snapshot for ONE player (their own position only). */
  toPlayerMove(playerId: string, snapshot: MoveSnapshot): void;
}

export interface EngineOptions {
  code: string;
  settings?: Partial<RoomSettings>;
  scheduler: Scheduler;
  rng: Rng;
  output: EngineOutput;
  timings?: Partial<PhaseTimings>;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  maxPlayers: MAX_PLAYERS,
  map: 'grass',
  gridSize: 7,
  moveSeconds: 0, // dynamic
  moveSpeed: MOVE_CONFIG.defaultSpeed,
  sprint: true,
  isPrivate: false,
  suddenDeath: true,
  attackMode: GameBalanceConfig.attacks.defaultMode,
  targetLock: false,
  botDifficulty: 'normal',
  edgeFalling: true,
  mode: 'classic',
  teamSize: 2,
  series: 1,
  boutSeconds: GameBalanceConfig.modes.brawlRoyale.defaultBoutSeconds,
  infectionRounds: GameBalanceConfig.modes.infection.defaultRounds,
  madnessEdge: false,
  tournamentLength: 3,
  tournamentModes: ['classic', 'chaos', 'speed', 'powerup', 'madness'],
};

/** Settings of a new room (unknown / unfinished modes are refused by `validateNewRoom`). */
export function roomSettingsFor(patch: Partial<RoomSettings> | undefined): RoomSettings {
  const s = { ...DEFAULT_SETTINGS, ...patch } as RoomSettings;
  const mode = modeOf(s.mode);
  if (mode.teams) s.maxPlayers = 2 * Math.max(2, Math.min(5, s.teamSize));
  else s.maxPlayers = Math.max(Math.min(s.maxPlayers, mode.maxPlayers), MIN_PLAYERS);
  return s;
}

/** Server check for createRoom: the mode must exist and be playable in this build. */
export function validateNewRoom(patch: Partial<RoomSettings> | undefined): ErrorCode | null {
  if (patch?.mode !== undefined && !(modeOf(patch.mode).id === patch.mode && MODES[patch.mode].ready)) return 'MODE_UNAVAILABLE';
  if (patch?.tournamentModes?.some((m) => !MODES[m]?.ready || !TOURNAMENT_MODES.includes(m))) return 'MODE_UNAVAILABLE';
  return null;
}

const emptyStats = (): PlayerStats => ({ roundsSurvived: 0, timesDestroyer: 0, eliminationsCaused: 0, blocksDestroyed: 0, selfHits: 0, fellOffEdge: 0, closeCalls: 0 });

const ROUND_PHASES: Phase[] = ['ROLE_ASSIGNMENT', 'MOVEMENT', 'FREEZE', 'REVEAL', 'DANGER', 'COLLAPSE', 'ROUND_RESULT'];

export class GameEngine {
  readonly code: string;
  settings: RoomSettings;
  phase: Phase = 'LOBBY';
  round = 0;
  matchId = 0;
  phaseEndsAt: number | null = null;
  phaseDuration = 0;
  hostId: string | null = null;
  board: Board;
  readonly members = new Map<string, Member>();
  current: RoundManager | null = null;
  destroyerHistory: DestroyerHistoryEntry[] = [];
  /** Server attribution of every elimination of the match (public only in the game-over data). */
  killLog: NonNullable<GameOverData['kills']> = [];
  /** GAME_OVER: rematch / emotes / back-to-lobby wait until the winner's victory ceremony is over (server time). */
  ceremonyUntil = 0;
  gameOver: GameOverData | null = null;
  matchStartedAt: number | null = null;
  suddenDeathActive = false;
  suddenDeathRounds = 0;
  /** Rounds in a row without eliminations. */
  stallRounds = 0;
  history: RoundSummary[] = [];
  readonly stats = new Map<string, PlayerStats>();
  targetLockAt: number | null = null;
  /** Public observations for bots: distance each player moved per round (from revealed positions only). */
  readonly observedMoves = new Map<string, number[]>();
  private profiles = new Map<string, BotProfile>();

  private readonly scheduler: Scheduler;
  private readonly rng: Rng;
  private readonly output: EngineOutput;
  private readonly timings: PhaseTimings;
  /** Exposed read-only for tests; its state is never serialized. */
  readonly roles: RoleManager;
  private readonly maps: MapManager;
  private readonly bots: BotManager;
  private timer: TimerHandle | null = null;
  /** Simulation tick (MOVEMENT only). Not a round timer: it never changes phases. */
  private tickTimer: TimerHandle | null = null;
  private tickCount = 0;
  private brains = new Map<string, BotBrain>();
  private joinCounter = 0;
  private botCounter = 0;
  private disposed = false;
  /** Active Block Brawls (FINAL_* phases only; several local ones can run in parallel). Fully public. */
  brawls: Brawl[] = [];
  /** Summary of every brawl of the match (GAME_OVER). */
  private brawlLog: NonNullable<GameOverData['brawls']> = [];
  private brawlSeq = 0;
  private elimCounter = 0;
  /** Evaluates closed press windows during FINAL_DUEL (not a phase timer; may only END the brawls early via setPhase). */
  private duelTimer: TimerHandle | null = null;
  private botSeq = new Map<string, number>();
  /**
   * P15.12: each bot's press rate for the current brawl (new modes only — Classic keeps its fixed rates). Easy /
   * Normal / Hard set the centre, every bot gets its own ±25 % "performance"; never above the human cap.
   */
  private botRates = new Map<string, number>();
  /** The FINAL brawl (everyone alive stranded together) can start at most once per match. */
  private showdownDone = false;

  /** Effects used this match (rotation). Presentation only. */
  effectHistory: DestructionEffectId[] = [];

  // ───────────── P15 Game Modes (all server-side; the client only ever reads the public result) ─────────────
  /** Mode of the running match (inside a tournament: the current match's mode). */
  matchMode: ModeId = 'classic';
  /** Brawl Royale series (bouts of the current match). */
  series: { needed: number; of: number; bout: number; wins: Map<string, number>; bouts: { winnerId: string | null; reason: import('../types').BrawlEndReason }[] } | null = null;
  /** Tournament of this room (kept between its matches; cleared back in the lobby). */
  tour: (Omit<TournamentState, 'standings'> & { scores: Map<string, TournamentScore> }) | null = null;
  /** Random Madness: rule of the previous round (never twice in a row). */
  private lastModifier: ModifierId | null = null;
  /** Infection: every conversion of the match. */
  private converts: { id: string; round: number; how: 'start' | 'attack' | 'environment' | 'self' }[] = [];
  /** Power-Up: blocks destroyed by ATTACKS (the only ones a Repair Token can rebuild). */
  private attackHoles = new Set<string>();
  /** Kill attribution of the current round's attack victims (victim → killer, null = nobody reliably). */
  private roundKillers = new Map<string, string | null>();

  get rules(): ModeDef {
    return MODES[this.matchMode] ?? MODES.classic;
  }
  /**
   * Separate generator for presentation choices so picking an effect never shifts the game RNG
   * stream (bots, roles, spawns stay exactly as before).
   */
  private fxSeed = (Date.now() ^ 0x5bd1e995) >>> 0;
  private fxRng: Rng = (max: number) => {
    this.fxSeed = (Math.imul(this.fxSeed, 1664525) + 1013904223) >>> 0;
    return max <= 1 ? 0 : this.fxSeed % max;
  };

  constructor(opts: EngineOptions) {
    this.code = opts.code;
    this.settings = roomSettingsFor(opts.settings);
    this.matchMode = this.settings.mode === 'tournament' ? 'classic' : this.settings.mode;
    this.scheduler = opts.scheduler;
    this.rng = opts.rng;
    this.output = opts.output;
    this.timings = { ...DEFAULT_TIMINGS, ...opts.timings };
    this.roles = new RoleManager(this.rng);
    this.maps = new MapManager(this.rng);
    this.bots = new BotManager(this.rng);
    this.board = this.previewBoard();
  }

  // ───────────────────────────── membership ─────────────────────────────

  get humanCount() {
    return [...this.members.values()].filter((m) => !m.isBot).length;
  }

  get connectedHumans() {
    return [...this.members.values()].filter((m) => !m.isBot && m.connected);
  }

  addMember(id: string, rawName: string, isBot = false): ErrorCode | null {
    if (this.members.has(id)) return 'ALREADY_IN_ROOM';
    if (this.members.size >= this.settings.maxPlayers) return 'ROOM_FULL';
    const inLobby = this.phase === 'LOBBY';
    const member: Member = {
      id,
      name: this.uniqueName(rawName),
      color: this.freeColor(),
      isBot,
      connected: true,
      inMatch: false,
      alive: false,
      position: null,
      lobbyReady: isBot,
      eliminatedRound: null,
      joinOrder: this.joinCounter++,
      look: isBot ? loadoutIds(randomLoadout(this.fxRng)) : null,
    };
    if (modeOf(this.settings.mode).teams && inLobby) member.team = this.smallerTeam();
    this.members.set(id, member);
    if (!this.hostId && !isBot) this.hostId = id;
    if (inLobby) this.board = this.previewBoard();
    this.broadcast();
    this.sendPrivate(id);
    return null;
  }

  removeMember(id: string) {
    const m = this.members.get(id);
    if (!m) return;
    this.members.delete(id);
    this.brains.delete(id);
    if (this.hostId === id) this.hostId = this.pickNewHost();
    if (this.phase === 'LOBBY') this.board = this.previewBoard();

    // A brawler who leaves for good (after the reconnect grace) forfeits their brawl.
    if (this.phase === 'FINAL_COUNTDOWN' || this.phase === 'FINAL_DUEL') {
      const b = this.brawls.find((x) => x.fighter(id) && !x.result);
      if (b) {
        b.forfeit(id, this.scheduler.now());
        if (this.phase === 'FINAL_DUEL' && this.brawls.every((x) => x.result)) return this.finishBrawls();
        this.broadcast();
        return;
      }
    }
    // If too few living players remain before the round is resolved, end immediately.
    if (['COUNTDOWN', 'ROLE_ASSIGNMENT', 'MOVEMENT'].includes(this.phase) && this.matchOver()) {
      this.endMatch();
      return;
    }
    if (this.phase === 'LOBBY') this.maybeAutoStart();
    this.broadcast();
  }

  setConnected(id: string, connected: boolean) {
    const m = this.members.get(id);
    if (!m || m.connected === connected) return;
    m.connected = connected;
    if (!connected && this.hostId === id) {
      const next = this.pickNewHost();
      if (next) this.hostId = next;
    }
    if (connected && !this.hostId && !m.isBot) this.hostId = id;
    this.broadcast();
    if (connected) {
      this.sendPrivate(id);
      this.sendMove(id);
    }
  }

  setLobbyReady(id: string, ready: boolean): ErrorCode | null {
    const m = this.members.get(id);
    if (!m) return 'NOT_IN_ROOM';
    if (this.phase !== 'LOBBY') return 'WRONG_PHASE';
    m.lobbyReady = ready;
    this.broadcast();
    this.maybeAutoStart();
    return null;
  }

  updateSettings(byId: string, patch: SettingsPatch): ErrorCode | null {
    if (byId !== this.hostId) return 'NOT_HOST';
    if (this.phase !== 'LOBBY') return 'WRONG_PHASE';
    const next = { ...this.settings, ...patch } as RoomSettings;
    // P15: the mode must be playable and fit everyone already in the room; mode-only values are re-derived.
    const mode = modeOf(next.mode);
    if (!mode.ready || mode.id !== next.mode) return 'MODE_UNAVAILABLE';
    if (patch.tournamentModes?.some((m) => !MODES[m]?.ready || !TOURNAMENT_MODES.includes(m))) return 'MODE_UNAVAILABLE';
    if (this.members.size > mode.maxPlayers) return 'MODE_PLAYERS';
    const modeChanged = next.mode !== this.settings.mode;
    if (mode.teams) {
      if (modeChanged && patch.teamSize === undefined) next.teamSize = Math.max(2, Math.min(5, Math.ceil(this.members.size / 2)));
      if (2 * next.teamSize < this.members.size) return 'MODE_PLAYERS';
      next.maxPlayers = 2 * next.teamSize;
    } else if (next.maxPlayers > mode.maxPlayers) next.maxPlayers = mode.maxPlayers;
    if (next.maxPlayers < this.members.size) next.maxPlayers = Math.max(this.members.size, MIN_PLAYERS);
    this.settings = next;
    this.matchMode = next.mode === 'tournament' ? 'classic' : next.mode;
    if (modeChanged || patch.teamSize !== undefined) this.assignTeams(false);
    this.board = this.previewBoard();
    this.broadcast();
    return null;
  }

  // ───────────────────────────── teams (Team Betrayal) ─────────────────────────────

  private teamCount(t: TeamId) {
    return [...this.members.values()].filter((m) => m.team === t).length;
  }

  private smallerTeam(): TeamId {
    return this.teamCount('blue') < this.teamCount('red') ? 'blue' : 'red';
  }

  /**
   * Gives every member a team (team modes) or clears teams (other modes). `random` = shuffle everyone
   * (server RNG); otherwise members keep their team unless it is over the size, then bots move first.
   */
  private assignTeams(random: boolean) {
    const all = [...this.members.values()].sort((a, b) => a.joinOrder - b.joinOrder);
    if (!modeOf(this.settings.mode).teams) {
      for (const m of all) delete m.team;
      return;
    }
    const size = this.settings.teamSize;
    if (random) {
      const order = [...all];
      for (let i = order.length - 1; i > 0; i--) {
        const j = this.rng(i + 1);
        [order[i], order[j]] = [order[j], order[i]];
      }
      order.forEach((m, i) => (m.team = TEAM_IDS[i % 2]));
      return;
    }
    for (const m of all) if (m.team !== 'red' && m.team !== 'blue') m.team = null;
    // Too many on one side (team size lowered): move the latest bots first, then the latest humans.
    for (const t of TEAM_IDS) {
      const list = all.filter((m) => m.team === t).sort((a, b) => Number(b.isBot) - Number(a.isBot) || b.joinOrder - a.joinOrder);
      while (list.length > size) list.shift()!.team = null;
    }
    // Then balance: everyone without a team (and extras) go to the smaller side.
    for (const m of all) if (!m.team) m.team = this.smallerTeam();
    for (;;) {
      const r = all.filter((m) => m.team === 'red');
      const b = all.filter((m) => m.team === 'blue');
      const [big, small] = r.length > b.length + 1 ? [r, 'blue' as TeamId] : b.length > r.length + 1 ? [b, 'red' as TeamId] : [null, null];
      if (!big || !small) break;
      const mover = [...big].sort((x, y) => Number(y.isBot) - Number(x.isBot) || y.joinOrder - x.joinOrder)[0];
      mover.team = small;
    }
  }

  /** A player picks their own team (lobby; not over the team size). */
  setTeam(id: string, team: TeamId): ErrorCode | null {
    const m = this.members.get(id);
    if (!m) return 'NOT_IN_ROOM';
    if (this.phase !== 'LOBBY') return 'WRONG_PHASE';
    if (!modeOf(this.settings.mode).teams) return 'WRONG_PHASE';
    if (m.team === team) return null;
    if (this.teamCount(team) >= this.settings.teamSize) return 'TEAM_FULL';
    m.team = team;
    m.lobbyReady = m.isBot;
    this.broadcast();
    return null;
  }

  /** Host: balance the teams, or shuffle everyone (Random Teams). */
  autoTeams(byId: string, random: boolean): ErrorCode | null {
    if (byId !== this.hostId) return 'NOT_HOST';
    if (this.phase !== 'LOBBY') return 'WRONG_PHASE';
    if (!modeOf(this.settings.mode).teams) return 'WRONG_PHASE';
    this.assignTeams(random);
    this.broadcast();
    return null;
  }

  /**
   * Equip cosmetics (presentation only — never changes rules, speed, hitbox or results). Allowed only in
   * the lobby and after a match, so a look never changes (or signals anything) during the secret phases.
   * Every id must exist in the catalog, be built, one per slot, and the combination must be allowed.
   * Demo limitation: ownership cannot be verified without accounts (docs/COSMETICS.md).
   */
  setCosmetics(id: string, ids: readonly string[]): ErrorCode | null {
    const m = this.members.get(id);
    if (!m) return 'NOT_IN_ROOM';
    if (this.phase !== 'LOBBY' && this.phase !== 'GAME_OVER' && m.inMatch) return 'WRONG_PHASE';
    const l = loadoutFromIds(ids);
    if (!l || !validateLoadout(l).ok) return 'INVALID_COSMETIC';
    const next = loadoutIds(l);
    if (m.look && m.look.join() === next.join()) return null;
    m.look = next;
    this.broadcast();
    this.sendPrivate(id); // my own kill effect is only in my private state
    return null;
  }

  addBot(byId: string): ErrorCode | null {
    if (byId !== this.hostId) return 'NOT_HOST';
    if (this.phase !== 'LOBBY') return 'WRONG_PHASE';
    if (this.members.size >= this.settings.maxPlayers) return 'ROOM_FULL';
    const name = `BOT ${BOT_NAMES[this.botCounter % BOT_NAMES.length]}`;
    const id = `bot-${this.code}-${++this.botCounter}`;
    return this.addMember(id, name, true);
  }

  removeBot(byId: string, botId: string): ErrorCode | null {
    if (byId !== this.hostId) return 'NOT_HOST';
    if (this.phase !== 'LOBBY') return 'WRONG_PHASE';
    const m = this.members.get(botId);
    if (!m || !m.isBot) return 'BAD_PAYLOAD';
    this.removeMember(botId);
    return null;
  }

  // ───────────────────────────── match flow ─────────────────────────────

  startMatch(byId: string | null): ErrorCode | null {
    if (byId !== null && byId !== this.hostId) return 'NOT_HOST';
    if (this.phase !== 'LOBBY' && this.phase !== 'GAME_OVER') return 'WRONG_PHASE';
    // P15: the room mode decides the match mode (a tournament plays its scheduled modes in turn).
    const roomMode = modeOf(this.settings.mode);
    if (!roomMode.ready) return 'MODE_UNAVAILABLE';
    let participants = [...this.members.values()];
    let nextMode: ModeId = roomMode.id;
    let tourNext: (typeof this.tour & object) | null = null;
    if (roomMode.id === 'tournament') {
      const running = this.tour && !this.tour.done ? this.tour : null;
      if (running) {
        participants = participants.filter((m) => running.roster.includes(m.id));
        nextMode = running.schedule[running.index + 1] ?? 'classic';
        tourNext = running;
      } else {
        if (participants.length < roomMode.minPlayers) return 'NOT_ENOUGH_PLAYERS';
        nextMode = 'classic';
      }
    }
    if (participants.length < MIN_PLAYERS) return 'NOT_ENOUGH_PLAYERS';
    if (roomMode.id !== 'tournament' && participants.length < roomMode.minPlayers) return 'NOT_ENOUGH_PLAYERS';
    if (roomMode.id !== 'tournament' && participants.length > roomMode.maxPlayers) return 'MODE_PLAYERS';
    if (roomMode.teams) {
      const red = participants.filter((m) => m.team === 'red').length;
      const blue = participants.filter((m) => m.team === 'blue').length;
      if (red !== blue || red < 2 || red + blue !== participants.length) return 'TEAMS_UNEVEN';
    }
    if (roomMode.id === 'tournament') {
      if (tourNext) tourNext.index++;
      else this.startTournament(participants);
      nextMode = this.tour!.schedule[this.tour!.index];
      this.tour!.nextAt = null;
    }
    this.matchMode = nextMode;

    this.matchId++;
    this.round = 0;
    this.current = null;
    this.gameOver = null;
    this.destroyerHistory = [];
    this.killLog = [];
    this.history = [];
    this.effectHistory = [];
    this.roles.reset(); // destroyer counters never carry over between matches
    this.brawls = [];
    this.brawlLog = [];
    this.brawlSeq = 0;
    this.elimCounter = 0;
    this.showdownDone = false;
    this.stallRounds = 0;
    this.suddenDeathActive = false;
    this.suddenDeathRounds = 0;
    this.targetLockAt = null;
    this.stats.clear();
    this.observedMoves.clear();
    this.profiles.clear();
    for (const m of participants) {
      this.stats.set(m.id, emptyStats());
      if (m.isBot) this.profiles.set(m.id, BOT_PROFILES[this.rng(BOT_PROFILES.length)]);
    }
    const mapId = this.maps.resolveMap(this.settings.map);
    const size = this.maps.resolveSize(this.settings.gridSize, participants.length);
    this.board = this.maps.createBoard(mapId, size);
    // Captured before anything is destroyed: the barrier follows the ORIGINAL outer perimeter only.
    this.exterior = exteriorCells(this.board.size, new Set(this.board.holes));
    const spawns = this.maps.spawns(this.board, participants.length);
    participants.forEach((m, i) => {
      m.inMatch = true;
      m.alive = true;
      m.eliminatedRound = null;
      m.elimOrder = 0;
      m.lobbyReady = m.isBot;
      m.position = [spawns[i][0], spawns[i][1]];
    });
    for (const m of this.members.values()) if (!participants.includes(m)) m.inMatch = false;
    this.setupModeMatch(participants);
    if (this.rules.brawls === 'only') return this.startBrawlRoyale(participants);
    this.matchStartedAt = this.scheduler.now() + this.ms('countdown');
    this.setPhase('COUNTDOWN', this.ms('countdown'));
    return null;
  }

  /** Mode-specific state of a new match (nothing for Classic — no extra RNG draws, no new fields). */
  private setupModeMatch(participants: Member[]) {
    const r = this.rules;
    this.series = null;
    this.converts = [];
    this.attackHoles.clear();
    this.roundKillers.clear();
    this.lastModifier = null;
    for (const m of participants) {
      delete m.infected;
      delete m.infectedHow;
      delete m.respawnedRound;
      m.power = null;
    }
    if (r.destroyers === 'infection') {
      const zero = participants[this.rng(participants.length)];
      for (const m of participants) m.infected = m === zero;
      zero.infectedHow = 'start';
      this.converts.push({ id: zero.id, round: 0, how: 'start' });
    }
    if (r.powers) for (const m of participants) m.power = { id: POWER_IDS[this.rng(POWER_IDS.length)], temporary: false };
    if (r.teams || r.destroyers !== 'single' || r.powers) for (const m of participants) Object.assign(this.stats.get(m.id)!, this.modeStatFields());
  }

  /** Extra per-player stats of a mode (absent in Classic, so its results stay byte-identical). */
  private modeStatFields(): Partial<PlayerStats> {
    const r = this.rules;
    return {
      ...(r.teams ? { teamKills: 0 } : {}),
      ...(r.powers || r.modifiers ? { powersUsed: 0 } : {}),
      ...(r.destroyers === 'infection' ? { infections: 0, respawns: 0 } : {}),
    };
  }

  /** Phase length for the running mode (Speed: never longer than its own table). */
  private ms(key: 'countdown' | 'roleAssignment' | 'freeze' | 'reveal' | 'danger' | 'collapse' | 'roundResult'): number {
    const base = this.timings[key];
    if (this.matchMode !== 'speed') return base;
    const sp = GameBalanceConfig.modes.speed.phases;
    const map = { countdown: sp.countdownMs, roleAssignment: sp.observeMs, freeze: sp.freezeMs, reveal: sp.revealMs, danger: sp.dangerMs, collapse: sp.collapseMs, roundResult: sp.roundResultMs };
    return Math.min(base, map[key]);
  }

  // ───────────────────────────── Tournament ─────────────────────────────

  private startTournament(roster: Member[]) {
    const eligible = this.settings.tournamentModes.filter((m) => TOURNAMENT_MODES.includes(m) && MODES[m].ready && MODES[m].minPlayers <= roster.length && MODES[m].maxPlayers >= roster.length);
    const schedule = tournamentSchedule(this.settings.tournamentLength, eligible.length ? eligible : ['classic'], this.rng);
    const scores = new Map<string, TournamentScore>();
    for (const m of roster) scores.set(m.id, { playerId: m.id, name: m.name, color: m.color, points: 0, places: [], matches: 0, left: false });
    this.tour = { schedule, index: 0, roster: roster.map((m) => m.id), scores, nextAt: null, done: false, key: `${this.code}-T-${this.matchId + 1}-${this.fxRng(1e9).toString(36)}` };
  }

  tournamentState(): TournamentState | null {
    const t = this.tour;
    if (!t) return null;
    for (const s of t.scores.values()) s.left = !this.members.has(s.playerId);
    return { schedule: [...t.schedule], index: t.index, roster: [...t.roster], standings: rankStandings(t.scores.values()), nextAt: t.nextAt, done: t.done, key: t.key };
  }

  // ───────────────────────────── Brawl Royale ─────────────────────────────

  /**
   * Brawl Royale: no secret phase — everyone straight onto the arena (the middle block; drawn as a 3×3 island, see
   * brawlArenaScale), bouts until the series ends.
   */
  private startBrawlRoyale(participants: Member[]): null {
    const c = Math.floor(this.board.size / 2);
    const half = (brawlArenaScale('brawl_royale', participants.length) - 1) / 2;
    for (let x = 0; x < this.board.size; x++) for (let y = 0; y < this.board.size; y++) if (Math.abs(x - c) > half || Math.abs(y - c) > half) this.board.holes.add(`${x},${y}`);
    for (let x = c - half; x <= c + half; x++) for (let y = c - half; y <= c + half; y++) this.board.holes.delete(`${x},${y}`);
    const of = this.matchMode === 'brawl_royale' && this.settings.mode !== 'tournament' ? this.settings.series : 1;
    this.series = { needed: Math.ceil(of / 2), of, bout: 0, wins: new Map(participants.map((m) => [m.id, 0])), bouts: [] };
    this.matchStartedAt = this.scheduler.now();
    this.nextBout();
    return null;
  }

  private nextBout() {
    const sr = this.series!;
    sr.bout++;
    const c = Math.floor(this.board.size / 2);
    const ids: string[] = [];
    for (const m of this.members.values()) {
      if (!m.inMatch) continue;
      m.alive = true;
      m.eliminatedRound = null;
      m.elimOrder = 0;
      m.position = [c, c];
      ids.push(m.id);
    }
    this.showdownDone = false;
    this.beginBrawls([{ cell: [c, c], ids }], true);
  }

  playAgain(byId: string): ErrorCode | null {
    if (this.phase !== 'GAME_OVER') return 'WRONG_PHASE';
    if (byId === this.hostId && this.ceremonyRunning()) return 'CEREMONY_RUNNING';
    // Quick Rematch keeps the mode and its settings. In a tournament it means "next match" (host only); a
    // finished tournament starts a new one.
    return this.startMatch(byId);
  }

  /** Recent emotes (presentation). */
  emotes: { playerId: string; emote: string; at: number }[] = [];
  private lastEmote = new Map<string, number>();
  recentEmotes() {
    const now = this.scheduler.now();
    return this.emotes.filter((e) => e.at > now - 4000);
  }
  /**
   * Plays the player's EQUIPPED emote (from their validated look) for everyone — lobby / after the match
   * only (never during the secret phases), max one per 2.5 s.
   */
  emote(id: string): ErrorCode | null {
    const m = this.members.get(id);
    if (!m) return 'NOT_IN_ROOM';
    if (this.phase !== 'LOBBY' && this.phase !== 'GAME_OVER') return 'WRONG_PHASE';
    if (this.ceremonyRunning()) return 'CEREMONY_RUNNING';
    const now = this.scheduler.now();
    if (now - (this.lastEmote.get(id) ?? -1e9) < 2500) return 'RATE_LIMITED';
    const emote = m.look?.find((x) => x.startsWith('emote.')) ?? 'emote.wave';
    this.lastEmote.set(id, now);
    this.emotes = [...this.emotes.filter((e) => e.at > now - 4000), { playerId: id, emote, at: now }].slice(-12);
    this.broadcast();
    return null;
  }

  /** True while the winner's victory ceremony is shown (server time; the server never waits for clients). */
  ceremonyRunning(): boolean {
    return this.phase === 'GAME_OVER' && this.scheduler.now() < this.ceremonyUntil;
  }

  toLobby(byId: string | null): ErrorCode | null {
    if (byId !== null && byId !== this.hostId) return 'NOT_HOST';
    if (this.phase !== 'GAME_OVER') return 'WRONG_PHASE';
    if (byId !== null && this.ceremonyRunning()) return 'CEREMONY_RUNNING';
    // A running tournament goes on by itself; it can't be left for the lobby half-way.
    if (byId !== null && this.tour && !this.tour.done) return 'TOURNAMENT_RUNNING';
    this.resetToLobby();
    return null;
  }

  /** Validates the caller's right to act in the current movement phase. */
  private movementCheck(id: string, round: number): ErrorCode | null {
    const m = this.members.get(id);
    if (!m) return 'NOT_IN_ROOM';
    if (!m.inMatch) return 'NOT_IN_MATCH';
    if (!m.alive) return 'NOT_ALIVE';
    if (this.phase !== 'MOVEMENT' || !this.current) return 'WRONG_PHASE';
    if (round !== this.round) return 'WRONG_ROUND';
    // The timer is authoritative: nothing changes after the deadline.
    if (this.phaseEndsAt !== null && this.scheduler.now() > this.phaseEndsAt) return 'WRONG_PHASE';
    return null;
  }

  /** Fixed-tick movement inputs from a human player (never positions). */
  applyMoveInputs(id: string, round: number, inputs: MoveInput[]): ErrorCode | null {
    const err = this.movementCheck(id, round);
    if (err) return err;
    return this.current!.applyInputs(id, inputs, this.moveRules(), this.scheduler.now());
  }

  /** Destroyer places / moves / rotates / clears the attack until the movement time runs out. */
  setTarget(id: string, round: number, anchor: Cell | null, rotation: number, cells?: readonly Cell[]): ErrorCode | null {
    const err = this.movementCheck(id, round);
    if (err) return err;
    if (this.targetLockAt !== null && this.scheduler.now() >= this.targetLockAt && this.current!.isDestroyer(id)) return 'TARGET_LOCKED';
    const res = this.current!.setTarget(id, anchor, rotation, this.board, cells);
    if (!res) this.sendPrivate(id);
    return res;
  }

  /**
   * One Block Brawl / Final Showdown press. Only active fighters of that brawl (by its unique id), only
   * during FINAL_DUEL; seq must increase; the shared window cap rejects presses above the configured
   * rate (keyboard = touch). Spectators, eliminated players and players of another brawl are refused.
   */
  push(id: string, brawlId: string, seq: number): ErrorCode | null {
    const m = this.members.get(id);
    if (!m) return 'NOT_IN_ROOM';
    const b = this.brawls.find((x) => x.id === brawlId);
    if (!b) return 'WRONG_ROUND';
    if (this.phase !== 'FINAL_DUEL') return 'WRONG_PHASE';
    return b.press(id, seq, this.scheduler.now());
  }

  matchSeconds(): number {
    return this.matchStartedAt === null ? 0 : Math.max(0, (this.scheduler.now() - this.matchStartedAt) / 1000);
  }

  /** Original exterior of the current match's map (Edge Falling OFF barrier). */
  private exterior: Set<string> = new Set();

  moveRules(): MoveRules {
    const mod = this.current?.modifier ?? null;
    const base = MOVE_CONFIG.speeds[this.settings.moveSpeed] ?? MOVE_CONFIG.speeds.normal;
    if (!mod)
      return {
        speed: base,
        sprintEnabled: this.settings.sprint,
        board: this.board,
        barrier: this.settings.edgeFalling === false ? this.exterior : null,
      };
    // Random Madness: the round's rule (public) — the client builds exactly the same rules for its prediction.
    const mv = modifierMove(mod);
    return {
      speed: base * mv.speedMul,
      sprintEnabled: this.settings.sprint,
      board: this.board,
      barrier: edgeFallingFor(this.settings.edgeFalling !== false, mod) ? null : this.exterior,
      ...(mv.staminaMax !== undefined ? { staminaMax: mv.staminaMax } : {}),
    };
  }

  // ───────────────────────────── Power-Up ─────────────────────────────

  /**
   * Use my power. Movement powers: during MOVEMENT, from input `seq` on (the next input I send). Repair Token:
   * during the observation phase, on `cell`. Every check is the server's; the use is never broadcast during the
   * secret movement (my client predicts it, nobody else hears or sees anything).
   */
  usePower(id: string, round: number, seq?: number, cell?: Cell): ErrorCode | null {
    const m = this.members.get(id);
    if (!m) return 'NOT_IN_ROOM';
    if (!m.inMatch) return 'NOT_IN_MATCH';
    if (!m.alive) return 'NOT_ALIVE';
    if (!m.power) return 'NO_POWER';
    if (round !== this.round || !this.current) return 'WRONG_ROUND';
    const def = POWERS[m.power.id];
    if (def.phase === 'ROLE_ASSIGNMENT') {
      if (this.phase !== 'ROLE_ASSIGNMENT' || !cell) return 'WRONG_PHASE';
      const err = this.repair(m, cell);
      if (err) return err;
    } else {
      if (this.phase !== 'MOVEMENT' || seq === undefined) return 'WRONG_PHASE';
      if (this.phaseEndsAt !== null && this.scheduler.now() > this.phaseEndsAt) return 'WRONG_PHASE';
      const err = this.current.activatePower(id, m.power.id, seq, GameBalanceConfig.modes.powerup.maxLeadInputs);
      if (err) return err;
    }
    m.power = null;
    const st = this.stats.get(id);
    if (st) st.powersUsed = (st.powersUsed ?? 0) + 1;
    this.sendPrivate(id);
    return null;
  }

  /**
   * Repair Token: a block destroyed by an ATTACK, next to the block I stand on (8 neighbours). Never shrink,
   * never during sudden death (the shrink ring was already announced), first valid request wins.
   */
  private repair(m: Member, cell: Cell): ErrorCode | null {
    const k = cellKey(cell);
    if (this.suddenDeathActive || !this.attackHoles.has(k) || !this.board.holes.has(k)) return 'INVALID_TARGET';
    if (this.current?.shrink.some((c) => cellKey(c) === k)) return 'INVALID_TARGET';
    const p = m.position;
    const own = p ? supportingCell(p[0], p[1], this.board) : null;
    if (!own || Math.max(Math.abs(own[0] - cell[0]), Math.abs(own[1] - cell[1])) !== 1) return 'INVALID_TARGET';
    this.board.holes.delete(k);
    this.attackHoles.delete(k);
    this.broadcast();
    return null;
  }

  /** Bots use powers through the same checks (energy when low on stamina, the others at a random moment). */
  private botPower(id: string, mover: { state: { stamina: number; fallen: boolean }; lastSeq: number }, seq: number, cur: RoundManager) {
    const m = this.members.get(id);
    if (!m?.power || POWERS[m.power.id].phase !== 'MOVEMENT' || mover.state.fallen) return;
    const p = m.power.id;
    const total = Math.floor((cur.moveSeconds * 1000) / TICK_MS);
    const want =
      p === 'energy_boost'
        ? mover.state.stamina < 0.8 && this.tickCount > 10
        : p === 'phase_step'
          ? this.tickCount === Math.floor(total * 0.75)
          : this.tickCount === Math.floor(total * 0.35);
    if (want) this.usePower(id, this.round, seq);
  }

  /** Bot repairs at the start of a round: an attack hole next to it, if any. */
  private botRepairs() {
    if (!this.rules.powers) return;
    for (const id of this.aliveIds()) {
      const m = this.members.get(id)!;
      if (!m.isBot || m.power?.id !== 'repair_token' || !m.position) continue;
      const own = supportingCell(m.position[0], m.position[1], this.board);
      if (!own) continue;
      for (const k of [...this.attackHoles].sort()) {
        const [x, y] = k.split(',').map(Number);
        if (Math.max(Math.abs(x - own[0]), Math.abs(y - own[1])) === 1 && !this.usePower(id, this.round, undefined, [x, y])) break;
      }
    }
  }

  dispose() {
    this.disposed = true;
    this.clearTimer();
  }

  moveSnapshot(id: string): MoveSnapshot | null {
    return this.phase === 'MOVEMENT' ? this.current?.snapshot(id) ?? null : null;
  }

  // ───────────────────────────── views ─────────────────────────────

  publicState(): PublicRoomState {
    return StateSerializer.toPublic(this, this.scheduler.now());
  }

  privateState(id: string): PrivateState {
    return StateSerializer.toPrivate(this, id);
  }

  aliveIds(): string[] {
    return [...this.members.values()].filter((m) => m.inMatch && m.alive).map((m) => m.id);
  }

  /** Testing/inspection helper — never serialized to clients. */
  _secretDestroyer(): string | null {
    return this.current?.destroyerId ?? null;
  }

  /** Testing/inspection helper — never serialized to clients. */
  _secretDestroyers(): string[] {
    return this.current ? [...this.current.destroyerIds] : [];
  }

  // ───────────────────────────── internals ─────────────────────────────

  private setPhase(phase: Phase, durationMs: number | null) {
    this.clearTimer();
    this.phase = phase;
    this.phaseDuration = durationMs ?? 0;
    this.phaseEndsAt = durationMs === null ? null : this.scheduler.now() + durationMs;
    if (durationMs !== null) this.timer = this.scheduler.setTimeout(() => this.onPhaseTimeout(phase), durationMs);
    this.broadcast();
    this.sendPrivateAll();
  }

  private clearTimer() {
    if (this.timer) this.scheduler.clearTimeout(this.timer);
    this.timer = null;
    if (this.tickTimer) this.scheduler.clearTimeout(this.tickTimer);
    this.tickTimer = null;
    if (this.duelTimer) this.scheduler.clearTimeout(this.duelTimer);
    this.duelTimer = null;
  }

  private onPhaseTimeout(expected: Phase) {
    if (this.disposed || this.phase !== expected) return;
    switch (expected) {
      case 'COUNTDOWN':
        return this.beginRound();
      case 'ROLE_ASSIGNMENT':
        return this.beginMovement();
      case 'MOVEMENT':
        return this.endMovement();
      case 'FREEZE':
        return this.beginReveal();
      case 'REVEAL':
        return this.setPhase('DANGER', this.ms('danger'));
      case 'DANGER':
        return this.beginCollapse();
      case 'COLLAPSE':
        return this.endRound();
      case 'ROUND_RESULT':
        return this.nextRoundOrEnd();
      case 'FINAL_COUNTDOWN':
        return this.startBrawls();
      case 'FINAL_DUEL':
        return this.finishBrawls(true);
      case 'FINAL_RESULT':
        return this.afterBrawls();
      case 'GAME_OVER':
        // Tournament between matches: the next match; otherwise back to the lobby.
        if (this.tour && !this.tour.done) {
          if (!this.startMatch(null)) return;
          this.tour.done = true; // not enough players left for the next match: the tournament ends here
        }
        return this.resetToLobby();
    }
  }

  private tempo(): TempoContext {
    return {
      alive: this.aliveIds().length,
      board: this.board,
      stallRounds: this.stallRounds,
      matchSeconds: this.matchSeconds(),
      round: this.round,
      suddenDeath: this.suddenDeathActive,
    };
  }

  private beginRound() {
    if (this.matchOver()) return this.endMatch();
    // Checked before any destroyer pick, attack draw/fallback or sudden-death step.
    if (this.showdownReady()) return this.beginBrawls([this.finalGroup()!], true);
    this.round++;
    const r = this.rules;
    // Infection: fallen infected come back before anything of the round is decided (positions are public now).
    if (r.destroyers === 'infection' && !this.respawnInfected()) return this.endMatch();
    const alive = this.aliveIds();
    const ctx = this.tempo();
    const speed = this.matchMode === 'speed' ? GameBalanceConfig.modes.speed : null;
    if (this.settings.suddenDeath && !this.suddenDeathActive && shouldStartSuddenDeath(ctx, speed?.suddenDeath)) {
      this.suddenDeathActive = true;
      ctx.suddenDeath = true;
    }
    // Random Madness: one rule for this round, drawn first (it can change everything below).
    const modifier = r.modifiers
      ? pickModifier(
          {
            alive: alive.length,
            previous: this.lastModifier,
            edgeFalling: this.settings.edgeFalling !== false,
            allowEdgeOverride: this.settings.madnessEdge,
            canShrink: shrinkRing(this.board, alive.length).length > 0,
            suddenDeath: this.suddenDeathActive,
            mixedAttacks: this.settings.attackMode === 'mixed',
          },
          this.rng,
        )
      : null;
    this.lastModifier = modifier;
    // Weighted random draw (server only): longer waits weigh more, max two rounds in a row.
    const destroyers = this.drawDestroyers(alive, modifier);
    for (const id of destroyers) this.stats.get(id)!.timesDestroyer++;
    const starts = new Map<string, Vec2>();
    for (const id of alive) starts.set(id, this.members.get(id)!.position!);
    if (this.suddenDeathActive) this.suddenDeathRounds++;
    const sd = GameBalanceConfig.suddenDeath;
    const shrinkNow = this.suddenDeathActive && sd.shrinkPlatform && (this.suddenDeathRounds - 1) % sd.shrinkEvery === 0;
    const shrink = shrinkNow || modifier === 'early_shrink' ? shrinkRing(this.board, alive.length) : [];
    // If the drawn shape no longer fits anywhere (every attack destroys exactly its size), the server
    // falls back to the next smaller shape — the public attack type always matches what is playable.
    const heavy = GameBalanceConfig.modes.madness.heavyStrikeTypes;
    const drawn = modifier === 'single_strike' ? 'single' : modifier === 'heavy_strike' ? heavy[this.rng(heavy.length)] : pickAttackType(this.settings.attackMode, this.suddenDeathActive, this.rng, alive.length);
    const type = placeableType(drawn, this.board) ?? 'single';
    let moveSeconds = computeMoveSeconds(ctx, speed ? 0 : this.settings.moveSeconds, speed?.roundTime);
    const mad = GameBalanceConfig.modes.madness;
    if (modifier === 'short_timer') moveSeconds = Math.max(GameBalanceConfig.roundTime.minSeconds, moveSeconds + mad.shortTimerDelta);
    if (modifier === 'long_timer') moveSeconds = Math.min(mad.longTimerMax, moveSeconds + mad.longTimerDelta);
    this.current = new RoundManager(this.round, destroyers, type, moveSeconds, starts, shrink, this.suddenDeathActive, {
      // Several destroyers share one destruction budget (no first-round wipe-outs).
      ...(destroyers.length > 1 ? { attackCap: this.sharedAttackCap(destroyers.length, type) } : {}),
      modifier,
      ...(modifierMove(modifier).staminaMax !== undefined ? { staminaMax: modifierMove(modifier).staminaMax } : {}),
    });
    this.targetLockAt = null;
    this.grantPowers(modifier);
    // Observation: everyone sees everyone's start position (and the announced shrink).
    this.setPhase('ROLE_ASSIGNMENT', this.ms('roleAssignment'));
    this.botRepairs();
  }

  /**
   * The secret destroyers of a round. Classic (and every single-destroyer round) uses exactly the original
   * weighted draw; the other policies draw one per pool, never the same player twice.
   */
  private drawDestroyers(alive: string[], modifier: ModifierId | null): string[] {
    const r = this.rules;
    const single = () => [this.roles.pickDestroyer(alive, this.round)];
    switch (r.destroyers) {
      case 'chaos': {
        const n = Math.min(chaosDestroyers(alive.length), alive.length);
        return n <= 1 ? single() : this.roles.pickMany(Array.from({ length: n }, () => alive), alive, this.round);
      }
      case 'teams': {
        const red = alive.filter((id) => this.members.get(id)?.team === 'red');
        const blue = alive.filter((id) => this.members.get(id)?.team === 'blue');
        const min = GameBalanceConfig.modes.team.perTeamDestroyersMinAlive;
        // Both teams big enough: one hidden destroyer each; otherwise one fair destroyer for everyone.
        return red.length >= min && blue.length >= min ? this.roles.pickMany([red, blue], alive, this.round) : single();
      }
      case 'infection': {
        const infected = alive.filter((id) => this.members.get(id)?.infected);
        const rested = infected.filter((id) => this.members.get(id)?.respawnedRound !== this.round);
        const pool = rested.length ? rested : infected;
        const n = Math.min(GameBalanceConfig.modes.infection.maxAttackers, pool.length);
        return this.roles.pickMany(Array.from({ length: n }, () => pool), infected, this.round);
      }
      default:
        return modifier === 'double_destroyer' ? this.roles.pickMany([alive, alive], alive, this.round) : single();
    }
  }

  /** Per-destroyer block cap when several destroyers attack in one round (central budget). */
  private sharedAttackCap(n: number, type: import('../attacks').AttackType): number {
    const budget = Math.max(n, Math.floor(walkableCells(this.board).length * GameBalanceConfig.modes.chaos.maxBlocksShare));
    return Math.max(1, Math.min(attackSize(type), Math.floor(budget / n)));
  }

  /** Infection: every infected player who fell comes back on a free standing block. False = no block left. */
  private respawnInfected(): boolean {
    const dead = [...this.members.values()].filter((m) => m.inMatch && m.infected && !m.alive).sort((a, b) => a.joinOrder - b.joinOrder);
    if (!dead.length) return true;
    const cells = walkableCells(this.board);
    if (!cells.length) return false;
    for (const m of dead) {
      const others = this.aliveIds().map((id) => this.members.get(id)!.position!).filter(Boolean);
      // Farthest free block from everyone alive (fair, and nobody lands on someone); server draw among the best.
      const score = (c: readonly [number, number]) => (others.length ? Math.min(...others.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]))) : 99);
      const best = Math.max(...cells.map(score));
      const top = cells.filter((c) => score(c) >= best - 1e-6);
      const c = top[this.rng(top.length)];
      m.alive = true;
      m.eliminatedRound = null;
      m.position = [c[0], c[1]];
      m.respawnedRound = this.round;
      const st = this.stats.get(m.id);
      if (st) st.respawns = (st.respawns ?? 0) + 1;
    }
    return true;
  }

  /** Power-Up: new powers every N rounds (same chance for everyone alive); POWER ROUND: a one-round gift. */
  private grantPowers(modifier: ModifierId | null) {
    const r = this.rules;
    const every = GameBalanceConfig.modes.powerup.grantEveryRounds;
    const regular = r.powers && this.round > 1 && (this.round - 1) % every === 0;
    if (!regular && modifier !== 'power_round') return;
    for (const id of this.aliveIds()) {
      const m = this.members.get(id)!;
      if (m.power) continue;
      if (regular) m.power = { id: POWER_IDS[this.rng(POWER_IDS.length)], temporary: false };
      else m.power = { id: MOVEMENT_POWERS[this.rng(MOVEMENT_POWERS.length)], temporary: true };
    }
  }

  /** True when the running mode's win condition is met (Classic: one or nobody left). */
  matchOver(): boolean {
    const r = this.rules;
    const alive = this.aliveIds();
    if (r.teams) {
      const teams = new Set(alive.map((id) => this.members.get(id)?.team));
      return teams.size <= 1;
    }
    if (r.destroyers === 'infection') {
      const inMatch = [...this.members.values()].filter((m) => m.inMatch);
      const survivors = inMatch.filter((m) => !m.infected);
      const infected = inMatch.filter((m) => m.infected);
      return survivors.length === 0 || infected.length === 0;
    }
    return alive.length <= 1;
  }

  private beginMovement() {
    const cur = this.current!;
    this.tickCount = 0;
    this.brains.clear();
    // Bots decide from the public state only (start positions everyone has just seen). Several destroyers
    // decide independently — no bot knows who else attacks.
    const pub = this.publicState();
    const r = this.rules;
    for (const id of this.aliveIds()) {
      if (!this.members.get(id)!.isBot) continue;
      const isDestroyer = cur.isDestroyer(id);
      const view = botViewFromPublic(pub, id, isDestroyer ? 'destroyer' : 'runner', this.observedMoves);
      if (!view) continue;
      if (isDestroyer) {
        const me = this.members.get(id)!;
        // Team / Infection bots aim at the other side (public teams), never at secret information.
        const weightOf = r.teams
          ? (o: string) => (this.members.get(o)?.team === me.team ? -0.9 : 1)
          : r.destroyers === 'infection'
            ? (o: string) => (this.members.get(o)?.infected ? 0 : 1)
            : undefined;
        const pick = this.bots.pickTarget(view, cur.attackType, this.settings.botDifficulty, { cap: cur.attackCap, weightOf });
        if (pick) cur.setTarget(id, pick.anchor, pick.rotation, this.board, cur.attackCap < attackSize(cur.attackType) ? pick.cells : undefined);
      }
      const own = cur.targets.get(id);
      const avoid = [...cur.shrink, ...(isDestroyer && own ? own.cells : [])];
      this.brains.set(id, this.bots.brain(view, avoid, cur.moveSeconds, this.profiles.get(id) ?? 'survivor', this.settings.botDifficulty));
    }
    cur.startMovement(this.scheduler.now());
    const ms = cur.moveSeconds * 1000;
    const lock = GameBalanceConfig.attacks.lockLastSeconds * 1000;
    this.targetLockAt = this.settings.targetLock && lock > 0 ? this.scheduler.now() + ms - lock : null;
    this.setPhase('MOVEMENT', ms);
    this.scheduleTick();
  }

  private scheduleTick() {
    this.tickTimer = this.scheduler.setTimeout(() => this.tick(), TICK_MS);
  }

  /** Fixed-rate simulation tick: bots move; each human receives ONLY their own snapshot. */
  private tick() {
    this.tickTimer = null;
    if (this.disposed || this.phase !== 'MOVEMENT' || !this.current) return;
    this.tickCount++;
    const cur = this.current;
    const rules = this.moveRules();
    const now = this.scheduler.now();
    for (const [id, brain] of this.brains) {
      const mover = cur.movers.get(id);
      if (!mover || mover.state.fallen) continue;
      const input = brain.next(mover.state, this.tickCount);
      this.botPower(id, mover, input.s, cur);
      cur.applyInputs(id, [input], rules, now);
    }
    cur.recordTrail(now);
    for (const [id, mover] of cur.movers) {
      if (!mover.dirty) continue;
      mover.dirty = false;
      this.sendMove(id);
    }
    this.scheduleTick();
  }

  /** Time is up: the server locks every position. Nothing is public yet (FREEZE). */
  private endMovement() {
    const cur = this.current!;
    const outcome = cur.finalize(this.board, this.rng, this.aliveIds());
    // Final Showdown check when the secret movement ends, BEFORE the pending attack (and shrink) is
    // applied: e.g. three on an isolated block and one walked off → no attack, straight to the duel.
    const fell = new Set(outcome.reveal.fellDuringMove);
    const remaining = this.aliveIds().filter((id) => !fell.has(id));
    if (this.showdownReady(remaining, outcome.finals)) {
      for (const [id, pos] of Object.entries(outcome.finals)) {
        const m = this.members.get(id);
        if (m) m.position = pos;
      }
      for (const id of fell) {
        const m = this.members.get(id);
        if (m) {
          m.alive = false;
          m.eliminatedRound = this.round;
        }
        const st = this.stats.get(id);
        if (st) st.fellOffEdge++;
      }
      this.history.push({
        round: this.round,
        attackType: cur.attackType,
        effect: null,
        moments: [],
        suddenDeath: cur.suddenDeath,
        eliminated: [],
        fellDuringMove: [...fell].sort(),
        blocksDestroyed: 0,
      });
      this.brains.clear();
      this.targetLockAt = null;
      return this.beginBrawls([this.finalGroup()!], true);
    }
    if (outcome.attacks.length > 1) {
      outcome.destruction.kills = this.multiAttackKills(outcome.destruction, outcome.finals, outcome.attacks, cur.round);
      // The separate target areas (for the reveal), in a random order: never whose attack it is.
      const groups = outcome.attacks.map((a) => a.cells.map((c) => [c[0], c[1]] as const)).filter((g) => g.length);
      for (let i = groups.length - 1; i > 0; i--) {
        const j = this.fxRng(i + 1);
        [groups[i], groups[j]] = [groups[j], groups[i]];
      }
      outcome.destruction.groups = groups;
      for (const a of outcome.attacks)
        this.destroyerHistory.push({ round: cur.round, playerId: a.by, name: this.members.get(a.by)?.name ?? '—', attackType: cur.attackType, targets: a.cells, autoTarget: a.auto, destroyers: outcome.attacks.length });
    } else {
      const destroyer = this.members.get(cur.destroyerId);
      outcome.destruction.kills = this.attackKills(outcome.destruction, outcome.finals, cur.destroyerId, cur.round);
      this.destroyerHistory.push({
        round: cur.round,
        playerId: cur.destroyerId,
        name: destroyer?.name ?? '—',
        attackType: cur.attackType,
        targets: outcome.destruction.targets,
        autoTarget: outcome.autoTarget,
      });
    }
    this.brains.clear();
    this.targetLockAt = null;
    // Presentation: every client renders the same effect (published from REVEAL).
    cur.effect = pickEffect(this.effectHistory, this.fxRng);
    this.effectHistory.push(cur.effect.id);
    cur.movementEndedAt = this.scheduler.now();
    this.setPhase('FREEZE', this.ms('freeze'));
  }

  /**
   * Kill attribution of a round's collapse. A victim is the destroyer's kill only if the ATTACK took their
   * support (they would still stand with just the announced shrink); shrink victims fall normally. If the
   * destroyer is caught by their own attack, every victim of that attack gets the standard fall — otherwise
   * the one victim with a different animation would expose the destroyer. The public events never name the
   * destroyer (that stays in `killLog`, public at GAME_OVER).
   */
  private attackKills(d: DestructionData, finals: Record<string, Vec2>, destroyerId: string, round: number): KillEvent[] {
    const shrinkOnly = { size: this.board.size, holes: new Set([...this.board.holes, ...d.shrink.map(cellKey)]) };
    const byAttack = d.eliminated.filter((id) => finals[id] && isSupported(finals[id][0], finals[id][1], shrinkOnly));
    const selfHit = byAttack.includes(destroyerId);
    const fx = selfHit ? DEFAULT_KILL_FX : killFxOfLook(this.members.get(destroyerId)?.look);
    return d.eliminated.map((id) => ({
      victimId: id,
      reason: byAttack.includes(id) ? 'attack' : 'shrink',
      fx: byAttack.includes(id) ? fx : DEFAULT_KILL_FX,
      seed: fxSeed(`${this.matchId}:${round}:${id}:${this.fxRng(1e9)}`),
    }));
  }

  /**
   * P15 attribution with several attacks in one round (Chaos, Team Betrayal, Infection, Double Destroyer). A victim
   * of the attacks (would still stand with only the announced shrink) belongs to the ONE destroyer whose attack was
   * necessary: without that attack — every other attack still landing — they would still stand. If no single
   * attack was necessary (overlapping attacks, either alone would have done it) or several were (standing between
   * two attacks), nobody can be credited fairly: standard fall, no killer, no reward. A destroyer caught by their own
   * attack turns all of that attack's victims into the standard fall (as in Classic), so nobody is exposed.
   */
  private multiAttackKills(d: DestructionData, finals: Record<string, Vec2>, attacks: { by: string; cells: Cell[] }[], round: number): KillEvent[] {
    const base = [...this.board.holes, ...d.shrink.map(cellKey)];
    const shrinkOnly = { size: this.board.size, holes: new Set(base) };
    const byAttack = new Set(d.eliminated.filter((id) => finals[id] && isSupported(finals[id][0], finals[id][1], shrinkOnly)));
    const killerOf = (id: string): string | null => {
      if (!byAttack.has(id)) return null;
      const p = finals[id];
      const necessary = attacks.filter((a) => {
        const without = new Set(base);
        for (const o of attacks) if (o !== a) for (const c of o.cells) without.add(cellKey(c));
        return isSupported(p[0], p[1], { size: this.board.size, holes: without });
      });
      return necessary.length === 1 ? necessary[0].by : null;
    };
    this.roundKillers.clear();
    for (const id of d.eliminated) this.roundKillers.set(id, killerOf(id));
    const selfHit = new Set(attacks.map((a) => a.by).filter((by) => this.roundKillers.get(by) === by));
    return d.eliminated.map((id) => {
      const k = this.roundKillers.get(id) ?? null;
      const fx = byAttack.has(id) && k && !selfHit.has(k) ? killFxOfLook(this.members.get(k)?.look) : DEFAULT_KILL_FX;
      return { victimId: id, reason: byAttack.has(id) ? ('attack' as const) : ('shrink' as const), fx, seed: fxSeed(`${this.matchId}:${round}:${id}:${this.fxRng(1e9)}`) };
    });
  }

  /** Everyone becomes visible at their true final position. */
  private beginReveal() {
    const cur = this.current!;
    for (const [id, pos] of Object.entries(cur.outcome!.finals)) {
      const m = this.members.get(id);
      if (!m) continue;
      const start = cur.movers.has(id) ? m.position : null;
      if (start) {
        const list = this.observedMoves.get(id) ?? [];
        list.push(Math.hypot(pos[0] - start[0], pos[1] - start[1]));
        this.observedMoves.set(id, list.slice(-5));
      }
      m.position = pos;
    }
    this.setPhase('REVEAL', this.ms('reveal'));
  }

  private beginCollapse() {
    const d = this.current!.outcome!.destruction;
    for (const t of [...d.targets, ...d.shrink]) this.board.holes.add(`${t[0]},${t[1]}`);
    if (this.rules.powers) for (const t of d.targets) this.attackHoles.add(`${t[0]},${t[1]}`);
    for (const t of d.shrink) this.attackHoles.delete(`${t[0]},${t[1]}`);
    const breakAt = this.scheduler.now() + COLLAPSE_BREAK_MS;
    for (const k of d.kills ?? []) k.at = breakAt;
    this.setPhase('COLLAPSE', this.ms('collapse'));
  }

  /** Apply eliminations, stats and history, then show the round result. */
  private endRound() {
    const cur = this.current!;
    const { reveal, destruction } = cur.outcome!;
    const fallen = [...new Set([...reveal.fellDuringMove, ...destruction.eliminated])];
    for (const id of fallen) {
      const m = this.members.get(id);
      if (!m) continue;
      m.alive = false;
      m.eliminatedRound = this.round;
    }
    for (const id of reveal.fellDuringMove) {
      const st = this.stats.get(id);
      if (st) st.fellOffEdge++;
      this.killLog.push({ round: cur.round, victimId: id, killerId: null, reason: 'edge', fx: DEFAULT_KILL_FX });
    }
    const r = this.rules;
    const multi = (cur.outcome!.attacks?.length ?? 1) > 1;
    const plain = !multi && !r.teams && r.destroyers !== 'infection';
    const credited = new Map<string, string[]>();
    for (const k of destruction.kills ?? []) {
      // The destroyer is the killer of every attack victim except themselves (even when a self-hit turned the effect into the standard fall).
      let killer = k.reason === 'attack' && k.victimId !== cur.destroyerId ? cur.destroyerId : null;
      if (multi) {
        const by = this.roundKillers.get(k.victimId) ?? null;
        killer = k.reason === 'attack' && by && by !== k.victimId ? by : null;
      }
      const friendly = !!killer && r.teams && this.members.get(killer)?.team === this.members.get(k.victimId)?.team;
      this.killLog.push({ round: cur.round, victimId: k.victimId, killerId: killer, reason: k.reason, fx: k.fx, ...(friendly ? { friendly: true as const } : {}) });
      if (killer && !friendly) credited.set(killer, [...(credited.get(killer) ?? []), k.victimId]);
      if (killer && friendly) {
        const st = this.stats.get(killer);
        if (st) st.teamKills = (st.teamKills ?? 0) + 1;
      }
    }
    if (plain) {
      const ds = this.stats.get(cur.destroyerId);
      if (ds) {
        ds.blocksDestroyed += destruction.targets.length;
        const victims = destruction.eliminated.filter((id) => id !== cur.destroyerId);
        ds.eliminationsCaused += victims.length;
        // Public only at GAME_OVER (with the rest of the destroyer history): who this attack eliminated.
        const h = this.destroyerHistory.find((x) => x.round === cur.round && x.playerId === cur.destroyerId);
        if (h) h.eliminated = victims;
        if (destruction.eliminated.includes(cur.destroyerId)) ds.selfHits++;
      }
    } else {
      // Several attacks / teams / infection: only fairly attributed, non-friendly eliminations count.
      for (const a of cur.outcome!.attacks) {
        const ds = this.stats.get(a.by);
        if (!ds) continue;
        ds.blocksDestroyed += a.cells.length;
        const victims = credited.get(a.by) ?? [];
        ds.eliminationsCaused += victims.length;
        const h = this.destroyerHistory.find((x) => x.round === cur.round && x.playerId === a.by);
        if (h) h.eliminated = victims;
        const self = multi ? this.roundKillers.get(a.by) === a.by : destruction.eliminated.includes(a.by);
        if (self) ds.selfHits++;
        if (r.destroyers === 'infection') ds.infections = (ds.infections ?? 0) + victims.filter((v) => !this.members.get(v)?.infected).length;
      }
    }
    // Infection: every survivor who fell joins the infected (attack = turned, edge = fell themselves).
    if (r.destroyers === 'infection') {
      const kills = new Map((destruction.kills ?? []).map((k) => [k.victimId, k]));
      for (const id of fallen) {
        const m = this.members.get(id);
        if (!m || m.infected) continue;
        const k = kills.get(id);
        const how = k?.reason === 'attack' ? 'attack' : k?.reason === 'shrink' ? 'environment' : 'self';
        m.infected = true;
        m.infectedHow = how;
        this.converts.push({ id, round: cur.round, how });
      }
    }
    // POWER ROUND gifts last one round only.
    for (const m of this.members.values()) if (m.power?.temporary) m.power = null;
    for (const id of this.aliveIds()) {
      const st = this.stats.get(id);
      if (st) st.roundsSurvived++;
    }
    this.stallRounds = fallen.length ? 0 : this.stallRounds + 1;
    // Presentation: server-verified highlight moments (announced at ROUND_RESULT).
    const aliveAfter = this.aliveIds();
    const survivors: Record<string, Vec2> = {};
    for (const id of aliveAfter) if (reveal.finals[id]) survivors[id] = reveal.finals[id];
    const moments = computeMoments({
      survivors,
      destroyed: [...destruction.targets, ...destruction.shrink],
      eliminatedCount: fallen.length,
      aliveAfter: aliveAfter.length,
      aliveBefore: aliveAfter.length + fallen.length,
      trails: cur.trails,
      movementEndedAt: cur.movementEndedAt,
    });
    for (const mo of moments.all)
      if (mo.kind === 'closeCall' || mo.kind === 'lastSecond')
        for (const id of mo.playerIds) {
          const st = this.stats.get(id);
          if (st) st.closeCalls++;
        }
    cur.moments = moments.announced;
    this.history.push({
      round: this.round,
      attackType: cur.attackType,
      effect: cur.effect?.id ?? null,
      moments: moments.announced,
      suddenDeath: cur.suddenDeath,
      eliminated: destruction.eliminated,
      fellDuringMove: reveal.fellDuringMove,
      blocksDestroyed: destruction.targets.length + destruction.shrink.length,
    });
    this.setPhase('ROUND_RESULT', this.ms('roundResult'));
  }

  private nextRoundOrEnd() {
    if (this.matchOver()) return this.endMatch();
    // Everyone alive stranded on one block → the FINAL brawl (it replaces the hard-limit draw too).
    const fin = this.finalGroup();
    if (fin) return this.beginBrawls([fin], true);
    if (isMatchOverByLimit(this.round, this.matchSeconds(), this.matchMode === 'speed' ? GameBalanceConfig.modes.speed.match : undefined)) return this.endMatch();
    if (this.rules.destroyers === 'infection' && this.round >= this.settings.infectionRounds) return this.endMatch();
    // Local brawls: evaluated only here — after the round's result is final and before a new destroyer
    // is drawn — so gathering on one block can never cancel an attack or buy immunity.
    const locals = this.strandedGroups();
    if (locals.length) return this.beginBrawls(locals, false);
    this.beginRound();
  }

  // ───────────────────────────── Block Brawl / Final Showdown ─────────────────────────────

  /**
   * Groups of 2+ alive players who stand on the SAME block (`supportingCell`) from which no other standing
   * block is reachable on foot (8-neighbour `reachableArea`; corners are walkable). Unreachable blocks
   * elsewhere on the map don't matter. Sorted for determinism.
   */
  strandedGroups(ids: readonly string[] = this.aliveIds(), positions?: Readonly<Record<string, Vec2>>): { cell: Cell; ids: string[] }[] {
    const by = new Map<string, { cell: Cell; ids: string[] }>();
    for (const id of ids) {
      const p = positions?.[id] ?? this.members.get(id)?.position;
      const c = p ? supportingCell(p[0], p[1], this.board) : null;
      if (!c) continue;
      const k = `${c[0]},${c[1]}`;
      if (!by.has(k)) by.set(k, { cell: c, ids: [] });
      by.get(k)!.ids.push(id);
    }
    const policy = this.rules.brawls;
    if (policy === 'off') return [];
    return [...by.values()]
      .filter((g) => g.ids.length >= 2 && reachableArea(this.board, g.cell).length === 1)
      // Team brawl: only when opponents are stranded together (teammates never have to fight each other).
      .filter((g) => policy !== 'team' || new Set(g.ids.map((id) => this.members.get(id)?.team)).size > 1)
      .sort((a, b) => a.cell[1] - b.cell[1] || a.cell[0] - b.cell[0]);
  }

  /** The FINAL brawl group: every alive player (2–10) stranded on one block; at most once per match. */
  finalGroup(ids: readonly string[] = this.aliveIds(), positions?: Readonly<Record<string, Vec2>>): { cell: Cell; ids: string[] } | null {
    if (this.showdownDone || ids.length < 2 || this.rules.brawls === 'off' || this.rules.brawls === 'only') return null;
    const groups = this.strandedGroups(ids, positions);
    return groups.length === 1 && groups[0].ids.length === ids.length ? groups[0] : null;
  }

  /** Final brawl / Final Showdown condition (kept for callers and tests). */
  showdownReady(ids: readonly string[] = this.aliveIds(), positions?: Readonly<Record<string, Vec2>>): boolean {
    return this.finalGroup(ids, positions) !== null;
  }

  private beginBrawls(groups: { cell: Cell; ids: string[] }[], final: boolean) {
    if (final) this.showdownDone = true;
    this.round++; // a brawl counts as its own round (ranking: its losers place above earlier eliminations)
    this.current = null; // no destroyer, no targeting, no attack, no round timer
    this.targetLockAt = null;
    this.botSeq.clear();
    this.brawls = groups.map((g) => {
      // Keep players roughly where they stand: order by direction around the block centre.
      const ids = [...g.ids].sort((u, v) => {
        const pu = this.members.get(u)!.position!;
        const pv = this.members.get(v)!.position!;
        if (g.ids.length === 2) return pu[0] - pv[0] || (u < v ? -1 : 1);
        const au = Math.atan2(pu[1] - g.cell[1], pu[0] - g.cell[0]);
        const av = Math.atan2(pv[1] - g.cell[1], pv[0] - g.cell[0]);
        return au - av || (u < v ? -1 : 1);
      });
      const durationMs = this.brawlMs(final, ids.length);
      const teamOf = this.rules.brawls === 'team' ? (id: string) => this.members.get(id)?.team : undefined;
      return new Brawl(`${this.matchId}-${++this.brawlSeq}`, g.cell, ids, { final, rng: this.rng, durationMs, teamOf, decisive: this.matchMode === 'brawl_royale' });
    });
    this.botRates.clear();
    if (this.matchMode !== 'classic') {
      const base = SHOWDOWN.botRate[this.settings.botDifficulty] ?? SHOWDOWN.botRate.normal;
      for (const b of this.brawls)
        for (const f of b.fighters) if (this.members.get(f.id)?.isBot) this.botRates.set(f.id, Math.min(SHOWDOWN.maxPressRate, base * (0.75 + this.rng(51) / 100)));
    }
    this.placeBrawlers();
    this.setPhase('FINAL_COUNTDOWN', this.brawlIntroMs(final));
  }

  /** Brawl clock for the running mode (Classic: the original values). */
  private brawlMs(final: boolean, n: number): number | undefined {
    const m = this.matchMode;
    if (m === 'brawl_royale') return Math.min(this.timings.finalDuel, this.settings.boutSeconds * 1000);
    if (m === 'speed') {
      const sp = GameBalanceConfig.modes.speed.brawl;
      return final ? Math.min(this.timings.finalDuel, sp.duelMs) : Math.min(this.timings.localBrawl ?? Infinity, sp.localMaxMs, sp.localBaseMs + Math.max(0, n - 2) * sp.localPerPlayerMs);
    }
    if (!final && this.lastModifier === 'brawl_round') return Math.round((this.timings.localBrawl ?? brawlDurationMs(n, false)) * GameBalanceConfig.modes.madness.brawlRoundMul);
    return final ? this.timings.finalDuel : this.timings.localBrawl;
  }

  private brawlIntroMs(final: boolean): number {
    const m = this.matchMode;
    if (m === 'brawl_royale') return Math.min(this.timings.finalCountdown, GameBalanceConfig.modes.brawlRoyale.introMs);
    if (m === 'speed') return final ? Math.min(this.timings.finalCountdown, GameBalanceConfig.modes.speed.brawl.introMs) : GameBalanceConfig.modes.speed.brawl.localIntroMs;
    return final ? this.timings.finalCountdown : SHOWDOWN.localIntroMs;
  }

  private brawlResultMs(final: boolean): number {
    const m = this.matchMode;
    if (m === 'brawl_royale') return Math.min(this.timings.finalResult, GameBalanceConfig.modes.brawlRoyale.resultMs);
    if (m === 'speed') return final ? Math.min(this.timings.finalResult, GameBalanceConfig.modes.speed.brawl.resultMs) : GameBalanceConfig.modes.speed.brawl.localResultMs;
    return final ? this.timings.finalResult : SHOWDOWN.localResultMs;
  }

  private placeBrawlers() {
    for (const b of this.brawls)
      for (const [id, pos] of b.positions()) {
        const m = this.members.get(id);
        if (m) m.position = pos;
      }
  }

  private startBrawls() {
    const now = this.scheduler.now();
    for (const b of this.brawls) {
      b.start(now);
      b.tick(now); // a brawl whose fighters left during the intro resolves at once
    }
    if (this.brawls.every((b) => b.result)) return this.finishBrawls();
    // The phase timer is only a safety net; every brawl ends on its own clock (+ tie-break + grace).
    const longest = Math.max(...this.brawls.map((b) => b.durationMs));
    this.setPhase('FINAL_DUEL', longest + 2 * SHOWDOWN.tiebreakMs + SHOWDOWN.lateGraceMs + 500);
    this.scheduleDuelWindow();
  }

  private scheduleDuelWindow() {
    const now = this.scheduler.now();
    const start = this.brawls[0].startedAt!;
    const next = start + (Math.floor((now - start) / SHOWDOWN.windowMs) + 1) * SHOWDOWN.windowMs;
    this.duelTimer = this.scheduler.setTimeout(() => this.duelWindow(), Math.max(1, next - now));
  }

  /** Window boundary: bots press, closed windows are committed, eliminations applied, finished brawls end. */
  private duelWindow() {
    this.duelTimer = null;
    if (this.disposed || this.phase !== 'FINAL_DUEL') return;
    const now = this.scheduler.now();
    let changed = false;
    for (const b of this.brawls) {
      if (b.result) continue;
      this.botPresses(b, now);
      const before = b.rev;
      for (const e of b.tick(now)) this.brawlOut(e.id);
      if (b.rev !== before) changed = true;
    }
    if (this.brawls.every((b) => b.result)) return this.finishBrawls();
    if (changed) {
      this.placeBrawlers();
      this.broadcast();
    }
    this.scheduleDuelWindow();
  }

  private brawlOut(id: string) {
    const m = this.members.get(id);
    if (!m || !m.alive) return;
    m.alive = false;
    m.eliminatedRound = this.round;
    m.elimOrder = ++this.elimCounter;
    const st = this.stats.get(id);
    if (st) st.fellOffEdge++;
  }

  private botPresses(b: Brawl, now: number) {
    for (const f of b.active()) {
      const m = this.members.get(f.id);
      if (!m?.isBot) continue;
      const rate = this.botRates.get(f.id) ?? SHOWDOWN.botRate[this.settings.botDifficulty] ?? SHOWDOWN.botRate.normal;
      const expected = (rate * SHOWDOWN.windowMs) / 1000;
      const n = Math.floor(expected) + (this.rng(1000) < (expected % 1) * 1000 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const seq = (this.botSeq.get(f.id) ?? 0) + 1;
        this.botSeq.set(f.id, seq);
        b.press(f.id, seq, now);
      }
    }
  }

  /** All brawls decided (or, as a safety net, the phase timer ran out). */
  private finishBrawls(safety = false) {
    if (this.duelTimer) this.scheduler.clearTimeout(this.duelTimer);
    this.duelTimer = null;
    const now = this.scheduler.now();
    for (const b of this.brawls) {
      if (safety && !b.result) b.forceEnd(now);
      for (const e of b.eliminations) {
        this.brawlOut(e.id);
        this.killLog.push({ round: this.round, victimId: e.id, killerId: e.by ?? null, reason: 'brawl', fx: e.by ? killFxOfLook(this.members.get(e.by)?.look) : DEFAULT_KILL_FX });
      }
      const w = b.result?.winnerId ? this.stats.get(b.result.winnerId) : null;
      if (w) w.roundsSurvived++;
      this.brawlLog.push({
        id: b.id,
        final: b.final,
        cell: [b.cell[0], b.cell[1]],
        fighters: b.fighters.map((f) => f.id),
        winnerId: b.result?.winnerId ?? null,
        reason: b.result?.reason ?? 'draw',
        eliminated: b.eliminations.map((e) => ({ id: e.id, reason: e.reason })),
      });
    }
    this.placeBrawlers();
    this.setPhase('FINAL_RESULT', this.brawlResultMs(this.brawls.some((b) => b.final)));
  }

  private afterBrawls() {
    const final = this.brawls.some((b) => b.final);
    if (this.series) {
      // Brawl Royale: score the bout, then the next bout or the end of the series.
      const sr = this.series;
      const b = this.brawls[0];
      const w = b?.result?.winnerId ?? null;
      sr.bouts.push({ winnerId: w, reason: b?.result?.reason ?? 'draw' });
      if (w) sr.wins.set(w, (sr.wins.get(w) ?? 0) + 1);
      const best = Math.max(0, ...sr.wins.values());
      if (best >= sr.needed || sr.bout >= sr.of || [...this.members.values()].filter((m) => m.inMatch).length < 2) return this.endMatch();
      this.brawls = [];
      return this.nextBout();
    }
    if (final || this.matchOver()) return this.endMatch();
    this.brawls = [];
    this.beginRound(); // the match goes on with the remaining players (beginRound re-checks the final)
  }

  private endMatch() {
    const participants = [...this.members.values()].filter((m) => m.inMatch);
    const alive = participants.filter((m) => m.alive);
    const r = this.rules;
    const side = this.winningSide(participants);
    let winner = alive.length === 1 ? alive[0] : null;
    if (side) winner = side.mvp ? this.members.get(side.mvp) ?? null : null;
    if (this.series) {
      const best = Math.max(0, ...this.series.wins.values());
      const leaders = [...this.series.wins.entries()].filter(([, w]) => w === best && best > 0).map(([id]) => id);
      winner = leaders.length === 1 ? this.members.get(leaders[0]) ?? null : null;
    }
    // Later elimination = better place; inside a brawl the elimination order decides, players knocked
    // out together in a normal round share a place. (Team / Infection: the winning side shares 1st place;
    // Brawl Royale: bouts won first.)
    const keyOf = (m: Member) =>
      side && side.winners.length
        ? side.winners.includes(m.id)
          ? 1e13
          : 1e12
        : this.series
          ? (this.series.wins.get(m.id) ?? 0) * 1e13 + (m.alive ? 1e12 : (m.eliminatedRound ?? 0) * 1e6 + (m.elimOrder ?? 0))
          : m.alive
            ? 1e12
            : (m.eliminatedRound ?? 0) * 1e6 + (m.elimOrder ?? 0);
    const sorted = [...participants].sort((a, b) => keyOf(b) - keyOf(a) || a.joinOrder - b.joinOrder);
    const rankings: RankingEntry[] = [];
    let place = 0;
    let lastKey: number | null = null;
    sorted.forEach((m, i) => {
      const key = keyOf(m);
      if (key !== lastKey) place = i + 1;
      lastKey = key;
      const stats = this.stats.get(m.id) ?? emptyStats();
      rankings.push({
        playerId: m.id,
        name: m.name,
        color: m.color,
        isBot: m.isBot,
        place,
        roundsSurvived: stats.roundsSurvived,
        eliminatedRound: m.eliminatedRound,
        stats: { ...stats },
      });
    });
    // Team: a draw only when both teams went out together; Infection always has a winning side.
    const draw = side ? (side.team ? !side.team.winner : false) : !winner;
    this.gameOver = {
      // Unique per finished match (rewards are processed once per key — never twice for the same match).
      matchKey: `${this.code}-${this.matchId}-${this.matchStartedAt ?? 0}-${this.fxRng(1e9).toString(36)}`,
      winnerId: winner?.id ?? null,
      draw,
      rounds: this.round,
      durationMs: Math.round(this.matchSeconds() * 1000),
      rankings,
      destroyerHistory: this.destroyerHistory.map((h) => ({ ...h, name: this.members.get(h.playerId)?.name ?? h.name })),
      kills: this.killLog.map((k) => ({ ...k })),
      ...(winner ? { ceremony: { victory: victoryOf(winner.look), ms: ceremonyMs(victoryOf(winner.look)) } } : {}),
      ...this.finalSummary(),
      ...(this.brawlLog.length ? { brawls: this.brawlLog.map((b) => ({ ...b })) } : {}),
    };
    const go = this.gameOver;
    if (this.matchMode !== 'classic' || this.settings.mode === 'tournament') go.mode = this.matchMode;
    // Team / Infection: everyone on the stage who won (survivors first, the MVP always), each with their own victory.
    if (side && side.cast.length) {
      const cast = side.cast.slice(0, 5).map((id, slot) => ({ id, victory: victoryOf(this.members.get(id)?.look), slot }));
      go.ceremony = { victory: cast[0].victory, ms: Math.max(...cast.map((c) => ceremonyMs(c.victory))), cast, kind: 'team' };
    }
    if (side?.team) go.teams = side.team;
    if (side?.infection) go.infection = side.infection;
    if (this.series) go.series = { needed: this.series.needed, of: this.series.of, bouts: this.series.bouts.map((b) => ({ ...b })), wins: Object.fromEntries(this.series.wins) };
    if (this.tour) this.scoreTournament(go, rankings);
    this.current = null;
    this.targetLockAt = null;
    this.ceremonyUntil = this.scheduler.now() + (this.gameOver.ceremony?.ms ?? 0);
    // Tournament: the next match starts by itself after the results (the host may start it earlier).
    if (this.tour && !this.tour.done) {
      this.tour.nextAt = this.ceremonyUntil + GameBalanceConfig.modes.tournament.nextMatchMs;
      this.setPhase('GAME_OVER', this.tour.nextAt - this.scheduler.now());
      return;
    }
    this.setPhase('GAME_OVER', this.timings.gameOverAutoLobby);
  }

  /**
   * Team / Infection result: which side won, who shares 1st place, who is on the ceremony stage, and the
   * public summary. null for individual modes.
   */
  private winningSide(participants: Member[]): {
    winners: string[];
    cast: string[];
    mvp: string | null;
    team?: NonNullable<GameOverData['teams']>;
    infection?: NonNullable<GameOverData['infection']>;
  } | null {
    const r = this.rules;
    const statsOf = (id: string) => this.stats.get(id) ?? emptyStats();
    const byMvp = (ids: string[]) =>
      [...ids].sort((a, b) => statsOf(b).eliminationsCaused - statsOf(a).eliminationsCaused || statsOf(b).roundsSurvived - statsOf(a).roundsSurvived || (this.members.get(a)?.joinOrder ?? 0) - (this.members.get(b)?.joinOrder ?? 0));
    if (r.teams) {
      const members: Record<TeamId, string[]> = { red: [], blue: [] };
      for (const m of participants) if (m.team) members[m.team].push(m.id);
      const aliveOf = (t: TeamId) => members[t].filter((id) => this.members.get(id)?.alive);
      const ra = aliveOf('red').length;
      const ba = aliveOf('blue').length;
      const winnerTeam: TeamId | null = ra > 0 && ba === 0 ? 'red' : ba > 0 && ra === 0 ? 'blue' : null;
      const stat = (t: TeamId) => ({
        eliminations: members[t].reduce((a, id) => a + statsOf(id).eliminationsCaused, 0),
        teamKills: members[t].reduce((a, id) => a + (statsOf(id).teamKills ?? 0), 0),
        survivors: aliveOf(t).length,
      });
      const winners = winnerTeam ? members[winnerTeam] : [];
      const mvp = winnerTeam ? byMvp(winners)[0] ?? null : null;
      const cast = winnerTeam ? [...new Set([...(mvp ? [mvp] : []), ...byMvp(aliveOf(winnerTeam))])] : [];
      return { winners, cast, mvp, team: { winner: winnerTeam, mvp, members, stats: { red: stat('red'), blue: stat('blue') } } };
    }
    if (r.destroyers === 'infection') {
      const survivors = participants.filter((m) => !m.infected).map((m) => m.id);
      const infected = participants.filter((m) => m.infected).map((m) => m.id);
      const survivorsWin = survivors.length > 0;
      // Infected win: patient zero and everyone turned by an attack share it; those who fell on their own did not earn it.
      const winners = survivorsWin ? survivors : infected.filter((id) => this.members.get(id)?.infectedHow !== 'self');
      const byInf = (ids: string[]) => [...ids].sort((a, b) => (statsOf(b).infections ?? 0) - (statsOf(a).infections ?? 0) || (this.members.get(a)?.joinOrder ?? 0) - (this.members.get(b)?.joinOrder ?? 0));
      const mvp = (survivorsWin ? byMvp(survivors) : byInf(winners))[0] ?? null;
      const cast = survivorsWin ? byMvp(survivors) : byInf(winners.filter((id) => this.members.get(id)?.alive));
      return {
        winners,
        cast: mvp && !cast.includes(mvp) ? [mvp, ...cast] : cast,
        mvp,
        infection: { winner: survivorsWin ? 'survivors' : 'infected', survivors, infected, converts: this.converts.map((c) => ({ ...c })) as NonNullable<GameOverData['infection']>['converts'] },
      };
    }
    return null;
  }

  /** Tournament: points for this match, standings, and (last match) the podium ceremony. */
  private scoreTournament(go: GameOverData, rankings: RankingEntry[]) {
    const t = this.tour!;
    const places = rankings.filter((r) => t.roster.includes(r.playerId)).map((r) => ({ playerId: r.playerId, place: r.place }));
    const before = new Map([...t.scores].map(([id, s]) => [id, s.points]));
    addMatch(t.scores, places);
    t.done = t.index + 1 >= t.schedule.length;
    const standings = rankStandings(t.scores.values());
    go.tournament = {
      index: t.index,
      total: t.schedule.length,
      final: t.done,
      standings,
      key: t.key,
      points: Object.fromEntries([...t.scores].map(([id, s]) => [id, Math.round((s.points - (before.get(id) ?? 0)) * 100) / 100])),
    };
    if (t.done) {
      // Championship podium: the top three (shared ranks keep their order), each with their own victory.
      const podium = standings.filter((s) => this.members.has(s.playerId)).slice(0, 3);
      if (podium.length) {
        const cast = podium.map((s, slot) => ({ id: s.playerId, victory: victoryOf(this.members.get(s.playerId)?.look), slot }));
        go.ceremony = { victory: cast[0].victory, ms: Math.max(...cast.map((c) => ceremonyMs(c.victory))), cast, kind: 'podium' };
      }
    }
  }

  /** Public state of a brawl + its kill events (the duel winner is public anyway, so it may be named). */
  publicBrawl(b: Brawl): BrawlState {
    return {
      ...b.state(),
      kills: b.eliminations.map((e) => ({
        victimId: e.id,
        reason: 'brawl' as const,
        fx: e.by ? killFxOfLook(this.members.get(e.by)?.look) : DEFAULT_KILL_FX,
        seed: fxSeed(`${this.matchId}:${b.id}:${e.id}`),
        at: e.at,
        ...(e.by ? { killerId: e.by } : {}),
      })),
    };
  }

  private finalSummary(): Pick<GameOverData, 'final'> {
    const b = this.brawls.find((x) => x.final && x.result);
    if (!b) return {};
    return { final: { winnerId: b.result!.winnerId, reason: b.result!.reason, presses: Object.fromEntries(b.fighters.map((f) => [f.id, b.total(f.id)])) } };
  }

  private resetToLobby() {
    this.current = null;
    this.brawls = [];
    this.gameOver = null;
    this.series = null;
    this.tour = null;
    this.round = 0;
    this.history = [];
    this.suddenDeathActive = false;
    this.matchStartedAt = null;
    for (const m of this.members.values()) {
      m.inMatch = false;
      m.alive = false;
      m.position = null;
      m.eliminatedRound = null;
      m.lobbyReady = m.isBot;
      delete m.infected;
      delete m.infectedHow;
      m.power = null;
    }
    if (modeOf(this.settings.mode).teams) this.assignTeams(false);
    this.matchMode = this.settings.mode === 'tournament' ? 'classic' : this.settings.mode;
    this.board = this.previewBoard();
    this.setPhase('LOBBY', null);
  }

  private maybeAutoStart() {
    if (this.phase !== 'LOBBY') return;
    const all = [...this.members.values()];
    const humans = all.filter((m) => !m.isBot);
    if (all.length >= MIN_PLAYERS && humans.length > 0 && humans.every((m) => m.lobbyReady && m.connected)) {
      this.startMatch(null);
    }
  }

  private previewBoard(): Board {
    const mapId: MapId = this.settings.map === 'random' ? this.board?.mapId ?? 'grass' : this.settings.map;
    const size = this.maps.resolveSize(this.settings.gridSize, Math.max(MIN_PLAYERS, this.members.size));
    return this.maps.createBoard(mapId, size);
  }

  private pickNewHost(): string | null {
    const humans = [...this.members.values()].filter((m) => !m.isBot).sort((a, b) => a.joinOrder - b.joinOrder);
    return (humans.find((m) => m.connected) ?? humans[0])?.id ?? null;
  }

  private freeColor(): string {
    const used = new Set([...this.members.values()].map((m) => m.color));
    return PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[this.joinCounter % PLAYER_COLORS.length];
  }

  private uniqueName(name: string): string {
    const names = new Set([...this.members.values()].map((m) => m.name.toLowerCase()));
    if (!names.has(name.toLowerCase())) return name;
    for (let i = 2; i < 99; i++) {
      const candidate = `${name.slice(0, 13)} ${i}`;
      if (!names.has(candidate.toLowerCase())) return candidate;
    }
    return name;
  }

  isRoundPhase() {
    return ROUND_PHASES.includes(this.phase);
  }

  broadcast() {
    if (this.disposed) return;
    this.output.toAll(this.publicState());
  }

  private sendMove(id: string) {
    const m = this.members.get(id);
    const snap = this.moveSnapshot(id);
    if (!m || m.isBot || !snap || this.disposed) return;
    this.output.toPlayerMove(id, snap);
  }

  sendPrivate(id: string) {
    const m = this.members.get(id);
    if (!m || m.isBot || this.disposed) return;
    this.output.toPlayer(id, this.privateState(id));
  }

  private sendPrivateAll() {
    for (const id of this.members.keys()) this.sendPrivate(id);
  }
}

/** The victory animation of a look (catalog id; default 'victory.cheer'). */
function victoryOf(look: readonly string[] | null | undefined): string {
  return look?.find((x) => x.startsWith('victory.')) ?? 'victory.cheer';
}
