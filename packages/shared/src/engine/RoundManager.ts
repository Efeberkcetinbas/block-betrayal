import { cellKey, resolveDestruction, type BoardInfo, type Rng } from '../rules';
import { attackSize, resolveAttack, validPlacements, type AttackType } from '../attacks';
import { MOVE_CONFIG, TICK_MS, initialMoveState, quantize, rulesForInput, stepMovement, type MoveInput, type MoveRules, type MoveState } from '../movement';
import type { Cell, DestructionData, ErrorCode, MoveSnapshot, RevealData, Vec2 } from '../types';
import { PresentationConfig, type GameplayMoment, type RoundEffect } from '../presentation';
import { POWERS, type PowerId } from '../powers';
import type { ModifierId } from '../modifiers';

export interface MoverState {
  state: MoveState;
  /** Last applied input sequence number (inputs with s <= lastSeq are ignored → idempotent). */
  lastSeq: number;
  /** Inputs applied so far this round (speed-hack budget). */
  applied: number;
  /** Set when the authoritative state changed since the last snapshot was sent. */
  dirty: boolean;
  /** Power-Up: the activation of this round (first input it applies to); server only. */
  power?: { id: PowerId; fromSeq: number } | null;
}

export interface RoundOutcome {
  finals: Record<string, Vec2>;
  reveal: RevealData;
  destruction: DestructionData;
  autoTarget: boolean;
  /** Every destroyer's own attack (server only; P15 attribution of overlapping attacks). */
  attacks: { by: string; cells: Cell[]; auto: boolean }[];
}

/**
 * Holds the secrets of exactly one round: who the destroyer is, everyone's live position
 * and the target(s). Nothing here is broadcast until the serializer allows it.
 */
export interface TargetChoice {
  anchor: Cell;
  rotation: number;
  cells: Cell[];
}

export class RoundManager {
  readonly movers = new Map<string, MoverState>();
  outcome: RoundOutcome | null = null;
  movementStartedAt = 0;
  /** Presentation only: destruction effect chosen at the freeze (public from REVEAL). */
  effect: RoundEffect | null = null;
  /**
   * P15: every secret destroyer of the round (Classic: exactly one). `destroyerId` stays the first one so the
   * single-destroyer code paths read as before.
   */
  readonly destroyerIds: string[];
  /** Each destroyer's own placement (server only). */
  readonly targets = new Map<string, TargetChoice>();
  /** Shared-budget cap per destroyer (several destroyers), or null = the shape's size. */
  private readonly capOverride: number | null;
  /** Random Madness rule of this round (public), null otherwise. */
  readonly modifier: ModifierId | null;
  /** Presentation only: highlight moments announced at ROUND_RESULT. */
  moments: GameplayMoment[] = [];
  /**
   * Server-side trail of the last seconds of movement (for "last second escape" moments).
   * Never serialized: only the derived moment is published, after the reveal.
   */
  readonly trails = new Map<string, { t: number; x: number; y: number }[]>();
  movementEndedAt = 0;

  readonly destroyerId: string;

  constructor(
    readonly round: number,
    destroyers: string | readonly string[],
    readonly attackType: AttackType,
    readonly moveSeconds: number,
    starts: ReadonlyMap<string, Vec2>,
    /** Announced sudden-death shrink (collapses together with the attack). */
    readonly shrink: Cell[] = [],
    readonly suddenDeath = false,
    opts: { attackCap?: number; modifier?: ModifierId | null; staminaMax?: number } = {},
  ) {
    this.destroyerIds = typeof destroyers === 'string' ? [destroyers] : [...destroyers];
    this.destroyerId = this.destroyerIds[0];
    this.capOverride = opts.attackCap !== undefined ? Math.max(1, opts.attackCap) : null;
    this.modifier = opts.modifier ?? null;
    for (const [id, p] of starts) {
      this.movers.set(id, { state: initialMoveState(p[0], p[1], opts.staminaMax), lastSeq: 0, applied: 0, dirty: true });
    }
  }

  /** Most blocks one destroyer's attack may take (several destroyers share a budget). */
  get attackCap(): number {
    const size = attackSize(this.attackType);
    return this.capOverride === null ? size : Math.max(1, Math.min(size, this.capOverride));
  }

  /** The first destroyer's placement (Classic code paths and tests). */
  get target(): TargetChoice | null {
    return this.targets.get(this.destroyerId) ?? null;
  }
  set target(t: TargetChoice | null) {
    if (t) this.targets.set(this.destroyerId, t);
    else this.targets.delete(this.destroyerId);
  }

  isDestroyer(id: string) {
    return this.destroyerIds.includes(id);
  }

  /** Called by the simulation tick: keeps only the last `lastSecondWindowMs` (+ margin) of positions. */
  recordTrail(now: number) {
    const keepFrom = now - PresentationConfig.moments.lastSecondWindowMs - 200;
    for (const [id, m] of this.movers) {
      if (m.state.fallen) continue;
      let list = this.trails.get(id);
      if (!list) this.trails.set(id, (list = []));
      list.push({ t: now, x: m.state.x, y: m.state.y });
      while (list.length && list[0].t < keepFrom) list.shift();
    }
  }

  isParticipant(id: string) {
    return this.movers.has(id);
  }

  startMovement(now: number) {
    this.movementStartedAt = now;
  }

  /**
   * Applies a batch of inputs. The server never trusts positions: it only integrates the
   * fixed-step inputs through the shared physics. Speed hacks are impossible because each
   * input moves at most one tick at the allowed speed, and the number of inputs applied can
   * never run ahead of real time (+ a small jitter burst).
   */
  applyInputs(id: string, inputs: readonly MoveInput[], rules: MoveRules, now: number): ErrorCode | null {
    const m = this.movers.get(id);
    if (!m) return 'NOT_IN_MATCH';
    if (m.state.fallen) return 'NOT_ALIVE';
    const budget = Math.floor((now - this.movementStartedAt) / TICK_MS) + MOVE_CONFIG.inputBurst;
    for (const input of inputs) {
      if (input.s <= m.lastSeq) continue; // duplicate / stale
      if (m.applied >= budget) break; // ahead of real time → dropped (client gets reconciled)
      m.state = stepMovement(m.state, input, m.power ? rulesForInput(rules, m.power, input.s) : rules);
      m.lastSeq = input.s;
      m.applied++;
      m.dirty = true;
      if (m.state.fallen) break;
    }
    return null;
  }

  snapshot(id: string): MoveSnapshot | null {
    const m = this.movers.get(id);
    if (!m) return null;
    const s = quantize(m.state);
    return { round: this.round, seq: m.lastSeq, ...s };
  }

  /**
   * Power-Up: activate `id` from input `fromSeq` on. Only a movement power, only once per round per player, never
   * for an input that was already applied, and at most `maxLead` inputs ahead (the client names the next input).
   */
  activatePower(playerId: string, id: PowerId, fromSeq: number, maxLead: number): ErrorCode | null {
    const m = this.movers.get(playerId);
    if (!m) return 'NOT_IN_MATCH';
    if (m.state.fallen) return 'NOT_ALIVE';
    if (POWERS[id].phase !== 'MOVEMENT') return 'INVALID_POWER';
    if (m.power) return 'POWER_ACTIVE';
    if (!Number.isInteger(fromSeq) || fromSeq <= m.lastSeq || fromSeq > m.lastSeq + maxLead) return 'INVALID_POWER';
    m.power = { id, fromSeq };
    return null;
  }

  /** A destroyer places (or clears, with anchor = null) their attack. Full replacement → idempotent. */
  setTarget(id: string, anchor: Cell | null, rotation: number, board: BoardInfo, cells?: readonly Cell[]): ErrorCode | null {
    if (!this.isDestroyer(id)) return 'NOT_DESTROYER';
    if (anchor === null) {
      this.targets.delete(id);
      return null;
    }
    const res = resolveAttack(this.attackType, anchor, rotation, board, cells);
    if (!res.ok) return 'INVALID_TARGET';
    // Shared budget (several destroyers): an explicit choice must respect the cap; a full shape (bots, no
    // `cells`) keeps its first `attackCap` standing blocks.
    if (res.cells.length > this.attackCap && cells !== undefined) return 'INVALID_TARGET';
    this.targets.set(id, { anchor: [anchor[0], anchor[1]], rotation, cells: res.cells.slice(0, this.attackCap) });
    return null;
  }

  /** Locks every position, fills a random target if needed and computes the outcome. */
  finalize(board: BoardInfo, rng: Rng, activeIds: readonly string[]): RoundOutcome {
    const finals: Record<string, Vec2> = {};
    const fellDuringMove: string[] = [];
    const standing: Record<string, Vec2> = {};
    for (const id of activeIds) {
      const m = this.movers.get(id);
      if (!m) continue;
      const s = quantize(m.state);
      finals[id] = [s.x, s.y];
      if (m.state.fallen) fellDuringMove.push(id);
      else standing[id] = [s.x, s.y];
    }
    let autoTarget = false;
    const attacks: { by: string; cells: Cell[]; auto: boolean }[] = [];
    for (const id of this.destroyerIds) {
      // Exactly the blocks the destroyer chose (still standing); a missing target becomes a random
      // placement that uses the full capacity whenever one exists (same strength as before).
      const own = this.targets.get(id);
      let cells = own ? own.cells.filter(([x, y]) => !board.holes.has(`${x},${y}`)) : [];
      let auto = false;
      if (!cells.length) {
        const all = validPlacements(this.attackType, board);
        const most = all.reduce((m, p) => Math.max(m, Math.min(p.cells.length, this.attackCap)), 0);
        const options = all.filter((p) => Math.min(p.cells.length, this.attackCap) === most);
        if (options.length) {
          const pick = options[rng(options.length)];
          const capped = { ...pick, cells: pick.cells.slice(0, this.attackCap) };
          this.targets.set(id, capped);
          cells = capped.cells;
          auto = true;
        }
      }
      if (id === this.destroyerId) autoTarget = auto;
      attacks.push({ by: id, cells, auto });
    }
    // The union of every attack (a block targeted twice is destroyed once), applied at the same server time.
    const seen = new Set<string>();
    const cells: Cell[] = [];
    for (const a of attacks)
      for (const c of a.cells)
        if (!seen.has(cellKey(c))) {
          seen.add(cellKey(c));
          cells.push(c);
        }
    const shrink = this.shrink.filter(([x, y]) => !board.holes.has(`${x},${y}`));
    const after = { size: board.size, holes: new Set([...board.holes, ...cells.map(cellKey), ...shrink.map(cellKey)]) };
    this.outcome = {
      finals,
      reveal: { round: this.round, finals, fellDuringMove: fellDuringMove.sort() },
      destruction: { round: this.round, targets: cells, shrink, eliminated: resolveDestruction(standing, after) },
      autoTarget,
      attacks,
    };
    return this.outcome;
  }
}
