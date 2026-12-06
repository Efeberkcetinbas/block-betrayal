// Fails if the dev-only Polish Lab leaked into a production client build.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2] ?? 'apps/client/dist/assets';
const hits = readdirSync(dir)
  .filter((f) => f.endsWith('.js'))
  .filter((f) => /Polish Lab|polish-lab|lab-fx-/.test(readFileSync(join(dir, f), 'utf8')));
if (hits.length) {
  console.error(`Polish Lab found in production bundle: ${hits.join(', ')}`);
  process.exit(1);
}
console.log('OK: no Polish Lab code in the production bundle.');
