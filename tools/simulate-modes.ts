/**
 * P15.16 Game Mode balance simulator — bot-only matches on the real GameEngine (virtual clock, seeded RNG).
 *
 *   npx tsx tools/simulate-modes.ts --matches 250 --modes all --out docs/P15-SIMULATION.md --json docs/perf/p15-sim.json
 *   npx tsx tools/simulate-modes.ts --write-estimates      # also regenerates packages/shared/src/modeEstimates.ts
 *
 * Bots are not people: they move more cautiously, press at fixed rates and never bluff. These numbers catch
 * broken tempo (endless / instant matches), unfair seats or roles and runaway rewards — not whether it is fun.
 */
import { writeFileSync } from "node:fs";
import {
  GameBalanceConfig,
  MODES,
  MODE_IDS,
  botRoom,
  matchRewardLines,
  ECONOMY,
  type GameOverData,
  type ModeId,
  type RoomSettings,
} from "../packages/shared/src/index";

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};
const MATCHES = Number(arg("matches", "250"));
const modesArg = arg("modes", "all");
const MODES_RUN = (
  modesArg === "all"
    ? MODE_IDS.filter((m) => MODES[m].ready)
    : modesArg.split(",")
) as ModeId[];
const OUT = arg("out", "");
const JSON_OUT = arg("json", "");
const WRITE_EST = process.argv.includes("--write-estimates");

interface Row {
  mode: ModeId;
  players: number;
  label: string;
  durations: number[];
  rounds: number[];
  elims: number;
  roundCount: number;
  draws: number;
  firstRoundWipe: number;
  firstRoundHalf: number;
  destroyerCv: number[];
  redWins: number;
  blueWins: number;
  infectedWins: number;
  survivorWins: number;
  powerUsers: { used: number; usedWon: number; not: number; notWon: number };
  seatWins: number[];
  tourWinnerPts: number[];
  tourCo: number;
  coinsPerMin: number[];
  xpPerMin: number[];
  limitEnds: number;
}

const pct = (a: number, b: number) =>
  b ? `${((a / b) * 100).toFixed(1)}%` : "—";
const q = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
};
const avg = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
const mmss = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

function playersFor(
  mode: ModeId,
): { n: number; settings: Partial<RoomSettings>; label: string }[] {
  const m = MODES[mode];
  if (m.teams)
    return GameBalanceConfig.modes.team.sizes.map((s) => ({
      n: 2 * s,
      settings: { teamSize: s },
      label: `${s}v${s}`,
    }));
  if (mode === "tournament")
    return [3, 6, 10].map((n) => ({
      n,
      settings: {
        tournamentLength: 3,
        tournamentModes: [
          "classic",
          "chaos",
          "speed",
          "powerup",
          "madness",
          "brawl_royale",
        ].filter((x) => MODES[x as ModeId].ready) as ModeId[],
      },
      label: `${n} (3 matches)`,
    }));
  const list: number[] = [];
  for (let n = m.minPlayers; n <= m.maxPlayers; n++) list.push(n);
  return list.map((n) => ({ n, settings: {}, label: String(n) }));
}

function coefVar(xs: number[]) {
  const a = avg(xs);
  if (!a) return 0;
  return Math.sqrt(avg(xs.map((x) => (x - a) ** 2))) / a;
}

function rewardRate(go: GameOverData, ms: number, row: Row) {
  const mins = Math.max(0.25, ms / 60_000);
  for (const r of go.rankings) {
    const rl = matchRewardLines(go, r.playerId);
    if (!rl) continue;
    const coins = Math.min(
      ECONOMY.matchCoinCap,
      rl.lines.reduce((a, l) => a + l[1], 0),
    );
    const xp = Math.min(
      ECONOMY.matchXpCap,
      rl.lines.reduce((a, l) => a + l[2], 0),
    );
    row.coinsPerMin.push(coins / mins);
    row.xpPerMin.push(xp / mins);
  }
}

const rows: Row[] = [];
const t0 = Date.now();
let seed = 1;
for (const mode of MODES_RUN) {
  for (const { n, settings, label } of playersFor(mode)) {
    const row: Row = {
      mode,
      players: n,
      label,
      durations: [],
      rounds: [],
      elims: 0,
      roundCount: 0,
      draws: 0,
      firstRoundWipe: 0,
      firstRoundHalf: 0,
      destroyerCv: [],
      redWins: 0,
      blueWins: 0,
      infectedWins: 0,
      survivorWins: 0,
      powerUsers: { used: 0, usedWon: 0, not: 0, notWon: 0 },
      seatWins: Array(n).fill(0),
      tourWinnerPts: [],
      tourCo: 0,
      coinsPerMin: [],
      xpPerMin: [],
      limitEnds: 0,
    };
    const matches =
      mode === "tournament" ? Math.max(20, Math.floor(MATCHES / 5)) : MATCHES;
    for (let i = 0; i < matches; i++) {
      const room = botRoom(n, { mode, gridSize: "auto", ...settings }, seed++);
      const e = room.engine;
      const err = room.start();
      if (err) throw new Error(`${mode} ${n}: ${err}`);
      let firstElims: number | null = null;
      room.clock.runUntil(
        () => {
          if (firstElims === null && e.round >= 2 && e.history.length)
            firstElims =
              e.history[0].eliminated.length +
              e.history[0].fellDuringMove.length;
          // Tournament: run through every match until the final results.
          if (mode === "tournament")
            return !!(e.phase === "GAME_OVER" && e.gameOver?.tournament?.final);
          return e.phase === "GAME_OVER";
        },
        room.clock.t + 6 * 3_600_000,
      );
      const go = e.gameOver!;
      const tourMs = mode === "tournament" ? room.clock.t : go.durationMs;
      row.durations.push(tourMs / 1000);
      row.rounds.push(go.rounds);
      row.roundCount += e.history.length;
      row.elims += e.history.reduce(
        (a, h) => a + h.eliminated.length + h.fellDuringMove.length,
        0,
      );
      if (go.draw && !go.teams?.winner && !go.infection) row.draws++;
      if (go.teams && !go.teams.winner) row.draws++;
      if (firstElims !== null && mode !== "brawl_royale") {
        if (firstElims >= n - 1) row.firstRoundWipe++;
        if (firstElims >= Math.ceil(n / 2)) row.firstRoundHalf++;
      }
      if (go.rounds >= GameBalanceConfig.match.maxRounds) row.limitEnds++;
      row.destroyerCv.push(
        coefVar(go.rankings.map((r) => r.stats.timesDestroyer)),
      );
      if (go.teams?.winner === "red") row.redWins++;
      if (go.teams?.winner === "blue") row.blueWins++;
      if (go.infection?.winner === "infected") row.infectedWins++;
      if (go.infection?.winner === "survivors") row.survivorWins++;
      if (MODES[mode].powers)
        for (const r of go.rankings) {
          const used = (r.stats.powersUsed ?? 0) > 0;
          const won = go.winnerId === r.playerId;
          if (used)
            (row.powerUsers.used++, (row.powerUsers.usedWon += won ? 1 : 0));
          else (row.powerUsers.not++, (row.powerUsers.notWon += won ? 1 : 0));
        }
      if (mode === "brawl_royale" && go.winnerId) {
        const seat = go.brawls?.[0]?.fighters.indexOf(go.winnerId) ?? -1;
        if (seat >= 0) row.seatWins[seat]++;
      }
      if (mode === "tournament" && go.tournament) {
        const top = go.tournament.standings.filter((s) => s.rank === 1);
        row.tourWinnerPts.push(top[0]?.points ?? 0);
        if (top.length > 1) row.tourCo++;
      }
      rewardRate(
        go,
        mode === "tournament" ? go.durationMs : go.durationMs,
        row,
      );
    }
    rows.push(row);
    process.stdout.write(
      `${mode} ${label}: ${matches} matches, median ${mmss(q(row.durations, 0.5))}\n`,
    );
  }
}

const N = (r: Row) => r.durations.length;
const table = rows
  .map(
    (r) =>
      `| ${MODES[r.mode].text.en.name} | ${r.label} | ${N(r)} | ${mmss(avg(r.durations))} | ${mmss(q(r.durations, 0.5))} | ${mmss(q(r.durations, 0.25))}–${mmss(q(r.durations, 0.75))} | ${avg(r.rounds).toFixed(1)} | ${r.roundCount ? (r.elims / r.roundCount).toFixed(2) : "—"} | ${pct(r.draws, N(r))} | ${r.mode === "brawl_royale" ? "—" : pct(r.firstRoundHalf, N(r))} | ${r.mode === "brawl_royale" ? "—" : pct(r.firstRoundWipe, N(r))} | ${avg(r.destroyerCv).toFixed(2)} | ${avg(r.coinsPerMin).toFixed(0)} | ${avg(r.xpPerMin).toFixed(0)} |`,
  )
  .join("\n");
const teamRows = rows
  .filter((r) => MODES[r.mode].teams)
  .map(
    (r) =>
      `| ${r.label} | ${N(r)} | ${pct(r.redWins, N(r))} | ${pct(r.blueWins, N(r))} | ${pct(r.draws, N(r))} |`,
  )
  .join("\n");
const infRows = rows
  .filter((r) => r.mode === "infection")
  .map(
    (r) =>
      `| ${r.label} | ${N(r)} | ${pct(r.infectedWins, N(r))} | ${pct(r.survivorWins, N(r))} | ${avg(r.rounds).toFixed(1)} |`,
  )
  .join("\n");
const powRows = rows
  .filter((r) => MODES[r.mode].powers)
  .map(
    (r) =>
      `| ${r.label} | ${r.powerUsers.used + r.powerUsers.not} | ${pct(r.powerUsers.used, r.powerUsers.used + r.powerUsers.not)} | ${pct(r.powerUsers.usedWon, r.powerUsers.used)} | ${pct(r.powerUsers.notWon, r.powerUsers.not)} |`,
  )
  .join("\n");
const seatRows = rows
  .filter((r) => r.mode === "brawl_royale")
  .map(
    (r) =>
      `| ${r.label} | ${r.seatWins
        .map((w) =>
          pct(
            w,
            r.seatWins.reduce((a, b) => a + b, 0),
          ),
        )
        .join(" · ")} |`,
  )
  .join("\n");
const tourRows = rows
  .filter((r) => r.mode === "tournament")
  .map(
    (r) =>
      `| ${r.label} | ${N(r)} | ${mmss(avg(r.durations))} | ${avg(r.tourWinnerPts).toFixed(1)} | ${pct(r.tourCo, N(r))} |`,
  )
  .join("\n");

const report = `# P15 Game Modes — bot simulation

Generated by \`npx tsx tools/simulate-modes.ts\` on the real GameEngine (virtual clock, seeded RNG, bot difficulty
normal, map grass/auto size). ${rows.reduce((a, r) => a + N(r), 0)} simulated matches, wall time ${((Date.now() - t0) / 1000).toFixed(0)} s.

> **Bots are not people.** Bots move cautiously, never bluff, press at fixed rates and use powers by simple rules.
> These numbers find broken tempo, unfair seats / roles and runaway rewards. They are not play-tests.

## Tempo and fairness

| Mode | Players | Matches | Avg length | Median | P25–P75 | Avg rounds | Elims / round | Draws | ≥ half out in round 1 | Wipe-out in round 1 | Destroyer spread (CV) | Coins / min* | XP / min* |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${table}

\\* Before the practice multiplier and daily practice cap (online, 2+ humans). Average over all players of a match.
Destroyer spread: coefficient of variation of "times destroyer" between the players of a match (0 = perfectly even).

## Team Betrayal — team advantage

| Format | Matches | Red wins | Blue wins | Draws (both out) |
| --- | --- | --- | --- | --- |
${teamRows || "| — | | | | |"}

## Infection — side win rates

| Players | Matches | Infected win | Survivors win | Avg rounds |
| --- | --- | --- | --- | --- |
${infRows || "| — | | | | |"}

## Power-Up — power use and wins

| Players | Player-matches | Used a power | Win rate (used) | Win rate (didn't) |
| --- | --- | --- | --- | --- |
${powRows || "| — | | | | |"}

## Brawl Royale — wins by start seat (ring order)

| Players | Seat 1 · Seat 2 · … |
| --- | --- |
${seatRows || "| — | |"}

## Tournament (3 matches)

| Players | Tournaments | Avg total length | Champion's points | Co-champions |
| --- | --- | --- | --- | --- |
${tourRows || "| — | | | | |"}

## Configuration

\`\`\`json
${JSON.stringify(GameBalanceConfig.modes, null, 2)}
\`\`\`
`;
if (OUT) writeFileSync(OUT, report);
if (JSON_OUT)
  writeFileSync(
    JSON_OUT,
    JSON.stringify(
      rows.map((r) => ({
        mode: r.mode,
        players: r.label,
        matches: N(r),
        avgSec: avg(r.durations),
        medianSec: q(r.durations, 0.5),
        p25: q(r.durations, 0.25),
        p75: q(r.durations, 0.75),
        rounds: avg(r.rounds),
        draws: r.draws,
        firstRoundHalf: r.firstRoundHalf,
        firstRoundWipe: r.firstRoundWipe,
        red: r.redWins,
        blue: r.blueWins,
        infected: r.infectedWins,
        survivors: r.survivorWins,
        coinsPerMin: avg(r.coinsPerMin),
        xpPerMin: avg(r.xpPerMin),
      })),
      null,
      1,
    ),
  );
if (WRITE_EST) {
  const est: Record<
    string,
    { lo: number; hi: number; median: number; matches: number }
  > = {};
  for (const mode of MODES_RUN) {
    const all = rows.filter((r) => r.mode === mode).flatMap((r) => r.durations);
    if (!all.length) continue;
    est[mode] = {
      lo: Math.round(q(all, 0.25)),
      hi: Math.round(q(all, 0.75)),
      median: Math.round(q(all, 0.5)),
      matches: all.length,
    };
  }
  const file = `/**
 * Typical match length per mode, MEASURED by the bot simulator (\`npx tsx tools/simulate-modes.ts --write-estimates\`).
 * Generated file — do not edit by hand. Bots are not people: real matches can be shorter or longer.
 * \`lo\` / \`hi\` = 25th / 75th percentile of the match length (seconds) over all simulated player counts.
 */
import type { ModeId } from './modes';

export interface ModeEstimate {
  lo: number;
  hi: number;
  median: number;
  matches: number;
}

export const MODE_ESTIMATES: Partial<Record<ModeId, ModeEstimate>> = ${JSON.stringify(est, null, 2)};
`;
  writeFileSync(
    new URL("../packages/shared/src/modeEstimates.ts", import.meta.url),
    file,
  );
}
console.log(report.split("## Team")[0]);
