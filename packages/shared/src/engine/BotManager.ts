/**
 * Bot AI. Bots play through exactly the same validated inputs and physics as humans and only
 * ever use PUBLIC information: start positions shown during observation, the board, the public
 * attack type, announced shrink blocks and distances players were SEEN moving in past reveals.
 * They never read live/secret positions or the destroyer's target.
 */
import { cellKey, parseKey, reachable, shortestPath, walkableCells, DIRS, type BoardInfo, type Rng } from '../rules';
import { TICK_MS, MOVE_CONFIG, type MoveInput, type MoveState } from '../movement';
import { attackSize, validPlacements, type AttackType } from '../attacks';
import type { BotDifficulty, Cell, PublicRoomState, Role, Vec2 } from '../types';
import { modifierMove } from '../modifiers';

export type BotProfile = 'aggressive' | 'defensive' | 'trickster' | 'camper' | 'survivor' | 'unpredictable';
export const BOT_PROFILES: BotProfile[] = ['aggressive', 'defensive', 'trickster', 'camper', 'survivor', 'unpredictable'];

export interface BotView {
  selfId: string;
  role: Role;
  board: BoardInfo;
  /** Publicly known start positions of the other living players (`avoid`: how much to keep away; default 1). */
  others: { id: string; pos: Vec2; avoid?: number }[];
  self: Vec2;
  attackType: AttackType;
  /** Announced sudden-death shrink: these blocks will collapse. */
  shrink: Cell[];
  /** Distances each player was seen moving in previous reveals (public). */
  observedMoves: ReadonlyMap<string, number[]>;
  speed: number;
  /** P15: hidden destroyers this round (public count) — more attacks, more spread. Default 1. */
  destroyers?: number;
}

export function botViewFromPublic(
  state: PublicRoomState,
  selfId: string,
  role: Role,
  observedMoves: ReadonlyMap<string, number[]> = new Map(),
): BotView | null {
  const me = state.players.find((p) => p.id === selfId);
  if (!me || !me.position || !me.alive) return null;
  return {
    selfId,
    role,
    board: { size: state.gridSize, holes: new Set(state.holes) },
    self: me.position,
    others: state.players
      .filter((p) => p.alive && p.inMatch && p.id !== selfId && p.position)
      // P15 Infection: a survivor keeps further away from the infected (public team), nothing else changes.
      .map((p) => ({ id: p.id, pos: p.position!, ...(me.infected === false && p.infected ? { avoid: 1.6 } : {}) })),
    attackType: state.attackType,
    shrink: state.shrink.map((c) => [c[0], c[1]] as const),
    observedMoves,
    // Random Madness (public rule): the round's real speed.
    speed: (MOVE_CONFIG.speeds[state.settings.moveSpeed] ?? MOVE_CONFIG.speeds.normal) * modifierMove(state.roundInfo?.modifier).speedMul,
    ...(state.roundInfo && state.roundInfo.destroyers > 1 ? { destroyers: state.roundInfo.destroyers } : {}),
  };
}

const toCell = (p: Vec2): Cell => [Math.round(p[0]), Math.round(p[1])];
const manh = (a: Cell | Vec2, b: Cell | Vec2) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
const inside = (c: Cell, board: BoardInfo) => c[0] >= 0 && c[1] >= 0 && c[0] < board.size && c[1] < board.size;

/** Steps from each walkable block to the nearest danger (void, hole or announced shrink). */
export function dangerDistance(board: BoardInfo, shrink: readonly Cell[]): Map<string, number> {
  const unsafe = new Set(shrink.map(cellKey));
  const dist = new Map<string, number>();
  let frontier: Cell[] = [];
  for (const c of walkableCells(board)) {
    const k = cellKey(c);
    if (unsafe.has(k)) continue;
    const nearDanger = DIRS.some(([dx, dy]) => {
      const n: Cell = [c[0] + dx, c[1] + dy];
      return !inside(n, board) || board.holes.has(cellKey(n)) || unsafe.has(cellKey(n));
    });
    if (nearDanger) {
      dist.set(k, 1);
      frontier.push(c);
    }
  }
  let d = 1;
  while (frontier.length) {
    d++;
    const next: Cell[] = [];
    for (const c of frontier)
      for (const [dx, dy] of DIRS) {
        const n: Cell = [c[0] + dx, c[1] + dy];
        const k = cellKey(n);
        if (dist.has(k) || unsafe.has(k) || !inside(n, board) || board.holes.has(k)) continue;
        dist.set(k, d);
        next.push(n);
      }
    frontier = next;
  }
  return dist;
}

interface ProfileTuning {
  safety: number;
  spread: number;
  awayFromStart: number;
  waypoints: [number, number];
  pauseChance: number;
  sprintChance: number;
  homeRadius: number;
}

const PROFILE: Record<BotProfile, ProfileTuning> = {
  aggressive: { safety: 0.3, spread: 0.4, awayFromStart: 0.25, waypoints: [2, 4], pauseChance: 0.05, sprintChance: 0.6, homeRadius: 99 },
  defensive: { safety: 1.4, spread: 0.6, awayFromStart: 0.1, waypoints: [1, 2], pauseChance: 0.25, sprintChance: 0.15, homeRadius: 99 },
  trickster: { safety: 0.8, spread: 0.7, awayFromStart: 0.35, waypoints: [1, 3], pauseChance: 0.15, sprintChance: 0.35, homeRadius: 99 },
  camper: { safety: 0.9, spread: 0.3, awayFromStart: 0, waypoints: [0, 1], pauseChance: 0.6, sprintChance: 0.05, homeRadius: 2 },
  survivor: { safety: 2.0, spread: 0.5, awayFromStart: 0.15, waypoints: [1, 2], pauseChance: 0.2, sprintChance: 0.2, homeRadius: 99 },
  unpredictable: { safety: 0.7, spread: 0.5, awayFromStart: 0.2, waypoints: [1, 4], pauseChance: 0.35, sprintChance: 0.35, homeRadius: 99 },
};

const NOISE: Record<BotDifficulty, number> = { easy: 1.6, normal: 0.6, hard: 0.15 };

/**
 * One bot for one round. Each server tick it emits ONE input, like a human client.
 * It wanders (per profile), then makes sure it ends the round on its chosen final block.
 */
export class BotBrain {
  private seq = 0;
  private path: Cell[] = [];
  private pause: number;
  private sprintTicks = 0;
  private waypoints: Cell[] = [];
  private finalGoal: Cell;
  private decoySwitched = false;
  private readonly avoid: Set<string>;
  private readonly danger: Map<string, number>;
  private readonly tune: ProfileTuning;

  constructor(
    private readonly rng: Rng,
    private readonly view: BotView,
    avoid: readonly Cell[],
    private readonly totalTicks: number,
    private readonly profile: BotProfile,
    private readonly difficulty: BotDifficulty,
  ) {
    this.avoid = new Set(avoid.map(cellKey));
    this.danger = dangerDistance(view.board, view.shrink);
    this.tune = PROFILE[profile];
    this.pause = (difficulty === 'easy' ? 6 : 2) + rng(difficulty === 'easy' ? 14 : 8);
    this.finalGoal = this.chooseFinal(profile === 'trickster' ? 1.5 : 1);
    const [lo, hi] = this.tune.waypoints;
    const n = lo + rng(hi - lo + 1);
    for (let i = 0; i < n; i++) this.waypoints.push(this.randomCell());
  }

  private r01() {
    return this.rng(10_000) / 10_000;
  }

  private chance(p: number) {
    return this.r01() < p;
  }

  private randomCell(): Cell {
    const home = toCell(this.view.self);
    const opts = [...reachable(home, this.view.board, Math.min(this.tune.homeRadius, 6)).keys()].map(parseKey);
    return opts.length ? opts[this.rng(opts.length)] : home;
  }

  /** Scores every reachable block from public info + profile; difficulty adds noise. */
  private chooseFinal(noiseMul: number): Cell {
    const home = toCell(this.view.self);
    const maxSteps = Math.max(1, Math.floor(((this.totalTicks * TICK_MS * this.view.speed) / 1000) * 0.7));
    const options = [...reachable(home, this.view.board, Math.min(maxSteps, this.tune.homeRadius)).entries()];
    const big = attackSize(this.view.attackType) > 1;
    // Never default to a block we must avoid (own target / announced shrink).
    let best: Cell = home;
    if (this.avoid.has(cellKey(home))) {
      const safe = [...reachable(home, this.view.board, 12).keys()].find((k) => !this.avoid.has(k));
      if (safe) best = parseKey(safe);
    }
    let bestScore = -Infinity;
    for (const [k, steps] of options) {
      if (this.avoid.has(k)) continue;
      const c = parseKey(k);
      const safety = Math.min(4, this.danger.get(k) ?? 0);
      if (safety === 0) continue; // announced shrink
      // Destroyers aim where people stood; big attacks punish clustering even more.
      const many = 1 + 0.3 * ((this.view.destroyers ?? 1) - 1);
      const crowd = this.view.others.reduce((a, o) => a + Math.max(0, 3 - manh(c, toCell(o.pos))) * (o.avoid ?? 1), 0) * (big ? 1.4 : 1) * many;
      let score = this.tune.safety * safety - this.tune.spread * crowd + this.tune.awayFromStart * Math.min(steps, 4);
      if (this.difficulty === 'hard' && steps === 0) score -= 1.2; // standing still is predictable
      if (this.profile === 'survivor' && safety < 2) score -= 3;
      score += (this.r01() - 0.5) * 4 * NOISE[this.difficulty] * noiseMul;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  next(s: MoveState, tick: number): MoveInput {
    this.seq++;
    const idle: MoveInput = { s: this.seq, x: 0, y: 0, r: false };
    if (s.fallen) return idle;
    const here = toCell([s.x, s.y]);
    const ticksLeft = this.totalTicks - tick;

    // Trickster: commits to its real spot only in the last seconds.
    if (this.profile === 'trickster' && !this.decoySwitched && ticksLeft < Math.ceil(2200 / TICK_MS)) {
      this.decoySwitched = true;
      this.finalGoal = this.chooseFinal(0.6);
      this.path = [];
      this.sprintTicks = 20;
    }
    const toFinal = shortestPath(here, this.finalGoal, this.view.board, 40) ?? [];
    const ticksNeeded = Math.ceil(((toFinal.length + 1) * 1000) / (this.view.speed * TICK_MS)) + Math.ceil(900 / TICK_MS);

    if (ticksLeft <= ticksNeeded) {
      const last = this.path[this.path.length - 1];
      if (!last || cellKey(last) !== cellKey(this.finalGoal)) this.path = toFinal;
      if (!this.path.length) return this.steer(s, this.finalGoal, false);
      return this.follow(s, ticksLeft < ticksNeeded - 4 && s.stamina > 0.3);
    }
    if (this.pause > 0) {
      this.pause--;
      return idle;
    }
    if (!this.path.length) {
      const wp = this.waypoints.shift();
      if (!wp) {
        // Nothing left to do: hang around on the final block.
        this.path = toFinal;
        if (!this.path.length) {
          this.pause = this.profile === 'camper' ? 40 : 6 + this.rng(20);
          return this.steer(s, this.finalGoal, false);
        }
      } else {
        this.path = shortestPath(here, wp, this.view.board, 30) ?? [];
      }
      if (this.path.length >= 3 && s.stamina > 1.2 && this.chance(this.tune.sprintChance)) this.sprintTicks = 8 + this.rng(20);
    }
    if (this.profile === 'unpredictable' && this.chance(0.02)) {
      this.path = [];
      this.pause = this.rng(15);
      this.waypoints.unshift(this.randomCell());
      return idle;
    }
    return this.follow(s, this.sprintTicks-- > 0);
  }

  private follow(s: MoveState, sprint: boolean): MoveInput {
    const target = this.path[0];
    if (!target) return { s: this.seq, x: 0, y: 0, r: false };
    if (Math.hypot(target[0] - s.x, target[1] - s.y) < 0.2) {
      this.path.shift();
      if (!this.path.length && this.chance(this.tune.pauseChance)) this.pause = 4 + this.rng(this.profile === 'camper' ? 40 : 18);
    }
    return this.steer(s, this.path[0] ?? target, sprint);
  }

  private steer(s: MoveState, goal: Cell, sprint: boolean): MoveInput {
    const dx = goal[0] - s.x;
    const dy = goal[1] - s.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.06) return { s: this.seq, x: 0, y: 0, r: false };
    // Ease in near the goal so momentum never carries the bot past the block.
    const k = Math.min(1, d / 0.3);
    return { s: this.seq, x: (dx / d) * k, y: (dy / d) * k, r: sprint && d > 0.6 };
  }
}

export class BotManager {
  constructor(private readonly rng: Rng) {}

  /**
   * Destroyer bots predict where players will END from public observations only:
   * where they stood (observation phase) and how far they were seen moving in earlier reveals.
   */
  pickTarget(
    view: BotView,
    attackType: AttackType,
    difficulty: BotDifficulty,
    /**
     * P15: `cap` = most blocks this attack may take (shared budget); `weightOf` = how much hitting a player is
     * worth (Team Betrayal: teammates negative; Infection: only survivors). Both from public info only.
     */
    opts: { cap?: number; weightOf?: (playerId: string) => number } = {},
  ): { anchor: Cell; rotation: number; cells: Cell[] } | null {
    const placements = validPlacements(attackType, view.board);
    if (!placements.length) return null;
    const danger = dangerDistance(view.board, view.shrink);
    const heat = new Map<string, number>();
    const cells = walkableCells(view.board);
    for (const o of view.others) {
      const seen = view.observedMoves.get(o.id) ?? [];
      const expected = seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : 1.5;
      const sigma = difficulty === 'hard' ? 1.0 : 1.6;
      let total = 0;
      const local = new Map<string, number>();
      for (const c of cells) {
        const k = cellKey(c);
        const d = Math.hypot(c[0] - o.pos[0], c[1] - o.pos[1]);
        // Players drift toward safer blocks; normal/hard bots model that, easy bots don't.
        const safe = difficulty === 'easy' ? 1 : 1 + 0.25 * Math.min(3, danger.get(k) ?? 0);
        const w = Math.exp(-((d - expected) ** 2) / (2 * sigma * sigma)) * safe;
        local.set(k, w);
        total += w;
      }
      const weight = opts.weightOf ? opts.weightOf(o.id) : 1;
      for (const [k, w] of local) heat.set(k, (heat.get(k) ?? 0) + (w / (total || 1)) * weight);
    }
    const cap = opts.cap ?? Infinity;
    // A capped attack keeps its hottest blocks.
    const capped = (cells: Cell[]) => (cells.length <= cap ? cells : [...cells].sort((a, b) => (heat.get(cellKey(b)) ?? 0) - (heat.get(cellKey(a)) ?? 0)).slice(0, cap));
    const selfKey = cellKey(toCell(view.self));
    const scored = placements.map((p) => {
      const cells = capped(p.cells);
      let score = cells.reduce((a, c) => a + (heat.get(cellKey(c)) ?? 0), 0);
      if (cells.some((c) => cellKey(c) === selfKey)) score *= 0.85;
      return { p: { ...p, cells }, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const pool = difficulty === 'hard' ? 1 : difficulty === 'normal' ? Math.min(4, scored.length) : Math.max(1, Math.ceil(scored.length * 0.5));
    const pick = scored[this.rng(pool)].p;
    return { anchor: pick.anchor, rotation: pick.rotation, cells: pick.cells };
  }

  brain(view: BotView, avoid: readonly Cell[], moveSeconds: number, profile: BotProfile, difficulty: BotDifficulty): BotBrain {
    return new BotBrain(this.rng, view, avoid, Math.floor((moveSeconds * 1000) / TICK_MS), profile, difficulty);
  }
}
