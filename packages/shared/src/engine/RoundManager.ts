import {
  cellKey,
  finalCell,
  resolveDestruction,
  sameCell,
  validatePath,
  validateTargets,
  walkableCells,
  type BoardInfo,
  type Rng,
} from '../rules';
import type { Cell, DestructionData, ErrorCode, RevealData } from '../types';

export interface PlayerPlan {
  path: Cell[];
  targets: Cell[];
  locked: boolean;
}

export interface RoundOutcome {
  finals: Record<string, Cell>;
  reveal: RevealData;
  destruction: DestructionData;
  autoTarget: boolean;
}

const samePlan = (a: { path: Cell[]; targets: Cell[] }, b: { path: readonly Cell[]; targets: readonly Cell[] }) =>
  a.path.length === b.path.length &&
  a.targets.length === b.targets.length &&
  a.path.every((c, i) => sameCell(c, b.path[i])) &&
  a.targets.every((c, i) => sameCell(c, b.targets[i]));

/** Holds the secret plans for exactly one round and resolves them. */
export class RoundManager {
  readonly plans = new Map<string, PlayerPlan>();
  outcome: RoundOutcome | null = null;

  constructor(
    readonly round: number,
    readonly destroyerId: string,
    readonly maxTargets: number,
    readonly planningSeconds: number,
    readonly starts: ReadonlyMap<string, Cell>,
  ) {
    for (const id of starts.keys()) this.plans.set(id, { path: [], targets: [], locked: false });
  }

  isParticipant(id: string) {
    return this.plans.has(id);
  }

  /** Validates and stores a plan. Pure replacement => idempotent for duplicates. */
  submit(
    id: string,
    path: readonly Cell[],
    targets: readonly Cell[],
    board: BoardInfo,
    maxMoves: number,
    lock: boolean,
  ): ErrorCode | null {
    const plan = this.plans.get(id);
    const start = this.starts.get(id);
    if (!plan || !start) return 'NOT_IN_MATCH';
    if (plan.locked) {
      // A duplicated lock with the identical plan is accepted silently (idempotent).
      return lock && samePlan(plan, { path, targets }) ? null : 'PLAN_LOCKED';
    }
    const pathCheck = validatePath(start, path, board, maxMoves);
    if (!pathCheck.ok) return pathCheck.error;
    if (targets.length) {
      if (id !== this.destroyerId) return 'NOT_DESTROYER';
      const tCheck = validateTargets(targets, board, this.maxTargets);
      if (!tCheck.ok) return tCheck.error;
    }
    plan.path = path.map((c) => [c[0], c[1]] as const);
    if (id === this.destroyerId) plan.targets = targets.map((c) => [c[0], c[1]] as const);
    if (lock) plan.locked = true;
    return null;
  }

  removeParticipant(id: string) {
    // Leaving players keep their (already valid) plan so a leaving destroyer's
    // target still applies; they are simply not counted for "everyone ready".
    const plan = this.plans.get(id);
    if (plan) plan.locked = true;
  }

  allLocked(activeIds: readonly string[]) {
    return activeIds.every((id) => this.plans.get(id)?.locked);
  }

  lockedCount(activeIds: readonly string[]) {
    return activeIds.filter((id) => this.plans.get(id)?.locked).length;
  }

  /** Locks every plan, fills defaults (stay put / random target) and computes the outcome. */
  finalize(board: BoardInfo, rng: Rng, activeIds: readonly string[]): RoundOutcome {
    const finals: Record<string, Cell> = {};
    const paths: Record<string, Cell[]> = {};
    for (const [id, plan] of this.plans) {
      plan.locked = true;
      const start = this.starts.get(id)!;
      if (!activeIds.includes(id)) continue; // removed players are not resolved
      finals[id] = finalCell(start, plan.path);
      paths[id] = [start, ...plan.path];
    }
    const dPlan = this.plans.get(this.destroyerId);
    const chosen = dPlan ? [...dPlan.targets] : [];
    let autoTarget = false;
    if (chosen.length < this.maxTargets) {
      const taken = new Set(chosen.map(cellKey));
      const pool = walkableCells(board).filter((c) => !taken.has(cellKey(c)));
      while (chosen.length < this.maxTargets && pool.length) {
        chosen.push(pool.splice(rng(pool.length), 1)[0]);
        autoTarget = true;
      }
      if (dPlan) dPlan.targets = chosen;
    }
    this.outcome = {
      finals,
      reveal: { round: this.round, paths },
      destruction: { round: this.round, targets: chosen, eliminated: resolveDestruction(finals, chosen) },
      autoTarget,
    };
    return this.outcome;
  }
}
