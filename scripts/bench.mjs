// Runs the opt-in P14 benchmark: `npm run bench -- <label>` → test-results/bench-<label>.json (Windows-friendly).
import { spawnSync } from 'node:child_process';
const label = process.argv[2] ?? 'run';
const r = spawnSync('npx', ['playwright', 'test', 'tests/e2e/bench.spec.ts', ...process.argv.slice(3)], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, BB_BENCH: '1', BB_BENCH_LABEL: label },
});
process.exit(r.status ?? 1);
