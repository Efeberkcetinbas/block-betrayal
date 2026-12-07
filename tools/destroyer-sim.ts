/**
 * Destroyer-selection statistics: the weighted algorithm (RoleManager) vs the previous uniform draw.
 * Deterministic (seeded LCG). Usage: npx tsx tools/destroyer-sim.ts [--rounds 100000] [--out docs/DESTROYER-SELECTION.md]
 */
import { writeFileSync } from 'node:fs';
import { RoleManager } from '../packages/shared/src/engine/RoleManager';
import { GameBalanceConfig } from '../packages/shared/src/balance';

const arg = (n: string, d: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const ROUNDS = Number(arg('rounds', '100000'));
const OUT = arg('out', '');
const SESSION = 20; // rounds per "match" for the per-match fairness numbers
const COUNTS = [2, 3, 4, 5, 6, 8, 10];

/** mulberry32 — good-quality seeded PRNG (an LCG's low bits are periodic and skewed these stats). */
const makeRng = (seed: number) => {
  let a = seed >>> 0;
  return (max: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return max <= 1 ? 0 : Math.floor(u * max);
  };
};

interface Picker {
  reset(): void;
  pick(alive: string[], round: number): string;
}
const weighted = (seed: number): Picker => {
  const rm = new RoleManager(makeRng(seed));
  return { reset: () => rm.reset(), pick: (a, r) => rm.pickDestroyer(a, r) };
};
const uniform = (seed: number): Picker => {
  const rng = makeRng(seed);
  return { reset() {}, pick: (a) => [...a].sort()[rng(a.length)] };
};

interface Stats {
  n: number;
  selections: number;
  sharePct: { min: number; max: number };
  maxStreak: number;
  repeatPct: number;
  avgWait: number;
  p95Wait: number;
  maxWait: number;
  sessionSd: number;
  zeroInSessionPct: number;
  streakHist: Record<number, number>;
}

function run(make: (s: number) => Picker, n: number, eliminate: boolean): Stats {
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  const p = make(1000 + n * 17 + (eliminate ? 7 : 0));
  const elimRng = makeRng(99 + n);
  const total = new Map(ids.map((id) => [id, 0]));
  const lastPick = new Map<string, number>();
  const waits: number[] = [];
  let maxStreak = 0;
  let repeats = 0;
  const streakHist: Record<number, number> = {};
  const sessionCounts: number[] = [];
  let zeroInSession = 0;
  let sessionPlayers = 0;
  let selections = 0;
  let prev = '';
  let streak = 0;
  let round = 0;
  while (selections < ROUNDS) {
    // One match: SESSION rounds (or until one player left when eliminating).
    p.reset();
    let alive = [...ids];
    const inSession = new Map(ids.map((id) => [id, 0]));
    const aliveAge = new Map(ids.map((id) => [id, 0]));
    prev = '';
    streak = 0;
    for (let r = 1; r <= SESSION && alive.length > 1 && selections < ROUNDS; r++) {
      round++;
      const d = p.pick(alive, r);
      selections++;
      total.set(d, total.get(d)! + 1);
      inSession.set(d, inSession.get(d)! + 1);
      if (lastPick.has(d)) waits.push(round - lastPick.get(d)! - 1);
      lastPick.set(d, round);
      for (const id of alive) aliveAge.set(id, aliveAge.get(id)! + 1);
      if (d === prev) {
        streak++;
        repeats++;
      } else {
        if (prev) streakHist[streak] = (streakHist[streak] ?? 0) + 1;
        streak = 1;
      }
      maxStreak = Math.max(maxStreak, streak);
      prev = d;
      if (eliminate) {
        // Random eliminations (8 % per player per round), never below 2 survivors.
        alive = alive.filter((id) => alive.length <= 2 || elimRng(1000) >= 80);
        if (alive.length < 2) alive = alive.length ? alive : [d];
        if (!alive.includes(prev)) prev = '';
      }
    }
    if (prev) streakHist[streak] = (streakHist[streak] ?? 0) + 1;
    if (!eliminate) {
      for (const id of ids) {
        sessionCounts.push(inSession.get(id)!);
        sessionPlayers++;
        if (inSession.get(id) === 0) zeroInSession++;
      }
    }
    for (const id of ids) lastPick.delete(id); // waits are measured within a match
  }
  const shares = ids.map((id) => (total.get(id)! / selections) * 100);
  const mean = sessionCounts.reduce((a, b) => a + b, 0) / Math.max(1, sessionCounts.length);
  const sd = Math.sqrt(sessionCounts.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, sessionCounts.length));
  const sortedW = [...waits].sort((a, b) => a - b);
  return {
    n,
    selections,
    sharePct: { min: Math.min(...shares), max: Math.max(...shares) },
    maxStreak,
    repeatPct: (repeats / selections) * 100,
    avgWait: waits.reduce((a, b) => a + b, 0) / Math.max(1, waits.length),
    p95Wait: sortedW[Math.floor(sortedW.length * 0.95)] ?? 0,
    maxWait: sortedW[sortedW.length - 1] ?? 0,
    sessionSd: sd,
    zeroInSessionPct: sessionPlayers ? (zeroInSession / sessionPlayers) * 100 : 0,
    streakHist,
  };
}

const f = (x: number, d = 1) => x.toFixed(d);
const lines: string[] = [];
lines.push('# Destroyer selection — weighted random vs uniform');
lines.push('');
lines.push(`Generated by \`npx tsx tools/destroyer-sim.ts\` · ${ROUNDS.toLocaleString('en')} selections per row · deterministic seeds.`);
lines.push(`Weighted rule: weight = min(${GameBalanceConfig.roles.maxWeight}, 1 + roundsWithoutDestroyer × ${GameBalanceConfig.roles.waitWeight}); P = weight / Σ eligible weights; max ${GameBalanceConfig.roles.maxConsecutive} rounds in a row.`);
lines.push('Per-match numbers use 20-round matches without eliminations ("Rounds without being destroyer" = waits between two turns inside a match).');
lines.push('');
for (const eliminate of [false, true]) {
  lines.push(eliminate ? '## With random eliminations (8 % per player per round, ≥ 2 survivors)' : '## Fixed group (no eliminations)');
  lines.push('');
  lines.push('| Players | Algorithm | Share per player (min–max) | Ideal | Max in a row | Same player next round | Avg wait | p95 wait | Longest wait |' + (eliminate ? '' : ' Per-match count σ | Never destroyer in a 20-round match |'));
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |' + (eliminate ? '' : ' --- | --- |'));
  for (const n of COUNTS) {
    for (const [name, make] of [
      ['uniform (old)', uniform],
      ['weighted (new)', weighted],
    ] as const) {
      const s = run(make, n, eliminate);
      const base = `| ${n} | ${name} | ${f(s.sharePct.min)}–${f(s.sharePct.max)} % | ${eliminate ? '—' : `${f(100 / n)} %`} | ${s.maxStreak} | ${f(s.repeatPct)} % | ${f(s.avgWait, 2)} | ${s.p95Wait} | ${s.maxWait} |`;
      lines.push(eliminate ? base : `${base} ${f(s.sessionSd, 2)} | ${f(s.zeroInSessionPct, 2)} % |`);
      if (name === 'weighted (new)' && s.maxStreak > GameBalanceConfig.roles.maxConsecutive && n > 1) throw new Error(`streak cap violated for n=${n}`);
    }
  }
  lines.push('');
}
lines.push('Reading: the long-run share stays equal; 3+ rounds in a row disappear (old: up to 16–17 with 2–4 players);');
lines.push('"same player next round" drops to roughly a third–half of the uniform value; p95 waits are equal or shorter;');
lines.push('the per-match spread (σ) and the share of players who were never the destroyer in a 20-round match go down.');
lines.push('Average waits look LONGER only because the uniform draw has many 0-round waits (immediate repeats).');
lines.push('Every draw stays random: a player who just was the destroyer can still be picked once more, and the');
lines.push('longest-waiting player is never certain. Longest waits (≈18) are capped by the 20-round match length.');
const md = lines.join('\n') + '\n';
if (OUT) writeFileSync(OUT, md);
console.log(md);
