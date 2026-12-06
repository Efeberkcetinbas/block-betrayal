// Runs the opt-in client performance profile: `npm run profile -- <label>` (Windows-friendly).
import { spawnSync } from 'node:child_process';
const label = process.argv[2] ?? 'run';
const r = spawnSync('npx', ['playwright', 'test', 'tests/e2e/profile.spec.ts'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, BB_PROFILE: '1', BB_PROFILE_LABEL: label },
});
process.exit(r.status ?? 1);
