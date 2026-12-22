import { describe, expect, it } from 'vitest';
import { GameEngine } from './engine/GameEngine';
import { VirtualClock, fnv1a, seededRng } from './sim';
import type { AttackMode } from './attacks';

/**
 * P15.3 Classic regression: seeded bot-only matches on the real engine. The trace holds everything that
 * decides a match (destroyer of every round, attack type, chosen blocks, auto target, eliminations, falls,
 * brawls, kill attribution, rankings, duration) — presentation (effects, looks, kill-effect ids) is left out.
 * The expected fingerprints were recorded on the P14 release (11cf7ec) BEFORE the Game Mode architecture; any
 * change means Classic plays differently and must be explained, not re-recorded.
 */
function trace(players: number, attackMode: AttackMode, seed: number, extra: Record<string, unknown> = {}): string {
  const clock = new VirtualClock();
  const engine = new GameEngine({
    code: 'REG',
    settings: { attackMode, gridSize: 'auto', map: 'grass', botDifficulty: 'normal', suddenDeath: true, moveSeconds: 0, ...extra },
    scheduler: clock,
    rng: seededRng(seed),
    output: { toAll: () => {}, toPlayer: () => {}, toPlayerMove: () => {} },
  });
  for (let i = 0; i < players; i++) engine.addMember(`bot-${i}`, `BOT ${i}`, true);
  engine.startMatch(null);
  clock.runUntil(() => engine.phase === 'GAME_OVER', 3_600_000);
  const go = engine.gameOver!;
  return JSON.stringify({
    winner: go.winnerId,
    draw: go.draw,
    rounds: go.rounds,
    ms: go.durationMs,
    destroyers: go.destroyerHistory.map((h) => [h.round, h.playerId, h.attackType, h.targets, h.autoTarget, h.eliminated ?? []]),
    history: engine.history.map((r) => [r.round, r.attackType, r.suddenDeath, r.eliminated, r.fellDuringMove, r.blocksDestroyed]),
    brawls: (go.brawls ?? []).map((b) => [b.final, b.cell, b.fighters, b.winnerId, b.reason, b.eliminated]),
    kills: (go.kills ?? []).map((k) => [k.round, k.victimId, k.killerId, k.reason]),
    final: go.final ? [go.final.winnerId, go.final.reason, go.final.presses] : null,
    rankings: go.rankings.map((r) => [r.playerId, r.place, r.stats]),
  });
}

export const CLASSIC_CASES: [players: number, mode: AttackMode, seed: number][] = [
  [2, 'classic', 1],
  [3, 'classic', 2],
  [4, 'classic', 3],
  [6, 'classic', 4],
  [8, 'classic', 5],
  [10, 'classic', 6],
  [2, 'mixed', 7],
  [5, 'mixed', 8],
  [7, 'mixed', 9],
  [10, 'mixed', 10],
];

export const classicFingerprint = (extra: Record<string, unknown> = {}) => CLASSIC_CASES.map(([p, m, s]) => fnv1a(trace(p, m, s, extra))).join(' ');

describe('P15.3 Classic regression (seeded bot matches)', () => {
  it('plays exactly like the P14 release', () => {
    expect(classicFingerprint()).toBe('c5257d71 e5b46c58 1cf7150e b44d7cd9 aa1bf7f7 090f2b03 dce3facb 99908f4b 4c96d089 efd11ec1');
  });
});
