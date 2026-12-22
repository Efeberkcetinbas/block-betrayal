/**
 * P15.10 Tournament scoring (server only; pure, so tests can check every tie rule).
 *
 * Points per match come from the place: GameBalanceConfig.modes.tournament.points (1st 15 … 10th 1). Players who
 * share a place (eliminated together, a drawn match) get the AVERAGE of the points of the places they cover, so
 * a tie never creates or destroys points. Final order: points → match wins → 2nd places → 3rd … → co-champions.
 */
import { GameBalanceConfig } from "./balance";
import type { ModeId } from "./modes";

export interface TournamentScore {
  playerId: string;
  name: string;
  color: string;
  points: number;
  /** places[i] = how often this player finished (i + 1)-th. */
  places: number[];
  matches: number;
  /** Left the room: keeps the points, plays no more matches. */
  left: boolean;
}

export interface TournamentStanding extends TournamentScore {
  rank: number;
}

export interface TournamentState {
  /** Mode of every match, decided when the tournament starts. */
  schedule: ModeId[];
  /** Index of the current (or last finished) match. */
  index: number;
  /** Players of the tournament (fixed at its start; later joiners watch). */
  roster: string[];
  standings: TournamentStanding[];
  /** Server time the next match starts by itself (between matches), else null. */
  nextAt: number | null;
  done: boolean;
  /** Unique id of this tournament (reward dedupe of the final bonus). */
  key: string;
}

const POINTS = GameBalanceConfig.modes.tournament.points;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Points for each player of one match from their places (1 = best; equal numbers = shared place). */
export function matchPoints(
  places: readonly { playerId: string; place: number }[],
): Map<string, number> {
  const out = new Map<string, number>();
  const sorted = [...places].sort((a, b) => a.place - b.place);
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].place === sorted[i].place)
      j++;
    // Places i … j (0-based positions) are shared.
    let sum = 0;
    for (let k = i; k <= j; k++) sum += POINTS[k] ?? 0;
    const each = round2(sum / (j - i + 1));
    for (let k = i; k <= j; k++) out.set(sorted[k].playerId, each);
    i = j + 1;
  }
  return out;
}

/** Adds one finished match to the scores (players not in `places` are untouched). */
export function addMatch(
  scores: Map<string, TournamentScore>,
  places: readonly { playerId: string; place: number }[],
) {
  const pts = matchPoints(places);
  // Position index for the place counters: a shared place counts as the best place it covers.
  for (const p of places) {
    const s = scores.get(p.playerId);
    if (!s) continue;
    s.points = round2(s.points + (pts.get(p.playerId) ?? 0));
    s.matches++;
    const idx = Math.max(0, p.place - 1);
    while (s.places.length <= idx) s.places.push(0);
    s.places[idx]++;
  }
}

/** Lexicographic tie-break key: points, then 1st places, 2nd places, … (higher is better). */
function cmp(a: TournamentScore, b: TournamentScore): number {
  if (a.points !== b.points) return b.points - a.points;
  const n = Math.max(a.places.length, b.places.length);
  for (let i = 0; i < n; i++) {
    const d = (b.places[i] ?? 0) - (a.places[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Ranked standings; players equal on every criterion share a rank (rank 1 shared = co-champions). */
export function rankStandings(
  scores: Iterable<TournamentScore>,
): TournamentStanding[] {
  const list = [...scores].sort(
    (a, b) => cmp(a, b) || (a.playerId < b.playerId ? -1 : 1),
  );
  const out: TournamentStanding[] = [];
  list.forEach((s, i) => {
    const rank = i > 0 && cmp(list[i - 1], s) === 0 ? out[i - 1].rank : i + 1;
    out.push({ ...s, places: [...s.places], rank });
  });
  return out;
}

/** The mode of each match: the chosen modes in turn, or (random tournament) a random eligible mode each time. */
export function tournamentSchedule(
  length: number | "random",
  modes: readonly ModeId[],
  rng: (max: number) => number,
): ModeId[] {
  const n =
    length === "random"
      ? GameBalanceConfig.modes.tournament.randomLength
      : length;
  const pool = modes.length ? modes : (["classic"] as ModeId[]);
  return Array.from({ length: n }, (_, i) =>
    length === "random" ? pool[rng(pool.length)] : pool[i % pool.length],
  );
}
