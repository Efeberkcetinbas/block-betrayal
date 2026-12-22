import { GameBalanceConfig } from '../balance';
import type { Rng } from '../rules';

/** Server-only bookkeeping per player (never serialized, never sent to any client). */
export interface DestroyerRecord {
  /** Rounds this player was the destroyer in the current match. */
  total: number;
  /** Last round they were the destroyer (0 = never). */
  lastRound: number;
  /** Rounds played alive since they were last the destroyer. */
  wait: number;
  /** Consecutive rounds as the destroyer right now. */
  streak: number;
}

/**
 * Picks the secret destroyer. Weighted random, not a rotation:
 *   weight = min(maxWeight, 1 + roundsWithoutDestroyer × waitWeight)
 *   P(player) = weight / Σ weights of eligible living players
 * Everyone starts equal; players who have waited longer become MORE likely (never certain), and a
 * player who was the destroyer `maxConsecutive` rounds in a row is excluded from the next draw while
 * anyone else is alive. With a crypto RNG in production the result stays unpredictable.
 */
export class RoleManager {
  private records = new Map<string, DestroyerRecord>();

  constructor(private readonly rng: Rng) {}

  /** New match: every counter starts from zero. */
  reset() {
    this.records.clear();
  }

  private rec(id: string): DestroyerRecord {
    let r = this.records.get(id);
    if (!r) this.records.set(id, (r = { total: 0, lastRound: 0, wait: 0, streak: 0 }));
    return r;
  }

  weight(id: string): number {
    const cfg = GameBalanceConfig.roles;
    return Math.min(cfg.maxWeight, 1 + this.rec(id).wait * cfg.waitWeight);
  }

  /** Living players that may be drawn this round (the streak cap only applies when others exist). */
  eligible(aliveIds: readonly string[]): string[] {
    const sorted = [...aliveIds].sort();
    const open = sorted.filter((id) => this.rec(id).streak < GameBalanceConfig.roles.maxConsecutive);
    return open.length ? open : sorted;
  }

  /** One weighted draw from `pool` (integer draw over scaled weights — works with any `rng(max)`). */
  private draw(pool: readonly string[]): string {
    const scaled = pool.map((id) => Math.round(this.weight(id) * 1000));
    const total = scaled.reduce((a, b) => a + b, 0);
    let r = this.rng(total);
    let chosen = pool[pool.length - 1];
    for (let i = 0; i < pool.length; i++) {
      if (r < scaled[i]) {
        chosen = pool[i];
        break;
      }
      r -= scaled[i];
    }
    return chosen;
  }

  private record(aliveIds: readonly string[], chosen: readonly string[], round: number) {
    for (const id of aliveIds) {
      const rec = this.rec(id);
      if (chosen.includes(id)) {
        rec.total++;
        rec.lastRound = round;
        rec.wait = 0;
        rec.streak++;
      } else {
        rec.wait++;
        rec.streak = 0;
      }
    }
  }

  /** Draws the destroyer for `round` among the living players and updates the counters. */
  pickDestroyer(aliveIds: readonly string[], round = 0): string {
    if (!aliveIds.length) throw new Error('No living players');
    const chosen = this.draw(this.eligible(aliveIds));
    this.record(aliveIds, [chosen], round);
    return chosen;
  }

  /**
   * P15: several destroyers in one round — one weighted draw per pool, never the same player twice (Chaos: the
   * same pool k times; Team Betrayal: one pool per team; Infection: the infected). The streak cap and the waiting
   * weights work as for one destroyer; `counted` = the players whose counters advance this round.
   */
  pickMany(pools: readonly (readonly string[])[], counted: readonly string[], round = 0): string[] {
    const chosen: string[] = [];
    for (const pool of pools) {
      const open = pool.filter((id) => !chosen.includes(id));
      if (!open.length) continue;
      chosen.push(this.draw(this.eligible(open)));
    }
    if (chosen.length) this.record(counted, chosen, round);
    return chosen;
  }

  /** Read-only snapshot for tests / server-side tools. */
  snapshot(): ReadonlyMap<string, Readonly<DestroyerRecord>> {
    return new Map([...this.records].map(([k, v]) => [k, { ...v }]));
  }
}
