/**
 * Authoritative per-room game state machine:
 *
 * LOBBY → COUNTDOWN → ROLE_ASSIGNMENT → PLANNING → LOCKED → REVEAL → DESTRUCTION
 *       → ELIMINATION → ROUND_RESULT → (ROLE_ASSIGNMENT | GAME_OVER)
 *
 * The engine is transport-agnostic: it receives already-validated payload shapes and
 * emits PUBLIC state to everyone and PRIVATE state to one player via EngineOutput.
 * It owns the single round timer of a room.
 */
import {
  BOT_NAMES,
  DEFAULT_TIMINGS,
  MAX_PLAYERS,
  MAX_ROUNDS,
  MIN_PLAYERS,
  PLAYER_COLORS,
  type PhaseTimings,
} from '../constants';
import { planningSecondsForRound, targetsForRound, type Rng } from '../rules';
import type {
  Cell,
  DestroyerHistoryEntry,
  ErrorCode,
  GameOverData,
  MapId,
  Phase,
  PrivateState,
  PublicRoomState,
  RankingEntry,
  RoomSettings,
} from '../types';
import type { SettingsPatch } from '../schemas';
import { BotManager, botViewFromPublic } from './BotManager';
import type { Scheduler, TimerHandle } from './infra';
import { MapManager, type Board } from './MapManager';
import { RoleManager } from './RoleManager';
import { RoundManager } from './RoundManager';
import { StateSerializer } from './StateSerializer';

export interface Member {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  connected: boolean;
  inMatch: boolean;
  alive: boolean;
  position: Cell | null;
  lobbyReady: boolean;
  eliminatedRound: number | null;
  joinOrder: number;
}

export interface EngineOutput {
  toAll(state: PublicRoomState): void;
  toPlayer(playerId: string, state: PrivateState): void;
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
  planningSeconds: 12,
  maxMoves: 4,
  isPrivate: false,
  suddenDeath: false,
};

const ROUND_PHASES: Phase[] = ['ROLE_ASSIGNMENT', 'PLANNING', 'LOCKED', 'REVEAL', 'DESTRUCTION', 'ELIMINATION', 'ROUND_RESULT'];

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

  private readonly scheduler: Scheduler;
  private readonly rng: Rng;
  private readonly output: EngineOutput;
  private readonly timings: PhaseTimings;
  private readonly roles: RoleManager;
  private readonly maps: MapManager;
  private readonly bots: BotManager;
  private timer: TimerHandle | null = null;
  private joinCounter = 0;
  private botCounter = 0;
  private disposed = false;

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
    if (m.inMatch && m.alive && this.phase !== 'LOBBY' && this.phase !== 'GAME_OVER') {
      this.current?.removeParticipant(id);
    }
    if (this.hostId === id) this.hostId = this.pickNewHost();
    if (this.phase === 'LOBBY') this.board = this.previewBoard();

    // If too few living players remain before the round is resolved, end immediately.
    if (['COUNTDOWN', 'ROLE_ASSIGNMENT', 'PLANNING', 'LOCKED'].includes(this.phase) && this.aliveIds().length <= 1) {
      this.endMatch();
      return;
    }
    if (this.phase === 'PLANNING') this.maybeAllLocked();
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
    if (connected) this.sendPrivate(id);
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
    const mapId = this.maps.resolveMap(this.settings.map);
    const size = this.maps.resolveSize(this.settings.gridSize, participants.length);
    this.board = this.maps.createBoard(mapId, size);
    const spawns = this.maps.spawns(this.board, participants.length);
    participants.forEach((m, i) => {
      m.inMatch = true;
      m.alive = true;
      m.eliminatedRound = null;
      m.lobbyReady = m.isBot;
      m.position = spawns[i];
    });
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

  setPlan(id: string, round: number, path: Cell[], targets: Cell[] | undefined, lock: boolean): ErrorCode | null {
    const m = this.members.get(id);
    if (!m) return 'NOT_IN_ROOM';
    if (!m.inMatch) return 'NOT_IN_MATCH';
    if (!m.alive) return 'NOT_ALIVE';
    if (this.phase !== 'PLANNING' || !this.current) return 'WRONG_PHASE';
    if (round !== this.round) return 'WRONG_ROUND';
    // Timer is authoritative: if the deadline has passed, the plan can no longer change.
    if (this.phaseEndsAt !== null && this.scheduler.now() > this.phaseEndsAt + 50) return 'WRONG_PHASE';
    const err = this.current.submit(id, path, targets ?? [], this.board, this.settings.maxMoves, lock);
    if (err) return err;
    this.sendPrivate(id);
    if (lock) {
      this.broadcast();
      this.maybeAllLocked();
    }
    return null;
  }

  dispose() {
    this.disposed = true;
    this.clearTimer();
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
  }

  private onPhaseTimeout(expected: Phase) {
    if (this.disposed || this.phase !== expected) return;
    switch (expected) {
      case 'COUNTDOWN':
        return this.beginRound();
      case 'ROLE_ASSIGNMENT':
        return this.beginPlanning();
      case 'PLANNING':
        return this.lockAll();
      case 'LOCKED':
        return this.beginReveal();
      case 'REVEAL':
        return this.beginDestruction();
      case 'DESTRUCTION':
        return this.beginElimination();
      case 'ELIMINATION':
        return this.setPhase('ROUND_RESULT', this.timings.roundResult);
      case 'ROUND_RESULT':
        return this.nextRoundOrEnd();
      case 'GAME_OVER':
        return this.resetToLobby();
    }
  }

  private beginRound() {
    const alive = this.aliveIds();
    if (alive.length <= 1) return this.endMatch();
    this.round++;
    const destroyerId = this.roles.pickDestroyer(alive);
    const starts = new Map<string, Cell>();
    for (const id of alive) starts.set(id, this.members.get(id)!.position!);
    this.current = new RoundManager(
      this.round,
      destroyerId,
      targetsForRound(this.round, this.settings.suddenDeath),
      planningSecondsForRound(this.settings.planningSeconds, this.round, this.settings.suddenDeath),
      starts,
    );
    this.setPhase('ROLE_ASSIGNMENT', this.timings.roleAssignment);
  }

  private beginPlanning() {
    const cur = this.current!;
    this.setPhase('PLANNING', cur.planningSeconds * 1000);
    // Bots decide using the public state only.
    const pub = this.publicState();
    for (const id of this.aliveIds()) {
      const m = this.members.get(id)!;
      if (!m.isBot) continue;
      const view = botViewFromPublic(pub, id, id === cur.destroyerId ? 'destroyer' : 'runner');
      if (!view) continue;
      const plan = this.bots.plan(view);
      cur.submit(id, plan.path, plan.targets, this.board, this.settings.maxMoves, true);
    }
    this.broadcast();
    this.maybeAllLocked();
  }

  private maybeAllLocked() {
    if (this.phase !== 'PLANNING' || !this.current) return;
    if (this.current.allLocked(this.aliveIds())) this.lockAll();
  }

  private lockAll() {
    const cur = this.current!;
    const outcome = cur.finalize(this.board, this.rng, this.aliveIds());
    const destroyer = this.members.get(cur.destroyerId);
    this.destroyerHistory.push({
      round: cur.round,
      playerId: cur.destroyerId,
      name: destroyer?.name ?? '—',
      targets: outcome.destruction.targets,
      autoTarget: outcome.autoTarget,
    });
    this.setPhase('LOCKED', this.timings.locked);
  }

  private beginReveal() {
    const outcome = this.current!.outcome!;
    for (const [id, cell] of Object.entries(outcome.finals)) {
      const m = this.members.get(id);
      if (m) m.position = cell;
    }
    const longest = Math.max(0, ...Object.values(outcome.reveal.paths).map((p) => p.length - 1));
    this.setPhase('REVEAL', longest * this.timings.revealPerStep + this.timings.revealPadding);
  }

  private beginDestruction() {
    const outcome = this.current!.outcome!;
    for (const t of outcome.destruction.targets) this.board.holes.add(`${t[0]},${t[1]}`);
    this.setPhase('DESTRUCTION', this.timings.destruction);
  }

  private beginElimination() {
    const outcome = this.current!.outcome!;
    for (const id of outcome.destruction.eliminated) {
      const m = this.members.get(id);
      if (!m) continue;
      m.alive = false;
      m.eliminatedRound = this.round;
    }
    this.setPhase('ELIMINATION', this.timings.elimination);
  }

  private nextRoundOrEnd() {
    if (this.aliveIds().length <= 1 || this.round >= MAX_ROUNDS) return this.endMatch();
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
      rankings.push({
        playerId: m.id,
        name: m.name,
        color: m.color,
        isBot: m.isBot,
        place,
        roundsSurvived: m.alive ? this.round : Math.max(0, (m.eliminatedRound ?? 1) - 1),
        eliminatedRound: m.eliminatedRound,
      });
    });
    this.gameOver = {
      winnerId: winner?.id ?? null,
      draw: !winner,
      rounds: this.round,
      rankings,
      destroyerHistory: this.destroyerHistory.map((h) => ({ ...h, name: this.members.get(h.playerId)?.name ?? h.name })),
    };
    this.current = null;
    this.setPhase('GAME_OVER', this.timings.gameOverAutoLobby);
  }

  private resetToLobby() {
    this.current = null;
    this.gameOver = null;
    this.round = 0;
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

  sendPrivate(id: string) {
    const m = this.members.get(id);
    if (!m || m.isBot || this.disposed) return;
    this.output.toPlayer(id, this.privateState(id));
  }

  private sendPrivateAll() {
    for (const id of this.members.keys()) this.sendPrivate(id);
  }
}
