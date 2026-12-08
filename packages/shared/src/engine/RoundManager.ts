import { cellKey, resolveDestruction, type BoardInfo, type Rng } from '../rules';
import { resolveAttack, validPlacements, type AttackType } from '../attacks';
import { MOVE_CONFIG, TICK_MS, initialMoveState, quantize, stepMovement, type MoveInput, type MoveRules, type MoveState } from '../movement';
import type { Cell, DestructionData, ErrorCode, MoveSnapshot, RevealData, Vec2 } from '../types';
import { PresentationConfig, type GameplayMoment, type RoundEffect } from '../presentation';

export interface MoverState {
  state: MoveState;
  /** Last applied input sequence number (inputs with s <= lastSeq are ignored → idempotent). */
  lastSeq: number;
  /** Inputs applied so far this round (speed-hack budget). */
  applied: number;
  /** Set when the authoritative state changed since the last snapshot was sent. */
  dirty: boolean;
}

export interface RoundOutcome {
  finals: Record<string, Vec2>;
  reveal: RevealData;
  destruction: DestructionData;
  autoTarget: boolean;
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
  target: TargetChoice | null = null;
  outcome: RoundOutcome | null = null;
  movementStartedAt = 0;
  /** Presentation only: destruction effect chosen at the freeze (public from REVEAL). */
  effect: RoundEffect | null = null;
  /** Presentation only: highlight moments announced at ROUND_RESULT. */
  moments: GameplayMoment[] = [];
  /**
   * Server-side trail of the last seconds of movement (for "last second escape" moments).
   * Never serialized: only the derived moment is published, after the reveal.
   */
  readonly trails = new Map<string, { t: number; x: number; y: number }[]>();
  movementEndedAt = 0;

  constructor(
    readonly round: number,
    readonly destroyerId: string,
    readonly attackType: AttackType,
    readonly moveSeconds: number,
    starts: ReadonlyMap<string, Vec2>,
    /** Announced sudden-death shrink (collapses together with the attack). */
    readonly shrink: Cell[] = [],
    readonly suddenDeath = false,
  ) {
    for (const [id, p] of starts) {
      this.movers.set(id, { state: initialMoveState(p[0], p[1]), lastSeq: 0, applied: 0, dirty: true });
    }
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
      m.state = stepMovement(m.state, input, rules);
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

  /** The destroyer places (or clears, with anchor = null) their attack. Full replacement → idempotent. */
  setTarget(id: string, anchor: Cell | null, rotation: number, board: BoardInfo, cells?: readonly Cell[]): ErrorCode | null {
    if (id !== this.destroyerId) return 'NOT_DESTROYER';
    if (anchor === null) {
      this.target = null;
      return null;
    }
    const res = resolveAttack(this.attackType, anchor, rotation, board, cells);
    if (!res.ok) return 'INVALID_TARGET';
    this.target = { anchor: [anchor[0], anchor[1]], rotation, cells: res.cells };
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
    // Exactly the blocks the destroyer chose (still standing); a missing target becomes a random
    // placement that uses the full capacity whenever one exists (same strength as before).
    let cells = this.target ? this.target.cells.filter(([x, y]) => !board.holes.has(`${x},${y}`)) : [];
    if (!cells.length) {
      const all = validPlacements(this.attackType, board);
      const most = all.reduce((m, p) => Math.max(m, p.cells.length), 0);
      const options = all.filter((p) => p.cells.length === most);
      if (options.length) {
        const pick = options[rng(options.length)];
        this.target = pick;
        cells = pick.cells;
        autoTarget = true;
      }
    }
    const shrink = this.shrink.filter(([x, y]) => !board.holes.has(`${x},${y}`));
    const after = { size: board.size, holes: new Set([...board.holes, ...cells.map(cellKey), ...shrink.map(cellKey)]) };
    this.outcome = {
      finals,
      reveal: { round: this.round, finals, fellDuringMove: fellDuringMove.sort() },
      destruction: { round: this.round, targets: cells, shrink, eliminated: resolveDestruction(standing, after) },
      autoTarget,
    };
    return this.outcome;
  }
}
