import { expect, test } from '@playwright/test';
import { newPlayer, waitMovement } from './helpers';

/**
 * Frame-rate SAMPLE, not a benchmark: in CI/headless Chromium WebGL runs on SwiftShader (CPU
 * software rendering), so these numbers say nothing about a real GPU. They only catch gross
 * regressions (e.g. a render loop that collapses to a few FPS) and are reported in the test output.
 */
test.describe('performance sample (software rendering)', () => {
  for (const quality of ['low', 'medium', 'high', 'ultra'] as const) {
    test(`FPS sample during an offline round — quality ${quality}`, async ({ browser }) => {
      const p = await newPlayer(browser, 'Perf', { viewport: { width: 1280, height: 720 } });
      await p.page.addInitScript((q) => {
        const raw = JSON.parse(localStorage.getItem('block-betrayal-settings') ?? '{"state":{}}');
        raw.state = { ...raw.state, quality: q, shadows: null, showFps: true };
        localStorage.setItem('block-betrayal-settings', JSON.stringify(raw));
      }, quality);
      await p.page.reload();
      await p.page.getByTestId('btn-practice').click();
      await p.page.getByTestId('practice-start').click();
      await waitMovement(p);
      const samples: number[] = [];
      for (let i = 0; i < 6; i++) {
        await p.page.waitForTimeout(500);
        samples.push(Number(await p.page.getByTestId('fps').getAttribute('data-fps')));
      }
      const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
      test.info().annotations.push({ type: 'fps', description: `${quality}: avg ${avg.toFixed(1)} (samples ${samples.join(', ')}) — SwiftShader, not a GPU` });
      console.log(`[fps] ${quality}: avg ${avg.toFixed(1)} samples=${samples.join(',')}`);
      expect(avg).toBeGreaterThan(1);
      await p.close();
    });
  }
});
