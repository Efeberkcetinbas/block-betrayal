/**
 * Balance simulator: plays full matches with bots only, on the real GameEngine, using a virtual
 * clock (no waiting). Usage:
 *   npm run simulate -- --matches 100 --players 2,4,6,8,10 --modes classic,mixed --difficulty normal --out docs/BALANCE-REPORT.md
 *
 * NOTE: bots are not humans. These numbers guide tuning; they do not replace play-testing.
 */
import { writeFileSync } from 'node:fs';
import {
  GameBalanceConfig,
  GameEngine,
  type AttackMode,
  type AttackType,
  type BotDifficulty,
  type PublicRoomState,
  type Scheduler,
  type TimerHandle,
} from '../packages/shared/src/index';

class VirtualClock implements Scheduler {
  t = 0;
  private q: { at: number; fn: () => void; id: number }[] = [];
  private n = 0;
  now = () => this.t;
  setTimeout = (fn: () => void, ms: number) => {
    const id = ++this.n;
    this.q.push({ at: this.t + ms, fn, id });
    return id as unknown as TimerHandle;
  };
  clearTimeout = (h: TimerHandle) => {
    this.q = this.q.filter((x) => x.id !== (h as unknown as number));
  };
  runUntil(done: () => boolean, maxMs: number) {
    while (!done() && this.t < maxMs) {
      this.q.sort((a, b) => a.at - b.at);
      const next = this.q.shift();
      if (!next) break;
      this.t = next.at;
      next.fn();
    }
  }
}

// mulberry32. (Until the Gameplay Refinement update this was an LCG used as `seed % max`, whose low
// bits are periodic — rng(2) strictly alternated — so simulated matches were strongly correlated.)
let seed = 12345;
const rng = (max: number) => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return max <= 1 ? 0 : Math.floor(u * max);
};

interface MatchResult {
  players: number;
  mode: AttackMode;
  durationSec: number;
  rounds: number;
  eliminations: number;
  noElimRounds: number;
  selfHits: number;
  fellOff: number;
  draw: boolean;
  suddenDeath: boolean;
  limitEnd: boolean;
  finalTwoSec: number | null;
  showdown: string | null;
  /** Block Brawl (Party Royale P1): local brawls, final brawl size, players knocked out in brawls. */
  localBrawls: number;
  finalSize: number | null;
  brawlElims: number;
  brawlDecidedBy: string[];
  byType: Partial<Record<AttackType, { rounds: number; hits: number }>>;
}

function playMatch(players: number, mode: AttackMode, difficulty: BotDifficulty): MatchResult {
  const clock = new VirtualClock();
  let last: PublicRoomState | null = null;
  let finalTwoAt: number | null = null;
  const engine = new GameEngine({
    code: 'SIM',
    settings: { attackMode: mode, gridSize: 'auto', map: 'grass', botDifficulty: difficulty, suddenDeath: true, moveSeconds: 0 },
    scheduler: clock,
    rng,
    output: {
      toAll: (s) => {
        last = s;
        if (finalTwoAt === null && s.phase === 'ROUND_RESULT' && s.aliveCount === 2) finalTwoAt = clock.t;
      },
      toPlayer: () => {},
      toPlayerMove: () => {},
    },
  });
  for (let i = 0; i < players; i++) engine.addMember(`bot-${i}`, `BOT ${i}`, true);
  engine.startMatch(null);
  clock.runUntil(() => engine.phase === 'GAME_OVER', 3_600_000);
  const go = engine.gameOver!;
  const h = engine.history;
  const byType: MatchResult['byType'] = {};
  h.forEach((r) => {
    const t = (byType[r.attackType] ??= { rounds: 0, hits: 0 });
    t.rounds++;
    if (r.eliminated.length) t.hits++;
  });
  const selfHits = go.rankings.reduce((a, r) => a + r.stats.selfHits, 0);
  const endAt = (engine.matchStartedAt ?? 0) + go.durationMs;
  void last;
  return {
    players,
    mode,
    durationSec: go.durationMs / 1000,
    rounds: go.rounds,
    eliminations: h.reduce((a, r) => a + new Set([...r.eliminated, ...r.fellDuringMove]).size, 0),
    noElimRounds: h.filter((r) => !r.eliminated.length && !r.fellDuringMove.length).length,
    selfHits,
    fellOff: h.reduce((a, r) => a + r.fellDuringMove.length, 0),
    draw: go.draw,
    suddenDeath: h.some((r) => r.suddenDeath),
    limitEnd: go.rounds >= GameBalanceConfig.match.maxRounds || go.durationMs >= GameBalanceConfig.match.maxMatchSeconds * 1000,
    finalTwoSec: finalTwoAt !== null ? (endAt - finalTwoAt) / 1000 : null,
    showdown: go.final?.reason ?? null,
    localBrawls: (go.brawls ?? []).filter((b) => !b.final).length,
    finalSize: go.brawls?.find((b) => b.final)?.fighters.length ?? null,
    brawlElims: (go.brawls ?? []).reduce((a, b) => a + b.eliminated.length, 0),
    brawlDecidedBy: (go.brawls ?? []).flatMap((b) => b.eliminated.map((e) => e.reason)),
    byType,
  };
}

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};
const matches = Number(arg('matches', '100'));
const playerCounts = arg('players', '2,3,4,6,8,10').split(',').map(Number);
const modes = arg('modes', 'classic,mixed').split(',') as AttackMode[];
const difficulty = arg('difficulty', 'normal') as BotDifficulty;
const out = arg('out', '');

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const rows: string[] = [];
const brawlRows: string[] = [];
const all: MatchResult[] = [];
const t0 = Date.now();
for (const mode of modes) {
  for (const p of playerCounts) {
    const res: MatchResult[] = [];
    for (let i = 0; i < matches; i++) res.push(playMatch(p, mode, difficulty));
    all.push(...res);
    const rounds = res.reduce((a, r) => a + r.rounds, 0);
    const elims = res.reduce((a, r) => a + r.eliminations, 0);
    const finals = res.map((r) => r.finalTwoSec).filter((x): x is number => x !== null);
    rows.push(
      `| ${mode} | ${p} | ${res.length} | ${fmt(avg(res.map((r) => r.durationSec)))} | ${avg(res.map((r) => r.rounds)).toFixed(1)} | ${(elims / rounds).toFixed(2)} | ${pct(res.reduce((a, r) => a + r.noElimRounds, 0), rounds)} | ${pct(res.reduce((a, r) => a + r.selfHits, 0), rounds)} | ${pct(res.reduce((a, r) => a + r.fellOff, 0), elims)} | ${finals.length ? fmt(avg(finals)) : '—'} | ${pct(res.filter((r) => r.suddenDeath).length, res.length)} | ${pct(res.filter((r) => r.draw).length, res.length)} | ${pct(res.filter((r) => r.limitEnd).length, res.length)} | ${pct(res.filter((r) => r.showdown).length, res.length)} | ${pct(res.filter((r) => r.showdown === 'draw').length, res.length)} |`,
    );
    const fs = res.map((r) => r.finalSize).filter((x): x is number => x !== null);
    const outs = res.flatMap((r) => r.brawlDecidedBy);
    const by = (k: string) => pct(outs.filter((x) => x === k).length, outs.length);
    brawlRows.push(
      `| ${mode} | ${p} | ${pct(res.filter((r) => r.localBrawls > 0).length, res.length)} | ${avg(res.map((r) => r.localBrawls)).toFixed(2)} | ${pct(fs.length, res.length)} | ${fs.length ? avg(fs).toFixed(2) : '—'} | ${fs.length ? Math.max(...fs) : '—'} | ${pct(res.reduce((a, r) => a + r.brawlElims, 0), res.reduce((a, r) => a + r.eliminations + r.brawlElims, 0))} | ${by('push')} | ${by('weakest')} | ${by('tiebreak')} | ${by('random')} | ${by('time')} |`,
    );
    process.stdout.write(`${mode} ${p}p done\n`);
  }
}
const typeAgg = new Map<AttackType, { rounds: number; hits: number }>();
for (const r of all)
  for (const [t, v] of Object.entries(r.byType) as [AttackType, { rounds: number; hits: number }][]) {
    const a = typeAgg.get(t) ?? { rounds: 0, hits: 0 };
    a.rounds += v.rounds;
    a.hits += v.hits;
    typeAgg.set(t, a);
  }

const report = `# Balance simulation report

Generated by \`npm run simulate\` — ${all.length} bot-only matches on the real GameEngine (virtual clock),
bot difficulty **${difficulty}**, dynamic round time, sudden death on. Wall time ${((Date.now() - t0) / 1000).toFixed(0)} s.

> Bots are not humans: they move more cautiously and more predictably than people. Use these numbers to
> catch broken tempo (endless or instant matches), not as a verdict on fun. Play-test with real players.

| Attack mode | Players | Matches | Avg match | Avg rounds | Elims / round | Rounds without elim | Destroyer self-hit / round | Falls off edge (of elims) | Final-two duration | Sudden death reached | Draws | Hit hard limit | Final Showdown | Showdown draws |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

## Block Brawl (Party Royale P1)

Local = players stranded together while others live elsewhere; final = everyone alive on one isolated block
(2 = the classic Final Showdown). Brawl knock-outs are counted on top of the round eliminations above.

| Attack mode | Players | Matches with a local brawl | Local brawls / match | Matches ending in a final brawl | Avg final size | Max final size | Eliminations decided in brawls | KO: pushed off | KO: weakest | KO: tie-break | KO: server draw | KO: time-out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${brawlRows.join('\n')}

## Attack type success (rounds where the attack eliminated ≥ 1 player)

| Attack | Rounds | Success rate |
| --- | --- | --- |
${[...typeAgg.entries()].map(([t, v]) => `| ${t} | ${v.rounds} | ${pct(v.hits, v.rounds)} |`).join('\n')}

## Configuration used

\`\`\`json
${JSON.stringify({ roundTime: GameBalanceConfig.roundTime, phases: GameBalanceConfig.phases, suddenDeath: GameBalanceConfig.suddenDeath, match: GameBalanceConfig.match, attacks: GameBalanceConfig.attacks }, null, 2)}
\`\`\`
`;
console.log(report);
if (out) writeFileSync(out, report);
