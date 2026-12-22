import { expect, test, type Page } from '@playwright/test';
import { joinByCode, newPlayer } from './helpers';

/**
 * P15 Game Modes in the browser: the mode screen, a practice match in every mode, an online Team Betrayal lobby with
 * two independent browsers, the phone controls with the POWER button, and the Polish Lab mode tools. Bots and
 * automated browsers — not players, not real devices.
 */

const settings = (name: string, lang = 'en') =>
  JSON.stringify({ state: { name, lang, master: 0, music: 0, sfx: 0, ambient: 0, quality: 'low', tutorialSeen: true, hints: false }, version: 5 });

async function noSideScroll(page: Page) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth, bw: document.body.scrollWidth }));
  expect(Math.max(r.sw, r.bw), 'no horizontal overflow').toBeLessThanOrEqual(r.w + 1);
}

test.describe('P15 game modes', () => {
  test('mode screen: PLAY opens 9 cards with rules / players; every ready mode starts a practice match', async ({ browser }) => {
    test.setTimeout(420_000);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript((s) => localStorage.setItem('block-betrayal-settings', s), settings('Modes'));
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('./');
    for (const id of ['classic', 'chaos', 'brawl_royale', 'team', 'speed', 'powerup', 'madness', 'tournament', 'infection']) {
      // Leaving a match returns to the mode screen (where it was started from).
      if (!(await page.getByTestId('mode-select').isVisible())) await page.getByTestId('btn-play').click();
      await expect(page.getByTestId('mode-select')).toBeVisible();
      await expect(page.locator('[data-testid^="mode-"][role="option"]')).toHaveCount(9);
      await page.getByTestId(`mode-${id}`).click();
      await expect(page.getByTestId('mode-detail')).toContainText(/players/);
      await expect(page.getByTestId('mode-duration')).toBeVisible();
      await page.getByTestId('mode-practice').click();
      // The match starts in the chosen mode (the HUD strip names it; Classic has no strip; a tournament starts with
      // its first scheduled mode).
      await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
      if (id !== 'classic') {
        await expect(page.getByTestId('mode-strip')).toBeVisible({ timeout: 30_000 });
        if (id !== 'tournament') await expect(page.getByTestId('mode-strip')).toHaveAttribute('data-mode', id);
      }
      await page.getByTestId('game-leave').click();
      await expect(page.getByTestId('home').or(page.getByTestId('mode-select')).first()).toBeVisible({ timeout: 20_000 });
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('online Team Betrayal: two browsers, teams in the lobby, uneven teams block the start, the host balances', async ({ browser }) => {
    test.setTimeout(240_000);
    const a = await newPlayer(browser, 'Ada');
    const b = await newPlayer(browser, 'Ben');
    await a.page.getByTestId('btn-play').click();
    await a.page.getByTestId('mode-team').click();
    await a.page.getByTestId('mode-team-size').getByRole('button', { name: '2v2' }).click();
    await a.page.getByTestId('mode-create').click();
    await expect(a.page.getByTestId('lobby')).toBeVisible({ timeout: 70_000 });
    await expect(a.page.getByTestId('lobby-mode-name')).toHaveText('Team Betrayal');
    const code = (await a.page.getByTestId('room-code').textContent())!.trim();
    await joinByCode(b, code);
    // The guest sees the same mode and the two team columns.
    await expect(b.page.getByTestId('lobby-mode-name')).toHaveText('Team Betrayal');
    await expect(b.page.getByTestId('team-red')).toBeVisible();
    await expect(b.page.getByTestId('team-blue')).toBeVisible();
    // 1 vs 1 is not a 2v2: the start explains why; the host fills with bots → equal teams.
    await expect(a.page.getByTestId('start-match')).toBeDisabled();
    await expect(a.page.getByTestId('start-hint')).toContainText(/at least 4|uneven/i);
    await a.page.getByTestId('teams-fill').click();
    await expect(a.page.getByTestId('team-red').getByTestId('player-row')).toHaveCount(2, { timeout: 15_000 });
    await expect(a.page.getByTestId('team-blue').getByTestId('player-row')).toHaveCount(2);
    await expect(a.page.getByTestId('start-match')).toBeEnabled();
    // A guest can't change the mode (no selector for non-hosts).
    await expect(b.page.getByTestId('set-mode')).toHaveCount(0);
    await a.page.getByTestId('start-match').click();
    await Promise.all([a, b].map((p) => expect(p.page.getByTestId('role-banner')).toBeVisible({ timeout: 30_000 })));
    await expect(a.page.getByTestId('hud-team-red')).toBeVisible();
    await a.close();
    await b.close();
  });

  for (const [w, h] of [
    [390, 844],
    [844, 390],
  ] as [number, number][]) {
    test(`phone ${w}×${h}: mode screen fits; Power-Up practice shows POWER, SPRINT and the joystick without overlap`, async ({ browser }) => {
      test.setTimeout(180_000);
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
      await ctx.addInitScript((s) => localStorage.setItem('block-betrayal-settings', s), settings('Phone', 'tr'));
      const page = await ctx.newPage();
      await page.goto('./');
      await page.getByTestId('btn-play').click();
      await expect(page.getByTestId('mode-select')).toBeVisible();
      await noSideScroll(page);
      await page.getByTestId('mode-powerup').click();
      await page.getByTestId('mode-practice').scrollIntoViewIfNeeded();
      await page.getByTestId('mode-practice').click();
      await expect(page.getByTestId('joystick')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId('power-slot')).toBeVisible();
      const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
      const j = await box('joystick');
      const s = await box('sprint-btn');
      const p = await box('power-btn');
      const overlap = (a: typeof j, b: typeof j) => !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
      expect(overlap(p, s), 'power vs sprint').toBe(false);
      expect(overlap(p, j), 'power vs joystick').toBe(false);
      expect(j.x + j.width / 2).toBeGreaterThan(w / 2);
      expect(s.x + s.width / 2).toBeLessThan(w / 2);
      for (const b of [p, s, j]) {
        expect(b.x).toBeGreaterThanOrEqual(-1);
        expect(b.y + b.height).toBeLessThanOrEqual(h + 1);
      }
      await noSideScroll(page);
      await ctx.close();
    });
  }

  for (const [w, h] of [
    [360, 800],
    [390, 844],
    [412, 915],
    [844, 390],
    [915, 412],
    [1280, 720],
    [1920, 1080],
  ] as [number, number][]) {
    test(`mode screen ${w}×${h}: every card and its rules fit; create / practice reachable; Team lobby panel fits`, async ({ browser }) => {
      test.setTimeout(120_000);
      const phone = Math.min(w, h) < 500;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: phone, isMobile: phone });
      await ctx.addInitScript((s) => localStorage.setItem('block-betrayal-settings', s), settings('Fit', 'tr'));
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto('./');
      await page.getByTestId('btn-play').click();
      await expect(page.getByTestId('mode-select')).toBeVisible();
      for (const id of ['classic', 'chaos', 'brawl_royale', 'team', 'speed', 'powerup', 'madness', 'tournament', 'infection']) {
        await page.getByTestId(`mode-${id}`).scrollIntoViewIfNeeded();
        await page.getByTestId(`mode-${id}`).click();
        await expect(page.getByTestId('mode-detail')).toBeVisible();
        await noSideScroll(page);
        for (const b of ['mode-create', 'mode-practice']) {
          await page.getByTestId(b).scrollIntoViewIfNeeded();
          const box = (await page.getByTestId(b).boundingBox())!;
          expect(box.x, b).toBeGreaterThanOrEqual(-1);
          expect(box.x + box.width, b).toBeLessThanOrEqual(w + 1);
        }
      }
      // Team lobby (online): the red / blue columns fit side by side or stacked, without sideways scrolling.
      await page.getByTestId('mode-team').click();
      await page.getByTestId('mode-create').scrollIntoViewIfNeeded();
      await page.getByTestId('mode-create').click();
      await expect(page.getByTestId('lobby')).toBeVisible({ timeout: 70_000 });
      await expect(page.getByTestId('team-red')).toBeVisible();
      await noSideScroll(page);
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

  test('Polish Lab: real local matches of the new modes from the Lab (dev build only)', async ({ browser }) => {
    test.setTimeout(180_000);
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await ctx.addInitScript((s) => localStorage.setItem('block-betrayal-settings', s), settings('Lab'));
    const page = await ctx.newPage();
    await page.goto('./?lab');
    await expect(page.getByTestId('polish-lab')).toBeVisible();
    await page.getByTestId('lab-scn-chaos10').click();
    await expect(page.getByTestId('lab-mode-info')).toHaveAttribute('data-mode', 'chaos', { timeout: 30_000 });
    await expect(page.getByTestId('lab-mode-info')).toHaveAttribute('data-destroyers', '3', { timeout: 30_000 });
    await page.getByTestId('lab-scn-brawl10').click();
    await expect(page.getByTestId('lab-mode-info')).toHaveAttribute('data-mode', 'brawl_royale', { timeout: 30_000 });
    await ctx.close();
  });
});
