import { expect, test, type Page } from '@playwright/test';
import { newPlayer } from './helpers';

/**
 * P14.14 stability: recovery instead of a blank page, no GPU resource growth across menu ↔ match round trips,
 * tolerant start with corrupt storage, standard fall when a kill-effect chunk can't be loaded.
 */
type Perf = { geometries: number; textures: number; fps: number };
const perf = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __bbPerf: Perf }).__bbPerf }));
const errors = (page: Page) => page.evaluate(() => (window as unknown as { __bbErrors: { where: string }[] }).__bbErrors.map((e) => e.where));

test.describe('stability (P14.14)', () => {
  test('a lost WebGL context shows a notice and the 3D view comes back (UI and match keep running)', async ({ browser }) => {
    const p = await newPlayer(browser, 'Ctx');
    const pageErrors: string[] = [];
    p.page.on('pageerror', (e) => pageErrors.push(String(e)));
    await p.page.getByTestId('btn-practice').click();
    await p.page.getByTestId('practice-bots').fill('2');
    await p.page.getByTestId('practice-start').click();
    await expect(p.page.getByTestId('phase')).toBeVisible({ timeout: 30_000 });
    await p.page.waitForTimeout(800);
    await p.page.evaluate(() => {
      const c = document.querySelector('canvas')!;
      const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext;
      const ext = gl.getExtension('WEBGL_lose_context')!;
      (window as unknown as { __ext: WEBGL_lose_context }).__ext = ext;
      ext.loseContext();
    });
    await expect(p.page.getByTestId('scene-lost')).toBeVisible();
    await expect(p.page.getByTestId('phase')).toBeVisible(); // the DOM UI is still there
    await p.page.evaluate(() => (window as unknown as { __ext: WEBGL_lose_context }).__ext.restoreContext());
    await expect(p.page.getByTestId('scene-lost')).toHaveCount(0);
    await expect.poll(async () => (await perf(p.page)).fps, { timeout: 15_000 }).toBeGreaterThan(0);
    expect(await errors(p.page)).toContain('webgl');
    expect(pageErrors).toEqual([]);
    await p.close();
  });

  test('menu ↔ match round trips do not keep growing GPU geometries / textures (leak regression)', async ({ browser }) => {
    test.setTimeout(240_000);
    const p = await newPlayer(browser, 'Leak', { viewport: { width: 960, height: 600 } });
    const after: Perf[] = [];
    for (let i = 0; i < 4; i++) {
      await p.page.getByTestId('btn-practice').click();
      await p.page.getByTestId('practice-bots').fill('3');
      await p.page.getByTestId('practice-start').click();
      await expect(p.page.getByTestId('phase')).toHaveText(/Move in secret/, { timeout: 60_000 });
      await p.page.waitForTimeout(400);
      await p.page.getByTestId('game-leave').click();
      await expect(p.page.getByTestId('home')).toBeVisible({ timeout: 20_000 });
      await p.page.waitForTimeout(800);
      after.push(await perf(p.page));
    }
    // Before the fix: +17–19 geometries per round trip (bots bring new looks every match). Now bounded by the
    // idle look pool: the 4th round trip may not be much above the 2nd.
    expect(after[3].geometries).toBeLessThanOrEqual(after[1].geometries + 12);
    // Block textures are cached per world (practice picks a world per match): bounded by the world count, not leaking.
    expect(after[3].textures).toBeLessThanOrEqual(30);
    await p.close();
  });

  test('corrupt local storage (save + settings) still starts the game', async ({ browser }) => {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('bb-demo-save', '{"version": 7, "wallet": {"coins": "lots"}, broken');
      localStorage.setItem('block-betrayal-settings', 'not json at all');
    });
    const page = await ctx.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await page.goto('./');
    await expect(page.getByTestId('home')).toBeVisible();
    await expect(page.getByTestId('app-error')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
    await ctx.close();
  });

  test('a kill-effect chunk that cannot be loaded: the standard fall plays and the failure is recorded', async ({ browser }) => {
    const p = await newPlayer(browser, 'NoChunk');
    await p.page.route(/\/assets\/batch\d-.*\.js$/, (r) => r.abort());
    const pageErrors: string[] = [];
    p.page.on('pageerror', (e) => pageErrors.push(String(e)));
    await p.page.getByTestId('btn-shop').click();
    await p.page.getByTestId('cat-effects').click();
    await p.page.locator('[data-testid="shop-grid"] [data-id="elimFx.black_hole"]').click();
    await p.page.getByTestId('shop-preview').click();
    await expect.poll(async () => (await errors(p.page)).some((w) => /chunk/.test(w)), { timeout: 15_000 }).toBe(true);
    await p.page.waitForTimeout(2500);
    expect(pageErrors).toEqual([]);
    await expect(p.page.getByTestId('shop-detail')).toBeVisible();
    await p.close();
  });
});
