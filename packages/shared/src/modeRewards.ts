/**
 * P15.13 Match reward lines for every mode (pure; used by the client's demo economy and by the simulator).
 * Classic gives exactly the lines it always gave. Other modes:
 *  - "won" follows the mode: my team won (Team Betrayal), my side won and I earned it (Infection — players who fell
 *    on their own don't share the infected win), the series (Brawl Royale);
 *  - coins and XP are scaled by the mode's reward multiplier AND by how long the match really lasted
 *    (min(1, seconds / fullRewardSec)), so short modes can't out-earn the others per minute of play;
 *  - friendly-fire eliminations and infection respawns never earn anything (stats are already filtered by the server);
 *  - a tournament's final bonus is a separate, once-per-tournament line (its own key).
 */
import { ECONOMY } from './cosmetics/economy';
import { MODES } from './modes';
import type { GameOverData } from './types';

export interface RewardLines {
  won: boolean;
  /** [label, coins, xp] before caps / practice multipliers. */
  lines: [string, number, number][];
  /** Multiplier already applied to the lines (1 in Classic). */
  scale: number;
  complete: boolean;
  localBrawlWins: number;
  finalWin: boolean;
}

/** Did `meId` win this match (mode-aware)? */
export function wonMatch(go: GameOverData, meId: string): boolean {
  if (go.teams) {
    const t = go.teams.winner;
    return !!t && go.teams.members[t].includes(meId);
  }
  if (go.infection) {
    const me = go.infection.converts.find((c) => c.id === meId);
    if (go.infection.winner === 'survivors') return go.infection.survivors.includes(meId);
    return go.infection.infected.includes(meId) && me?.how !== 'self';
  }
  return go.winnerId === meId;
}

export function matchRewardLines(go: GameOverData, meId: string): RewardLines | null {
  const me = go.rankings.find((x) => x.playerId === meId);
  if (!me) return null;
  const won = wonMatch(go, meId);
  const st = me.stats;
  const brawls = go.brawls ?? [];
  const mode = go.mode ?? 'classic';
  const isBrawlRoyale = mode === 'brawl_royale';
  // Brawl Royale: every bout is a "final" brawl; its wins are counted as series wins, not local brawls.
  const localBrawlWins = isBrawlRoyale ? 0 : brawls.filter((b) => !b.final && b.winnerId === meId).length;
  const finalWin = isBrawlRoyale ? won : brawls.some((b) => b.final && b.winnerId === meId);
  const complete = go.durationMs >= (isBrawlRoyale ? 15_000 : ECONOMY.minMatchMs) && (isBrawlRoyale || go.rounds >= ECONOMY.minRounds);
  const R = ECONOMY.rewards;
  const X = ECONOMY.xp;
  const lines: [string, number, number][] = [
    ['matchComplete', complete ? R.matchComplete : 0, complete ? X.matchComplete : 0],
    ['roundsSurvived', st.roundsSurvived * R.roundSurvived, st.roundsSurvived * X.roundSurvived],
    ['eliminations', st.eliminationsCaused * R.elimination, st.eliminationsCaused * X.elimination],
    ['brawlWins', localBrawlWins * R.localBrawlWin, localBrawlWins * X.localBrawlWin],
    ['finalWin', 0, finalWin ? X.finalWin : 0],
    ['matchWin', won ? R.matchWin : 0, won ? X.matchWin : 0],
  ];
  if (mode === 'classic' && !go.mode) return { won, lines, scale: 1, complete, localBrawlWins, finalWin };
  const def = MODES[mode] ?? MODES.classic;
  const scale = Math.round(def.rewards.mul * Math.min(1, go.durationMs / 1000 / def.rewards.fullRewardSec) * 1000) / 1000;
  return {
    won,
    lines: lines.map(([l, c, x]) => [l, Math.floor(c * scale), Math.floor(x * scale)]),
    scale,
    complete,
    localBrawlWins,
    finalWin,
  };
}

/** Tournament final bonus (once per tournament key): by final rank, shared ranks get the same bonus. */
export function tournamentBonus(go: GameOverData, meId: string): { coins: number; xp: number; rank: number } | null {
  const t = go.tournament;
  if (!t?.final) return null;
  const me = t.standings.find((s) => s.playerId === meId);
  if (!me) return null;
  const table = [
    [300, 400],
    [180, 250],
    [120, 160],
  ];
  // Proportional to the tournament's length (a 10-match tournament = the full table), so short tournaments are not a
  // faster way to earn than the matches themselves.
  const share = Math.min(1, Math.max(1, t.total) / 10);
  const [coins, xp] = (table[me.rank - 1] ?? [60, 80]).map((v) => Math.round(v * share));
  return { coins, xp, rank: me.rank };
}
