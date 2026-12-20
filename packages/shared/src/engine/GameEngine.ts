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
import { Brawl, SHOWDOWN } from '../showdown';
import { reachableArea, supportingCell } from '../movement';
import { exteriorCells } from '../movement';
import { computeMoments, pickEffect, type DestructionEffectId } from '../presentation';
import { StateSerializer } from './StateSerializer';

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
};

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
  /** The FINAL brawl (everyone alive stranded together) can start at most once per match. */
  private showdownDone = false;

  /** Effects used this match (rotation). Presentation only. */
  effectHistory: DestructionEffectId[] = [];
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
    this.settings = { ...DEFAULT_SETTINGS, ...opts.settings };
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
    if (['COUNTDOWN', 'ROLE_ASSIGNMENT', 'MOVEMENT'].includes(this.phase) && this.aliveIds().length <= 1) {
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
    if (next.maxPlayers < this.members.size) next.maxPlayers = Math.max(this.members.size, MIN_PLAYERS);
    this.settings = next;
    this.board = this.previewBoard();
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
    const participants = [...this.members.values()];
    if (participants.length < MIN_PLAYERS) return 'NOT_ENOUGH_PLAYERS';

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
    this.matchStartedAt = this.scheduler.now() + this.timings.countdown;
    this.setPhase('COUNTDOWN', this.timings.countdown);
    return null;
  }

  playAgain(byId: string): ErrorCode | null {
    if (this.phase !== 'GAME_OVER') return 'WRONG_PHASE';
    if (byId === this.hostId && this.ceremonyRunning()) return 'CEREMONY_RUNNING';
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
    if (this.targetLockAt !== null && this.scheduler.now() >= this.targetLockAt && id === this.current!.destroyerId) return 'TARGET_LOCKED';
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
    return {
      speed: MOVE_CONFIG.speeds[this.settings.moveSpeed] ?? MOVE_CONFIG.speeds.normal,
      sprintEnabled: this.settings.sprint,
      board: this.board,
      barrier: this.settings.edgeFalling === false ? this.exterior : null,
    };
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
        return this.setPhase('DANGER', this.timings.danger);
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
    const alive = this.aliveIds();
    if (alive.length <= 1) return this.endMatch();
    // Checked before any destroyer pick, attack draw/fallback or sudden-death step.
    if (this.showdownReady()) return this.beginBrawls([this.finalGroup()!], true);
    this.round++;
    const ctx = this.tempo();
    if (this.settings.suddenDeath && !this.suddenDeathActive && shouldStartSuddenDeath(ctx)) {
      this.suddenDeathActive = true;
      ctx.suddenDeath = true;
    }
    // Weighted random draw (server only): longer waits weigh more, max two rounds in a row.
    const destroyerId = this.roles.pickDestroyer(alive, this.round);
    this.stats.get(destroyerId)!.timesDestroyer++;
    const starts = new Map<string, Vec2>();
    for (const id of alive) starts.set(id, this.members.get(id)!.position!);
    if (this.suddenDeathActive) this.suddenDeathRounds++;
    const sd = GameBalanceConfig.suddenDeath;
    const shrinkNow = this.suddenDeathActive && sd.shrinkPlatform && (this.suddenDeathRounds - 1) % sd.shrinkEvery === 0;
    const shrink = shrinkNow ? shrinkRing(this.board, alive.length) : [];
    // If the drawn shape no longer fits anywhere (every attack destroys exactly its size), the server
    // falls back to the next smaller shape — the public attack type always matches what is playable.
    const drawn = pickAttackType(this.settings.attackMode, this.suddenDeathActive, this.rng, alive.length);
    this.current = new RoundManager(
      this.round,
      destroyerId,
      placeableType(drawn, this.board) ?? 'single',
      computeMoveSeconds(ctx, this.settings.moveSeconds),
      starts,
      shrink,
      this.suddenDeathActive,
    );
    this.targetLockAt = null;
    // Observation: everyone sees everyone's start position (and the announced shrink).
    this.setPhase('ROLE_ASSIGNMENT', this.timings.roleAssignment);
  }

  private beginMovement() {
    const cur = this.current!;
    this.tickCount = 0;
    this.brains.clear();
    // Bots decide from the public state only (start positions everyone has just seen).
    const pub = this.publicState();
    for (const id of this.aliveIds()) {
      if (!this.members.get(id)!.isBot) continue;
      const isDestroyer = id === cur.destroyerId;
      const view = botViewFromPublic(pub, id, isDestroyer ? 'destroyer' : 'runner', this.observedMoves);
      if (!view) continue;
      if (isDestroyer) {
        const pick = this.bots.pickTarget(view, cur.attackType, this.settings.botDifficulty);
        if (pick) cur.setTarget(id, pick.anchor, pick.rotation, this.board);
      }
      const avoid = [...cur.shrink, ...(isDestroyer && cur.target ? cur.target.cells : [])];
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
      cur.applyInputs(id, [brain.next(mover.state, this.tickCount)], rules, now);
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
    this.brains.clear();
    this.targetLockAt = null;
    // Presentation: every client renders the same effect (published from REVEAL).
    cur.effect = pickEffect(this.effectHistory, this.fxRng);
    this.effectHistory.push(cur.effect.id);
    cur.movementEndedAt = this.scheduler.now();
    this.setPhase('FREEZE', this.timings.freeze);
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
    this.setPhase('REVEAL', this.timings.reveal);
  }

  private beginCollapse() {
    const d = this.current!.outcome!.destruction;
    for (const t of [...d.targets, ...d.shrink]) this.board.holes.add(`${t[0]},${t[1]}`);
    const breakAt = this.scheduler.now() + COLLAPSE_BREAK_MS;
    for (const k of d.kills ?? []) k.at = breakAt;
    this.setPhase('COLLAPSE', this.timings.collapse);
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
    for (const k of destruction.kills ?? []) {
      // The destroyer is the killer of every attack victim except themselves (even when a self-hit turned the effect into the standard fall).
      const killer = k.reason === 'attack' && k.victimId !== cur.destroyerId ? cur.destroyerId : null;
      this.killLog.push({ round: cur.round, victimId: k.victimId, killerId: killer, reason: k.reason, fx: k.fx });
    }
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
    this.setPhase('ROUND_RESULT', this.timings.roundResult);
  }

  private nextRoundOrEnd() {
    if (this.aliveIds().length <= 1) return this.endMatch();
    // Everyone alive stranded on one block → the FINAL brawl (it replaces the hard-limit draw too).
    const fin = this.finalGroup();
    if (fin) return this.beginBrawls([fin], true);
    if (isMatchOverByLimit(this.round, this.matchSeconds())) return this.endMatch();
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
    return [...by.values()]
      .filter((g) => g.ids.length >= 2 && reachableArea(this.board, g.cell).length === 1)
      .sort((a, b) => a.cell[1] - b.cell[1] || a.cell[0] - b.cell[0]);
  }

  /** The FINAL brawl group: every alive player (2–10) stranded on one block; at most once per match. */
  finalGroup(ids: readonly string[] = this.aliveIds(), positions?: Readonly<Record<string, Vec2>>): { cell: Cell; ids: string[] } | null {
    if (this.showdownDone || ids.length < 2) return null;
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
      const durationMs = final ? this.timings.finalDuel : this.timings.localBrawl;
      return new Brawl(`${this.matchId}-${++this.brawlSeq}`, g.cell, ids, { final, rng: this.rng, durationMs });
    });
    this.placeBrawlers();
    this.setPhase('FINAL_COUNTDOWN', final ? this.timings.finalCountdown : SHOWDOWN.localIntroMs);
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
      const rate = SHOWDOWN.botRate[this.settings.botDifficulty] ?? SHOWDOWN.botRate.normal;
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
    this.setPhase('FINAL_RESULT', this.brawls.some((b) => b.final) ? this.timings.finalResult : SHOWDOWN.localResultMs);
  }

  private afterBrawls() {
    const final = this.brawls.some((b) => b.final);
    if (final || this.aliveIds().length <= 1) return this.endMatch();
    this.brawls = [];
    this.beginRound(); // the match goes on with the remaining players (beginRound re-checks the final)
  }

  private endMatch() {
    const participants = [...this.members.values()].filter((m) => m.inMatch);
    const alive = participants.filter((m) => m.alive);
    const winner = alive.length === 1 ? alive[0] : null;
    // Later elimination = better place; inside a brawl the elimination order decides, players knocked
    // out together in a normal round share a place.
    const keyOf = (m: Member) => (m.alive ? 1e12 : (m.eliminatedRound ?? 0) * 1e6 + (m.elimOrder ?? 0));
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
    this.gameOver = {
      // Unique per finished match (rewards are processed once per key — never twice for the same match).
      matchKey: `${this.code}-${this.matchId}-${this.matchStartedAt ?? 0}-${this.fxRng(1e9).toString(36)}`,
      winnerId: winner?.id ?? null,
      draw: !winner,
      rounds: this.round,
      durationMs: Math.round(this.matchSeconds() * 1000),
      rankings,
      destroyerHistory: this.destroyerHistory.map((h) => ({ ...h, name: this.members.get(h.playerId)?.name ?? h.name })),
      kills: this.killLog.map((k) => ({ ...k })),
      ...(winner ? { ceremony: { victory: victoryOf(winner.look), ms: ceremonyMs(victoryOf(winner.look)) } } : {}),
      ...this.finalSummary(),
      ...(this.brawlLog.length ? { brawls: this.brawlLog.map((b) => ({ ...b })) } : {}),
    };
    this.current = null;
    this.targetLockAt = null;
    this.ceremonyUntil = this.scheduler.now() + (this.gameOver.ceremony?.ms ?? 0);
    this.setPhase('GAME_OVER', this.timings.gameOverAutoLobby);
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
    }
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
