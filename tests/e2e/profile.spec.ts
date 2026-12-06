import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { newPlayer, waitMovement } from './helpers';

/**
 * Client performance PROFILE (opt-in: `npm run profile`). Measures in an offline practice match:
 *  A) steady secret movement (10 players), B) a full reveal/collapse round, C) three matches in a row
 *  (resource leaks). Headless Chromium renders WebGL on the CPU (SwiftShader), so absolute FPS is far
 *  below a real GPU; the numbers are for before/after comparison on the same machine.
 */
const LABEL = process.env.BB_PROFILE_LABEL ?? 'run';
const enabled = !!process.env.BB_PROFILE;

type Perf = Record<string, number | null>;
const snap = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __bbPerf: Record<string, number | null> }).__bbPerf }));
const resetWindow = (page: Page) => page.evaluate(() => (window as unknown as { __bbPerfReset: () => void }).__bbPerfReset());
const phase = (page: Page) => page.getByTestId('phase').textContent().catch(() => null);

async function practice(page: Page, bots: number, quality: string) {
  await page.addInitScript((q) => {
    const raw = JSON.parse(localStorage.getItem('block-betrayal-settings') ?? '{"state":{}}');
    raw.state = { ...raw.state, quality: q, shadows: null, showFps: false };
    localStorage.setItem('block-betrayal-settings', JSON.stringify(raw));
  }, quality);
  await page.reload();
  await page.getByTestId('btn-practice').click();
  await page.getByTestId('practice-bots').fill(String(bots));
  await page.getByTestId('practice-start').click();
}

test.describe('performance profile', () => {
  test.skip(!enabled, 'set BB_PROFILE=1 (npm run profile)');
  test.setTimeout(900_000);

  for (const quality of ['low', 'medium', 'high']) {
    test(`profile ${quality}`, async ({ browser }) => {
      const out: Record<string, unknown> = { label: LABEL, quality, viewport: '1280x720', renderer: 'SwiftShader (CPU)' };
      const p = await newPlayer(browser, 'Prof', { viewport: { width: 1280, height: 720 } });
      await practice(p.page, 9, quality);

      // A) steady movement
      await waitMovement(p);
      await p.page.waitForTimeout(400);
      await resetWindow(p.page);
      await p.page.waitForTimeout(3000);
      out.movement = await snap(p.page);

      // B) reveal → collapse → result: worst frame + shader programs compiled on the way
      const before = (await snap(p.page)) as Perf;
      await expect(p.page.getByTestId('phase')).not.toHaveText(/Move in secret|Gizlice/, { timeout: 30_000 });
      await resetWindow(p.page);
      const samples: Perf[] = [];
      for (let i = 0; i < 30; i++) {
        await p.page.waitForTimeout(150);
        samples.push((await snap(p.page)) as Perf);
        if (await p.page.getByTestId('round-result').isVisible().catch(() => false)) break;
      }
      const after = samples[samples.length - 1];
      out.revealRound = {
        frameMaxMs: Math.max(...samples.map((s) => Number(s.frameMaxMs ?? 0))),
        frameP95Ms: Math.max(...samples.map((s) => Number(s.frameP95Ms ?? 0))),
        fpsMin: Math.min(...samples.map((s) => Number(s.fps ?? 0)).filter((x) => x > 0)),
        drawCallsMax: Math.max(...samples.map((s) => Number(s.drawCalls ?? 0))),
        programsBefore: before.programs,
        programsAfter: after.programs,
        effectsMax: Math.max(...samples.map((s) => Number(s.effects ?? 0))),
        particlesMax: Math.max(...samples.map((s) => Number(s.particles ?? 0))),
      };
      await p.close();
      if (quality === 'medium') {
        // C) three matches back to back with 4 bots: GPU resources and heap must not grow without bound
        const q = await newPlayer(browser, 'Leak', { viewport: { width: 960, height: 600 } });
        await practice(q.page, 4, quality);
        const perMatch: Perf[] = [];
        for (let m = 0; m < 3; m++) {
          await expect(q.page.getByTestId('game-over')).toBeVisible({ timeout: 420_000 });
          await q.page.waitForTimeout(1500);
          await q.page.evaluate(() => (globalThis as unknown as { gc?: () => void }).gc?.());
          perMatch.push((await snap(q.page)) as Perf);
          if (m < 2) await q.page.getByTestId('play-again').click();
        }
        out.consecutiveMatches = perMatch.map((s) => ({ geometries: s.geometries, textures: s.textures, programs: s.programs, heapMB: s.heapMB }));
        await q.close();
      }
      void phase;
      mkdirSync('test-results', { recursive: true });
      writeFileSync(`test-results/profile-${LABEL}-${quality}.json`, JSON.stringify(out, null, 2));
      console.log(`[profile] ${JSON.stringify(out)}`);
    });
  }
});
