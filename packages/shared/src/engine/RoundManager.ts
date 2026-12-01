import {
  cellKey,
  resolveDestruction,
  validateTargets,
  walkableCells,
  type BoardInfo,
  type Rng,
} from '../rules';
import { MOVE_CONFIG, TICK_MS, initialMoveState, quantize, stepMovement, type MoveInput, type MoveRules, type MoveState } from '../movement';
import type { Cell, DestructionData, ErrorCode, MoveSnapshot, RevealData, Vec2 } from '../types';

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
export class RoundManager {
  readonly movers = new Map<string, MoverState>();
  targets: Cell[] = [];
  outcome: RoundOutcome | null = null;
  movementStartedAt = 0;

  constructor(
    readonly round: number,
    readonly destroyerId: string,
    readonly maxTargets: number,
    readonly moveSeconds: number,
    starts: ReadonlyMap<string, Vec2>,
  ) {
    for (const [id, p] of starts) {
      this.movers.set(id, { state: initialMoveState(p[0], p[1]), lastSeq: 0, applied: 0, dirty: true });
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

  setTargets(id: string, targets: readonly Cell[], board: BoardInfo): ErrorCode | null {
    if (id !== this.destroyerId) return 'NOT_DESTROYER';
    const check = validateTargets(targets, board, this.maxTargets);
    if (!check.ok) return check.error;
    this.targets = targets.map((c) => [c[0], c[1]] as const);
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
    const chosen = [...this.targets];
    let autoTarget = false;
    if (chosen.length < this.maxTargets) {
      const taken = new Set(chosen.map(cellKey));
      const pool = walkableCells(board).filter((c) => !taken.has(cellKey(c)));
      while (chosen.length < this.maxTargets && pool.length) {
        chosen.push(pool.splice(rng(pool.length), 1)[0]);
        autoTarget = true;
      }
    }
    this.targets = chosen;
    const after = { size: board.size, holes: new Set([...board.holes, ...chosen.map(cellKey)]) };
    this.outcome = {
      finals,
      reveal: { round: this.round, finals, fellDuringMove: fellDuringMove.sort() },
      destruction: { round: this.round, targets: chosen, eliminated: resolveDestruction(standing, after) },
      autoTarget,
    };
    return this.outcome;
  }
}
