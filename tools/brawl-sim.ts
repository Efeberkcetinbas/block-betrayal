/**
 * Block Brawl simulator: runs the real shared `Brawl` model (no engine, virtual time) for 2–10 fighters with
 * simulated press rates, to check duration, draw rate, how often the fastest presser wins and how eliminations
 * are decided. Usage: npx tsx tools/brawl-sim.ts [--runs 2000] [--out docs/perf/brawl-sim.md]
 *
 * NOTE: simulated pressers are not people (fixed average rate + noise). Guide for tuning only.
 */
import { writeFileSync } from 'node:fs';
import { Brawl, SHOWDOWN } from '../packages/shared/src/index';

let seed = 777;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rng = (max: number) => (max <= 1 ? 0 : Math.floor(rnd() * max));
const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};
const runs = Number(arg('runs', '2000'));
const out = arg('out', '');

type Profile = 'mixed' | 'equal';
/** mixed: each fighter 4–15 presses/s (uniform); equal: everybody 9/s. Per-window Poisson-ish noise either way. */
function simulate(n: number, final: boolean, profile: Profile) {
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  const rate = new Map(ids.map((id) => [id, profile === 'equal' ? 9 : 4 + rnd() * 11]));
  const b = new Brawl('s', [0, 0], ids, { final, rng });
  b.start(0);
  const seq = new Map<string, number>();
  let t = 0;
  while (!b.result && t < 120_000) {
    t += b.windowMs;
    for (const f of b.active()) {
      const exp = (rate.get(f.id)! * b.windowMs) / 1000;
      // ±1 press noise around the expected count
      const k = Math.max(0, Math.round(exp + (rnd() - 0.5) * 2));
      for (let i = 0; i < k; i++) {
        const s = (seq.get(f.id) ?? 0) + 1;
        seq.set(f.id, s);
        b.press(f.id, s, t - b.windowMs + 1 + i);
      }
    }
    b.tick(t);
  }
  const fastest = [...rate.entries()].sort((x, y) => y[1] - x[1])[0][0];
  const order = [...rate.entries()].sort((x, y) => x[1] - y[1]).map(([id]) => id); // slowest first
  return {
    ms: t,
    draw: b.result?.winnerId === null,
    fastestWon: b.result?.winnerId === fastest,
    reasons: b.eliminations.map((e) => e.reason),
    end: b.result?.reason ?? 'none',
    // first eliminated = the slowest presser?
    slowestFirst: b.eliminations.length > 0 && b.eliminations[0].id === order[0],
  };
}

const rows: string[] = [];
for (const final of [true, false])
  for (const profile of ['mixed', 'equal'] as Profile[])
    for (const n of [2, 3, 4, 5, 6, 8, 10]) {
      const res = Array.from({ length: runs }, () => simulate(n, final, profile));
      const reasons = res.flatMap((r) => r.reasons);
      const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '—');
      const by = (k: string) => pct(reasons.filter((x) => x === k).length, reasons.length);
      const avgS = res.reduce((a, r) => a + r.ms, 0) / res.length / 1000;
      const maxS = Math.max(...res.map((r) => r.ms)) / 1000;
      rows.push(
        `| ${final ? 'final' : 'local'} | ${profile} | ${n} | ${avgS.toFixed(1)} s | ${maxS.toFixed(1)} s | ${pct(res.filter((r) => r.draw).length, runs)} | ${profile === 'mixed' ? pct(res.filter((r) => r.fastestWon).length, runs) : '—'} | ${n > 2 && profile === 'mixed' ? pct(res.filter((r) => r.slowestFirst).length, runs) : '—'} | ${by('push')} | ${by('weakest')} | ${by('tiebreak')} | ${by('random')} | ${by('time')} |`,
      );
    }

const report = `# Block Brawl simulation (shared \`Brawl\` model, simulated pressers)

\`npx tsx tools/brawl-sim.ts --runs ${runs}\` — ${runs} brawls per row, virtual time, 200 ms windows, cap ${SHOWDOWN.maxPressRate}/s.
Pressers: **mixed** = each fighter a fixed 4–15 presses/s (uniform), **equal** = everyone 9/s; ±1 press noise per window.

> Simulated pressers are not people. These numbers check that the rules terminate in time, that the faster presser
> usually wins and that ties resolve as specified; they say nothing about how it feels.

| Brawl | Pressers | Fighters | Avg length | Max length | Draws | Fastest presser wins | Slowest out first | KO: pushed off | KO: weakest | KO: tie-break | KO: server draw | KO: time-out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}
`;
if (out) writeFileSync(out, report);
process.stdout.write(report);
