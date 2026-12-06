import { expect, test } from '@playwright/test';
import { DESTRUCTION_EFFECTS } from '../../packages/shared/src/presentation';
import { newPlayer } from './helpers';

/**
 * Polish Lab (dev-only, included in the test build): every destruction effect plays on one block and
 * on several blocks without errors, and every effect cleans up after itself (no leftover particles,
 * debris, rings, owned objects or GPU resources). Runs on a LOCAL fake room — no server involved.
 */
test.describe('Polish Lab — destruction effects', () => {
  test('all 11 effects run on single and multi-block targets, then clean up completely', async ({ browser }) => {
    test.setTimeout(600_000);
    const p = await newPlayer(browser, 'Lab', { viewport: { width: 1100, height: 700 } });
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./?lab');
    await expect(p.page.getByTestId('polish-lab')).toBeVisible();
    for (const layout of ['single', 'square'] as const) {
      await p.page.getByTestId(`lab-layout-${layout}`).click();
      for (const fx of DESTRUCTION_EFFECTS) {
        await p.page.getByTestId(`lab-fx-${fx}`).click();
        await p.page.getByTestId('lab-play').click();
        // Running: the effect is active and spawns particles at the break.
        await expect.poll(() => p.page.getByTestId('lab-stats').getAttribute('data-effects'), { timeout: 5000 }).toBe('1');
        await expect.poll(async () => Number(await p.page.getByTestId('lab-stats').getAttribute('data-particles')), { timeout: 6000 }).toBeGreaterThan(0);
        // …and everything is released again.
        await expect.poll(() => p.page.getByTestId('lab-stats').getAttribute('data-effects'), { timeout: 12_000 }).toBe('0');
      }
    }
    await p.page.getByTestId('lab-cleanup').click();
    await expect(p.page.getByTestId('lab-cleanup-result')).toContainText('clean', { timeout: 20_000 });
    expect(errors).toEqual([]);
    await p.close();
  });

  test('reveal sequence and victory scene play through the real game scene', async ({ browser }) => {
    const p = await newPlayer(browser, 'Lab2', { viewport: { width: 1100, height: 700 } });
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./?lab');
    await p.page.getByTestId('lab-reveal').click();
    await expect(p.page.getByTestId('freeze-flash')).toBeVisible({ timeout: 6000 });
    await expect(p.page.getByTestId('reveal-flash')).toBeVisible({ timeout: 6000 });
    await expect(p.page.getByTestId('round-result')).toBeVisible({ timeout: 10_000 });
    await p.page.getByTestId('lab-victory').click();
    await expect.poll(async () => Number(await p.page.getByTestId('lab-stats').getAttribute('data-particles')), { timeout: 8000 }).toBeGreaterThan(0); // confetti
    expect(errors).toEqual([]);
    await p.close();
  });
});
