import { expect, test, type Page } from '@playwright/test';

/**
 * P14.11 layout checks at the 7 target screen sizes (portrait + landscape phones, desktop): nothing overflows
 * sideways, PLAY and the navigation are reachable (above the fold in landscape), the Studio / Shop / Locker preview
 * keeps room for the character, and in a match the joystick (right) and sprint (left) are on screen without
 * overlapping or scrolling the page. Emulated sizes — not real devices.
 */
const SIZES: [number, number][] = [
  [360, 800],
  [390, 844],
  [412, 915],
  [844, 390],
  [915, 412],
  [1280, 720],
  [1920, 1080],
];
const touch = (w: number, h: number) => Math.min(w, h) < 500;

async function noSideScroll(page: Page) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth, bw: document.body.scrollWidth }));
  expect(Math.max(r.sw, r.bw), 'no horizontal overflow').toBeLessThanOrEqual(r.w + 1);
}
async function inViewport(page: Page, id: string) {
  const box = await page.getByTestId(id).boundingBox();
  const vp = page.viewportSize()!;
  expect(box, id).not.toBeNull();
  expect(box!.x, id).toBeGreaterThanOrEqual(-1);
  expect(box!.y, id).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, id).toBeLessThanOrEqual(vp.width + 1);
  expect(box!.y + box!.height, id).toBeLessThanOrEqual(vp.height + 1);
}

for (const [w, h] of SIZES) {
  test(`layout ${w}×${h}: menu, studio / shop / locker${touch(w, h) ? ', touch match controls' : ''}`, async ({ browser }) => {
    test.setTimeout(180_000);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch(w, h), isMobile: touch(w, h) });
    await ctx.addInitScript(() =>
      localStorage.setItem('block-betrayal-settings', JSON.stringify({ state: { name: 'Layout', lang: 'tr', master: 0, music: 0, sfx: 0, ambient: 0, quality: 'low', tutorialSeen: true, hints: false }, version: 2 })),
    );
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('./');
    await expect(page.getByTestId('home')).toBeVisible();
    await noSideScroll(page);
    await inViewport(page, 'btn-quickplay');
    // Landscape phones: the navigation is above the fold too (it used to be below it).
    if (w > h) for (const id of ['btn-studio', 'btn-shop', 'btn-locker']) await inViewport(page, id);

    for (const screen of ['studio', 'shop', 'locker']) {
      await page.getByTestId(`btn-${screen}`).scrollIntoViewIfNeeded();
      await page.getByTestId(`btn-${screen}`).click();
      await page.waitForTimeout(400);
      await noSideScroll(page);
      // Room for the 3D preview: the drag area is a real area, not a sliver behind the buttons.
      const drag = await page.getByTestId('drag-rotate').boundingBox();
      expect(drag && drag.height > 90 && drag.width > 120, `${screen} preview area ${JSON.stringify(drag)}`).toBe(true);
      await inViewport(page, 'anim-idle');
      await page.getByRole('button', { name: /Geri|Back/ }).first().click();
      await expect(page.getByTestId('home')).toBeVisible();
    }

    if (touch(w, h)) {
      await page.getByTestId('btn-practice').scrollIntoViewIfNeeded();
      await page.getByTestId('btn-practice').click();
      await page.getByTestId('practice-bots').fill('3');
      await page.getByTestId('practice-start').click();
      await expect(page.getByTestId('joystick')).toBeVisible({ timeout: 60_000 });
      await inViewport(page, 'joystick');
      await inViewport(page, 'sprint-btn');
      const j = (await page.getByTestId('joystick').boundingBox())!;
      const s = (await page.getByTestId('sprint-btn').boundingBox())!;
      expect(j.x + j.width / 2, 'joystick on the right').toBeGreaterThan(w / 2);
      expect(s.x + s.width / 2, 'sprint on the left').toBeLessThan(w / 2);
      const overlap = !(s.x + s.width <= j.x || j.x + j.width <= s.x || s.y + s.height <= j.y || j.y + j.height <= s.y);
      expect(overlap, 'joystick and sprint do not overlap').toBe(false);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await noSideScroll(page);
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
