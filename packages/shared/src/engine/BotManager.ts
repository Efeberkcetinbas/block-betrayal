import {
  cellKey,
  parseKey,
  reachable,
  shortestPath,
  type BoardInfo,
  type Rng,
} from '../rules';
import type { Cell, PublicRoomState, Role } from '../types';

/**
 * Everything a bot is allowed to know. Built exclusively from the PUBLIC room state
 * (the same thing every human client receives) plus the bot's own role. Bots never
 * see other players' plans or the destroyer's identity.
 */
export interface BotView {
  selfId: string;
  role: Role;
  board: BoardInfo;
  maxMoves: number;
  maxTargets: number;
  /** Last publicly known positions of living players. */
  others: Cell[];
  self: Cell;
}

export function botViewFromPublic(state: PublicRoomState, selfId: string, role: Role): BotView | null {
  const me = state.players.find((p) => p.id === selfId);
  if (!me || !me.position || !me.alive) return null;
  return {
    selfId,
    role,
    board: { size: state.gridSize, holes: new Set(state.holes) },
    maxMoves: state.settings.maxMoves,
    maxTargets: state.targetsThisRound,
    self: me.position,
    others: state.players.filter((p) => p.alive && p.inMatch && p.id !== selfId && p.position).map((p) => p.position!),
  };
}

export interface BotPlan {
  path: Cell[];
  targets: Cell[];
}

export class BotManager {
  constructor(private readonly rng: Rng) {}

  plan(view: BotView): BotPlan {
    const targets = view.role === 'destroyer' ? this.pickTargets(view) : [];
    const path = this.pickPath(view, targets);
    return { path, targets };
  }

  private pickPath(view: BotView, avoid: Cell[]): Cell[] {
    const dist = reachable(view.self, view.board, view.maxMoves);
    const avoidSet = new Set(avoid.map(cellKey));
    const options = [...dist.entries()].filter(([k]) => !avoidSet.has(k));
    if (!options.length) return [];
    // Weighted random: prefer moving a little, avoid crowd hot-spots (where a destroyer would aim).
    const weights = options.map(([k, d]) => {
      const c = parseKey(k);
      const crowd = view.others.filter((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) <= 1).length;
      return Math.max(0.15, 1 + (d > 0 ? 0.6 : 0) - crowd * 0.35);
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = (this.rng(10_000) / 10_000) * total;
    let pick = options[0][0];
    for (let i = 0; i < options.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        pick = options[i][0];
        break;
      }
    }
    const to = parseKey(pick);
    const path = shortestPath(view.self, to, view.board, view.maxMoves) ?? [];
    // Wander: sometimes take a detour step if moves remain (harder to read).
    return path;
  }

  private pickTargets(view: BotView): Cell[] {
    // Score each block by how likely other players can end there (public info only).
    const scores = new Map<string, number>();
    for (const o of view.others) {
      const r = reachable(o, view.board, view.maxMoves);
      for (const [k, d] of r) scores.set(k, (scores.get(k) ?? 0) + (1 / r.size) * (d === 0 ? 1.6 : 1));
    }
    let ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => parseKey(k));
    if (!ranked.length) {
      ranked = [];
      for (let y = 0; y < view.board.size; y++)
        for (let x = 0; x < view.board.size; x++) if (!view.board.holes.has(`${x},${y}`)) ranked.push([x, y]);
    }
    const out: Cell[] = [];
    const top = ranked.slice(0, Math.max(3, Math.ceil(ranked.length * 0.25)));
    while (out.length < view.maxTargets && top.length) {
      const i = this.rng(top.length);
      out.push(top.splice(i, 1)[0]);
    }
    return out;
  }
}
