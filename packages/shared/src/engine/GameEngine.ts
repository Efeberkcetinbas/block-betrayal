/**
 * Authoritative per-room game state machine:
 *
 * LOBBY → COUNTDOWN → ROLE_ASSIGNMENT (observe) → MOVEMENT (secret) → FREEZE → REVEAL
 *       → DANGER → COLLAPSE → ROUND_RESULT → (ROLE_ASSIGNMENT | GAME_OVER)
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
  setTarget(id: string, round: number, anchor: Cell | null, rotation: number): ErrorCode | null {
    const err = this.movementCheck(id, round);
    if (err) return err;
    if (this.targetLockAt !== null && this.scheduler.now() >= this.targetLockAt && id === this.current!.destroyerId) return 'TARGET_LOCKED';
    const res = this.current!.setTarget(id, anchor, rotation, this.board);
    if (!res) this.sendPrivate(id);
    return res;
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
    if (this.aliveIds().length <= 1 || isMatchOverByLimit(this.round, this.matchSeconds())) return this.endMatch();
    this.beginRound();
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
    };
    this.current = null;
    this.targetLockAt = null;
    this.setPhase('GAME_OVER', this.timings.gameOverAutoLobby);
  }

  private resetToLobby() {
    this.current = null;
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
