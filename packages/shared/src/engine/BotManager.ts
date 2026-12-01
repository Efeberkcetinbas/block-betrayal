import { cellKey, parseKey, reachable, shortestPath, walkableCells, type BoardInfo, type Rng } from '../rules';
import { TICK_MS, type MoveInput, type MoveState } from '../movement';
import type { Cell, PublicRoomState, Role, Vec2 } from '../types';

/**
 * Everything a bot may know when a round starts. Built exclusively from the PUBLIC room
 * state (what every human receives) plus the bot's own role. Bots never see live positions,
 * other plans or the destroyer's identity.
 */
export interface BotView {
  selfId: string;
  role: Role;
  board: BoardInfo;
  maxTargets: number;
  /** Publicly known start positions of the other living players. */
  others: Vec2[];
  self: Vec2;
}

export function botViewFromPublic(state: PublicRoomState, selfId: string, role: Role): BotView | null {
  const me = state.players.find((p) => p.id === selfId);
  if (!me || !me.position || !me.alive) return null;
  return {
    selfId,
    role,
    board: { size: state.gridSize, holes: new Set(state.holes) },
    maxTargets: state.targetsThisRound,
    self: me.position,
    others: state.players.filter((p) => p.alive && p.inMatch && p.id !== selfId && p.position).map((p) => p.position!),
  };
}

const toCell = (p: Vec2): Cell => [Math.round(p[0]), Math.round(p[1])];

/**
 * A bot "brain" for one round. Each server tick it produces ONE input — exactly like a
 * human client — which then goes through the same validated physics. It wanders between
 * block centers (so it never walks off by accident), pauses, changes its mind and sprints.
 */
export class BotBrain {
  private path: Cell[] = [];
  private pause = 0;
  private sprintTicks = 0;
  private seq = 0;
  private readonly avoid: Set<string>;

  constructor(
    private readonly rng: Rng,
    private readonly board: BoardInfo,
    avoid: readonly Cell[],
    private readonly totalTicks: number,
  ) {
    this.avoid = new Set(avoid.map(cellKey));
    this.pause = 3 + rng(12); // reaction time
  }

  private chance(p: number) {
    return this.rng(10_000) < p * 10_000;
  }

  private pickDestination(from: Cell) {
    const dist = reachable(from, this.board, 6);
    const options = [...dist.entries()].filter(([k, d]) => d > 0 && !this.avoid.has(k));
    if (!options.length) return;
    const [k] = options[this.rng(options.length)];
    this.path = shortestPath(from, parseKey(k), this.board, 12) ?? [];
  }

  next(s: MoveState, tick: number): MoveInput {
    this.seq++;
    const idle: MoveInput = { s: this.seq, x: 0, y: 0, r: false };
    if (s.fallen) return idle;
    const here = toCell([s.x, s.y]);
    const ticksLeft = this.totalTicks - tick;
    const settling = ticksLeft < Math.ceil(1200 / TICK_MS);

    if (settling) {
      // Finish on the center of a safe block before time runs out.
      let goal = this.path[0] ?? here;
      if (this.avoid.has(cellKey(goal))) {
        const safe = walkableCells(this.board).find((c) => !this.avoid.has(cellKey(c)) && Math.abs(c[0] - here[0]) + Math.abs(c[1] - here[1]) === 1);
        goal = safe ?? goal;
      }
      return this.steer(s, goal, false);
    }
    if (this.pause > 0) {
      this.pause--;
      return idle;
    }
    if (!this.path.length) {
      this.pickDestination(here);
      if (!this.path.length) return idle;
      if (this.path.length >= 3 && s.stamina > 1.5 && this.chance(0.35)) this.sprintTicks = 8 + this.rng(20);
    }
    const target = this.path[0];
    if (Math.hypot(target[0] - s.x, target[1] - s.y) < 0.18) {
      this.path.shift();
      if (!this.path.length) {
        this.pause = this.chance(0.5) ? 4 + this.rng(25) : 0;
        if (this.chance(0.15)) this.pause += 20; // stands still for a while, like a cautious player
      }
      return idle;
    }
    const sprint = this.sprintTicks > 0;
    if (sprint) this.sprintTicks--;
    return this.steer(s, target, sprint);
  }

  private steer(s: MoveState, goal: Cell, sprint: boolean): MoveInput {
    const dx = goal[0] - s.x;
    const dy = goal[1] - s.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.08) return { s: this.seq, x: 0, y: 0, r: false };
    // Ease in close to the goal so momentum never carries the bot past the block.
    const k = Math.min(1, d / 0.35);
    return { s: this.seq, x: (dx / d) * k, y: (dy / d) * k, r: sprint };
  }
}

export class BotManager {
  constructor(private readonly rng: Rng) {}

  /** Destroyer bots guess from public start positions only (where people stood when movement began). */
  pickTargets(view: BotView): Cell[] {
    if (view.role !== 'destroyer') return [];
    const scores = new Map<string, number>();
    for (const o of view.others) {
      const r = reachable(toCell(o), view.board, 3);
      for (const [k, d] of r) scores.set(k, (scores.get(k) ?? 0) + 1 / (1 + d));
    }
    const selfKey = cellKey(toCell(view.self));
    let ranked = [...scores.entries()].filter(([k]) => k !== selfKey).sort((a, b) => b[1] - a[1]).map(([k]) => parseKey(k));
    if (!ranked.length) ranked = walkableCells(view.board);
    const top = ranked.slice(0, Math.max(3, Math.ceil(ranked.length * 0.3)));
    const out: Cell[] = [];
    while (out.length < view.maxTargets && top.length) out.push(top.splice(this.rng(top.length), 1)[0]);
    return out;
  }

  brain(view: BotView, targets: readonly Cell[], moveSeconds: number): BotBrain {
    return new BotBrain(this.rng, view.board, targets, Math.floor((moveSeconds * 1000) / TICK_MS));
  }
}

