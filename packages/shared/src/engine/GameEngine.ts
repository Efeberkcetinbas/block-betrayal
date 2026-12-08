/**
 * Authoritative per-room game state machine:
 *
 * LOBBY → COUNTDOWN → ROLE_ASSIGNMENT (observe) → MOVEMENT (secret) → FREEZE → REVEAL
 *       → DANGER → COLLAPSE → ROUND_RESULT → (ROLE_ASSIGNMENT | FINAL_COUNTDOWN | GAME_OVER)
 * Final Showdown (last two players on the last standing block):
 *       FINAL_COUNTDOWN → FINAL_DUEL → FINAL_RESULT → GAME_OVER
 *
 * The engine is transport-agnostic: it receives already-validated payload shapes and
 * emits PUBLIC state to everyone, PRIVATE state and live movement snapshots to one player
 * via EngineOutput. It owns the single round (phase) timer of a room; during MOVEMENT a
 * fixed-rate simulation tick drives bots and sends each player only their own position.
 */
import { BOT_NAMES, DEFAULT_TIMINGS, MAX_PLAYERS, MIN_PLAYERS, PLAYER_COLORS, type PhaseTimings } from '../constants';
import { type Rng } from '../rules';
import { GameBalanceConfig } from '../balance';
import { computeMoveSeconds, isMatchOverByLimit, pickAttackType, shouldStartSuddenDeath, shrinkRing, type TempoContext } from '../tempo';
import { MOVE_CONFIG, TICK_MS, type MoveInput, type MoveRules } from '../movement';
import type {
  Cell,
  DestroyerHistoryEntry,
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
import { Duel, SHOWDOWN, type DuelResult } from '../showdown';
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
  joinOrder: number;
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
  /** Final Showdown duel (FINAL_* phases only). Its state is fully public. */
  duel: Duel | null = null;
  /** Evaluates closed press windows during FINAL_DUEL (not a phase timer; may only END the duel early via setPhase). */
  private duelTimer: TimerHandle | null = null;
  private botSeq = new Map<string, number>();
  /** The Final Showdown can start at most once per match. */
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

    // A duellist who leaves for good (after the reconnect grace) forfeits the Final Showdown.
    if ((this.phase === 'FINAL_COUNTDOWN' || this.phase === 'FINAL_DUEL') && this.duel?.side(id)) {
      this.duel.forfeit(id);
      this.endMatch();
      return;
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
    this.history = [];
    this.effectHistory = [];
    this.roles.reset(); // destroyer counters never carry over between matches
    this.duel = null;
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
      m.lobbyReady = m.isBot;
      m.position = [spawns[i][0], spawns[i][1]];
    });
    this.matchStartedAt = this.scheduler.now() + this.timings.countdown;
    this.setPhase('COUNTDOWN', this.timings.countdown);
    return null;
  }

  playAgain(byId: string): ErrorCode | null {
    if (this.phase !== 'GAME_OVER') return 'WRONG_PHASE';
    return this.startMatch(byId);
  }

  toLobby(byId: string | null): ErrorCode | null {
    if (byId !== null && byId !== this.hostId) return 'NOT_HOST';
    if (this.phase !== 'GAME_OVER') return 'WRONG_PHASE';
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
   * One Final Showdown press. Only the two duellists, only during FINAL_DUEL of this match; seq must
   * increase; the duel window cap rejects presses above the configured rate (keyboard = touch).
   */
  push(id: string, duelId: number, seq: number): ErrorCode | null {
    const m = this.members.get(id);
    if (!m) return 'NOT_IN_ROOM';
    if (duelId !== this.matchId) return 'WRONG_ROUND';
    if (this.phase !== 'FINAL_DUEL' || !this.duel) return 'WRONG_PHASE';
    if (!this.duel.side(id)) return 'NOT_IN_MATCH';
    // Late grace: presses in transit when the clock ended still count, nothing after the phase timer.
    return this.duel.press(id, seq, this.scheduler.now());
  }

  /** Duel clock length (without the late grace). */
  duelMs(): number {
    return this.timings.finalDuel;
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
        return this.beginDuel();
      case 'FINAL_DUEL':
        return this.finishDuel(this.duel!.finish(this.scheduler.now()));
      case 'FINAL_RESULT':
        return this.endMatch();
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
    if (this.showdownReady()) return this.beginShowdown();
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
      return this.beginShowdown();
    }
    const destroyer = this.members.get(cur.destroyerId);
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
    }
    const ds = this.stats.get(cur.destroyerId);
    if (ds) {
      ds.blocksDestroyed += destruction.targets.length;
      ds.eliminationsCaused += destruction.eliminated.filter((id) => id !== cur.destroyerId).length;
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
    // The showdown replaces the hard-limit draw too: two players, one block, one winner.
    if (this.showdownReady()) return this.beginShowdown();
    if (isMatchOverByLimit(this.round, this.matchSeconds())) return this.endMatch();
    this.beginRound();
  }

  // ───────────────────────────── Final Showdown ─────────────────────────────

  /**
   * Final Showdown condition (server): exactly two players alive, both standing on the SAME block, and no
   * other standing block reachable on foot from it (other, unreachable blocks elsewhere don't matter).
   * `ids` / `positions` let the movement-end check use the post-movement state before the attack.
   */
  showdownReady(ids: readonly string[] = this.aliveIds(), positions?: Readonly<Record<string, Vec2>>): boolean {
    return this.showdownCell(ids, positions) !== null;
  }

  private showdownCell(ids: readonly string[], positions?: Readonly<Record<string, Vec2>>): Cell | null {
    if (this.showdownDone || ids.length !== 2) return null;
    const cells = ids.map((id) => {
      const p = positions?.[id] ?? this.members.get(id)?.position;
      return p ? supportingCell(p[0], p[1], this.board) : null;
    });
    const [a, b] = cells;
    if (!a || !b || a[0] !== b[0] || a[1] !== b[1]) return null;
    return reachableArea(this.board, a).length === 1 ? a : null;
  }

  private beginShowdown() {
    const cell = this.showdownCell(this.aliveIds())!;
    this.showdownDone = true;
    // Keep each player on the side they are already standing on (−x side = a).
    const [p, q] = this.aliveIds()
      .map((id) => ({ id, x: this.members.get(id)!.position![0] }))
      .sort((u, v) => u.x - v.x || (u.id < v.id ? -1 : 1));
    this.round++; // the final counts as its own round (ranking: loser places above earlier eliminations)
    this.current = null; // no destroyer, no targeting, no attack this round
    this.targetLockAt = null;
    const t = this.timings;
    this.duel = new Duel(cell, p.id, q.id, SHOWDOWN.windowMs, SHOWDOWN.maxPressRate, SHOWDOWN.leadToWin);
    this.botSeq.clear();
    this.placeDuellists();
    this.setPhase('FINAL_COUNTDOWN', t.finalCountdown);
  }

  private placeDuellists() {
    const d = this.duel!;
    const [pa, pb] = d.positions();
    const a = this.members.get(d.a.id);
    const b = this.members.get(d.b.id);
    if (a) a.position = pa;
    if (b) b.position = pb;
  }

  private beginDuel() {
    const d = this.duel!;
    d.start(this.scheduler.now());
    // The phase timer covers the duel clock plus a short grace for presses already in transit.
    this.setPhase('FINAL_DUEL', this.timings.finalDuel + SHOWDOWN.lateGraceMs);
    this.scheduleDuelWindow();
  }

  private scheduleDuelWindow() {
    const d = this.duel!;
    const now = this.scheduler.now();
    const next = d.startedAt! + (d.windowAt(now) + 1) * d.windowMs;
    this.duelTimer = this.scheduler.setTimeout(() => this.duelWindow(), Math.max(1, next - now));
  }

  /** Window boundary: bots press, closed windows are committed, push-off ends the duel at once. */
  private duelWindow() {
    this.duelTimer = null;
    const d = this.duel;
    if (this.disposed || this.phase !== 'FINAL_DUEL' || !d) return;
    const now = this.scheduler.now();
    this.botPresses(now);
    const changed = d.evaluate(now);
    if (d.result) return this.finishDuel(d.result);
    if (changed) {
      this.placeDuellists();
      this.broadcast();
    }
    this.scheduleDuelWindow();
  }

  private botPresses(now: number) {
    const d = this.duel!;
    for (const side of [d.a, d.b]) {
      const m = this.members.get(side.id);
      if (!m?.isBot) continue;
      const rate = SHOWDOWN.botRate[this.settings.botDifficulty] ?? SHOWDOWN.botRate.normal;
      const expected = (rate * d.windowMs) / 1000;
      const n = Math.floor(expected) + (this.rng(1000) < (expected % 1) * 1000 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const seq = (this.botSeq.get(side.id) ?? 0) + 1;
        this.botSeq.set(side.id, seq);
        d.press(side.id, seq, now);
      }
    }
  }

  private finishDuel(res: DuelResult) {
    if (this.duelTimer) this.scheduler.clearTimeout(this.duelTimer);
    this.duelTimer = null;
    this.placeDuellists();
    if (res.loserId) {
      const m = this.members.get(res.loserId);
      if (m) {
        m.alive = false;
        m.eliminatedRound = this.round;
        const st = this.stats.get(m.id);
        if (st) st.fellOffEdge++;
      }
    }
    const winner = res.winnerId ? this.stats.get(res.winnerId) : null;
    if (winner) winner.roundsSurvived++;
    this.setPhase('FINAL_RESULT', this.timings.finalResult);
  }

  private endMatch() {
    const participants = [...this.members.values()].filter((m) => m.inMatch);
    const alive = participants.filter((m) => m.alive);
    const winner = alive.length === 1 ? alive[0] : null;
    const keyOf = (m: Member) => (m.alive ? 1_000_000 : m.eliminatedRound ?? 0);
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
      winnerId: winner?.id ?? null,
      draw: !winner,
      rounds: this.round,
      durationMs: Math.round(this.matchSeconds() * 1000),
      rankings,
      destroyerHistory: this.destroyerHistory.map((h) => ({ ...h, name: this.members.get(h.playerId)?.name ?? h.name })),
      ...(this.duel?.result
        ? {
            final: {
              winnerId: this.duel.result.winnerId,
              reason: this.duel.result.reason,
              presses: { [this.duel.a.id]: this.duel.a.presses, [this.duel.b.id]: this.duel.b.presses },
            },
          }
        : {}),
    };
    this.current = null;
    this.targetLockAt = null;
    this.setPhase('GAME_OVER', this.timings.gameOverAutoLobby);
  }

  private resetToLobby() {
    this.current = null;
    this.duel = null;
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
