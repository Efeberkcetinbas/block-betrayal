import { devices, expect, test } from '@playwright/test';
import { newPlayer } from './helpers';

test.describe('client UI', () => {
  test('main menu renders with all entries and switches language', async ({ browser }) => {
    const p = await newPlayer(browser, 'Menu');
    for (const id of ['btn-quickplay', 'btn-create', 'btn-join', 'btn-practice', 'btn-settings']) await expect(p.page.getByTestId(id)).toBeVisible();
    await p.page.getByRole('button', { name: 'TR', exact: true }).click();
    await expect(p.page.getByTestId('btn-quickplay')).toContainText('Hızlı Oyna');
    await expect(p.page.locator('canvas')).toBeVisible();
    await p.close();
  });

  test('offline practice with bots plays rounds through the shared engine', async ({ browser }) => {
    const p = await newPlayer(browser, 'Solo');
    await p.page.getByTestId('btn-practice').click();
    await p.page.getByTestId('practice-start').click();
    await expect(p.page.getByTestId('plan-controls')).toBeVisible({ timeout: 20_000 });
    await expect(p.page.getByTestId('phase')).toContainText('Plan your path', { timeout: 20_000 });
    await p.page.getByTestId('btn-ready').click();
    await expect(p.page.getByTestId('round-result')).toBeVisible({ timeout: 30_000 });
    await expect(p.page.getByText('BOT').first()).toBeVisible();
    await p.close();
  });

  test('mobile viewport: menu fits, d-pad plans a route, no horizontal overflow', async ({ browser }) => {
    const { defaultBrowserType: _ignored, ...pixel } = devices['Pixel 7'];
    const p = await newPlayer(browser, 'Mobi', pixel);
    const overflow = await p.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await expect(p.page.getByTestId('btn-quickplay')).toBeInViewport();
    await p.page.getByTestId('btn-practice').click();
    await p.page.getByTestId('practice-start').click();
    await expect(p.page.getByTestId('phase')).toContainText('Plan your path', { timeout: 20_000 });
    await expect(p.page.getByTestId('dpad')).toBeVisible();
    await expect(p.page.getByTestId('btn-ready')).toBeInViewport();
    for (const dir of ['up', 'left', 'down', 'right']) {
      await p.page.getByRole('button', { name: dir, exact: true }).tap();
      if ((await p.page.locator('[data-testid=pips] i.used').count()) > 0) break;
    }
    expect(await p.page.locator('[data-testid=pips] i.used').count()).toBeGreaterThan(0);
    await p.close();
  });
});
