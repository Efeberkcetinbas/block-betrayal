import type { Rng } from '../rules';

/**
 * Picks the secret destroyer for a round. Uniformly random among living players,
 * independent of previous rounds (the same player may be picked again), so the
 * previous destroyer gives no information about the next one.
 */
export class RoleManager {
  constructor(private readonly rng: Rng) {}

  pickDestroyer(aliveIds: readonly string[]): string {
    if (!aliveIds.length) throw new Error('No living players');
    const sorted = [...aliveIds].sort();
    return sorted[this.rng(sorted.length)];
  }
}
