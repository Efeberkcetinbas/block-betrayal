import { mkdirSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createRoom, isDestroyer, joinByCode, newPlayer } from './helpers';

/**
 * P14 quality audit capture (opt-in: BB_AUDIT=1 npx playwright test tests/e2e/audit.spec.ts).
 * Screenshots of every screen and match phase at desktop and phone sizes → audit-results/<label>/*.png
 * for the visual review in docs/QUALITY-AUDIT.md. Not a pass/fail test.
 */
const enabled = !!process.env.BB_AUDIT;
const LABEL = process.env.BB_AUDIT_LABEL ?? 'run';
const DIR = `audit-results/${LABEL}`; // not test-results/: Playwright clears that folder on every run
const shot = (page: Page, name: string) => page.screenshot({ path: `${DIR}/${name}.png` });

async function viewer(browser: Browser, name: string, viewport = { width: 1280, height: 720 }, extra: Record<string, unknown> = {}, quality = 'high') {
  const ctx = await browser.newContext({ viewport, ...extra });
  await ctx.addInitScript(
    ([n, q]) =>
      localStorage.setItem(
        'block-betrayal-settings',
        JSON.stringify({ state: { name: n, lang: 'tr', master: 0, music: 0, sfx: 0, ambient: 0, quality: q, shadows: null, particles: true, cameraFx: true, showFps: false, tutorialSeen: true }, version: 2 }),
      ),
    [name, quality],
  );
  const page = await ctx.newPage();
  await page.goto('./');
  return { ctx, page };
}

test.describe('P14 quality audit capture', () => {
  test.skip(!enabled, 'set BB_AUDIT=1');
  test.setTimeout(900_000);
  test.beforeAll(() => mkdirSync(DIR, { recursive: true }));

  test('menus at desktop + phone sizes', async ({ browser }) => {
    const sizes: [string, { width: number; height: number }, Record<string, unknown>][] = [
      ['1280x720', { width: 1280, height: 720 }, {}],
      ['1920x1080', { width: 1920, height: 1080 }, {}],
      ['390x844', { width: 390, height: 844 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
      ['360x800', { width: 360, height: 800 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
      ['844x390', { width: 844, height: 390 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
    ];
    for (const [tag, viewport, extra] of sizes) {
      const { ctx, page } = await viewer(browser, 'Denetçi', viewport, extra);
      await page.waitForTimeout(1800);
      await shot(page, `menu-${tag}`);
      for (const [btn, name] of [['btn-studio', 'studio'], ['btn-shop', 'shop'], ['btn-locker', 'locker'], ['btn-profile', 'profile'], ['btn-missions', 'missions']] as const) {
        const b = page.getByTestId(btn);
        if (!(await b.count())) continue;
        await b.click();
        await page.waitForTimeout(1500);
        await shot(page, `${name}-${tag}`);
        if (name === 'shop') {
          await page.getByTestId('cat-effects').click();
          await page.waitForTimeout(500);
          await page.locator('[data-testid="shop-grid"] [data-id="elimFx.black_hole"]').click();
          await page.getByTestId('shop-preview').click();
          await page.waitForTimeout(1400);
          await shot(page, `shop-killpreview-${tag}`);
        }
        await page.getByTestId('royale-back').click();
        await page.waitForTimeout(500);
      }
      await ctx.close();
    }
  });

  test('online room, lobby and a real 3-browser match (secret movement, reveal, destruction, result)', async ({ browser }) => {
    const ps = [await newPlayer(browser, 'Ayla', { viewport: { width: 1280, height: 720 } }, 'tr'), await newPlayer(browser, 'Baran', {}, 'tr'), await newPlayer(browser, 'Cem', {}, 'tr')];
    const code = await createRoom(ps[0]);
    await shot(ps[0].page, 'lobby-host-1');
    for (const p of ps.slice(1)) await joinByCode(p, code);
    await ps[0].page.waitForTimeout(1200);
    await shot(ps[0].page, 'lobby-host-3');
    await shot(ps[1].page, 'lobby-guest-3');
    await ps[0].page.getByTestId('start-match').click();
    await ps[0].page.waitForTimeout(1500);
    await shot(ps[0].page, 'match-role-assignment');
    await Promise.all(ps.map((p) => expect(p.page.getByTestId('phase')).toHaveText(/Gizlice|Move in secret/, { timeout: 60_000 })));
    const d = (await Promise.all(ps.map(isDestroyer))).indexOf(true);
    await ps[0].page.waitForTimeout(800);
    await shot(ps[0].page, `match-movement-${d === 0 ? 'destroyer' : 'runner'}`);
    if (d > 0) await shot(ps[d].page, 'match-movement-destroyer');
    await expect(ps[0].page.getByTestId('phase')).not.toHaveText(/Gizlice|Move in secret/, { timeout: 60_000 });
    for (let i = 0; i < 14; i++) {
      await ps[0].page.waitForTimeout(450);
      const ph = (await ps[0].page.getByTestId('phase').textContent().catch(() => '')) ?? '';
      await shot(ps[0].page, `match-phase-${String(i).padStart(2, '0')}-${ph.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü]+/g, '_').slice(0, 24)}`);
    }
    for (const p of ps) await p.close();
  });

  test('Lab: showdown, brawls 6 / 10, kill effects, ceremony, results (desktop + phone)', async ({ browser }) => {
    for (const [tag, viewport, extra] of [
      ['1280x720', { width: 1280, height: 720 }, {}],
      ['390x844', { width: 390, height: 844 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
    ] as const) {
      const { ctx, page } = await viewer(browser, 'Lab', viewport, extra);
      await page.goto('./?lab');
      await page.getByTestId('lab-royale').waitFor();
      await page.addStyleTag({ content: '[data-testid="polish-lab"]{opacity:0!important;pointer-events:none}' });
      const click = (id: string) => page.evaluate((i) => (document.querySelector(`[data-testid="${i}"]`) as HTMLElement).click(), id);
      for (const k of [2, 6, 10]) {
        await click(k === 2 ? 'lab-showdown-duel' : `lab-brawl-${k}`);
        await page.waitForTimeout(2600);
        await shot(page, `brawl${k}-a-${tag}`);
        for (let i = 0; i < 12; i++) {
          await page.keyboard.press('Space');
          await page.waitForTimeout(120);
        }
        await shot(page, `brawl${k}-b-${tag}`);
        await page.waitForTimeout(5000);
        await shot(page, `brawl${k}-c-${tag}`);
      }
      await page.evaluate(() => {
        const s = document.querySelector('[data-testid="lab-players"]') as HTMLSelectElement;
        s.value = '10';
        s.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.waitForTimeout(1500);
      await page.evaluate(() => {
        const s = document.querySelector('[data-testid="lab-kill-scenario"]') as HTMLSelectElement;
        s.value = 'stress';
        s.dispatchEvent(new Event('change', { bubbles: true }));
        const v = document.querySelector('select[aria-label="victims"]') as HTMLSelectElement;
        v.value = '5';
        v.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await click('lab-multi-elim');
      for (const at of [1200, 1900, 2600]) {
        await page.waitForTimeout(at === 1200 ? 1200 : 700);
        await shot(page, `multikill-${at}-${tag}`);
      }
      await page.waitForTimeout(3000);
      await click('lab-ceremony');
      for (const at of [400, 1200, 2400, 3800]) {
        await page.waitForTimeout(at === 400 ? 400 : at === 1200 ? 800 : at === 2400 ? 1200 : 1400);
        await shot(page, `ceremony-${at}-${tag}`);
      }
      await page.waitForTimeout(2500);
      await shot(page, `results-${tag}`);
      await ctx.close();
    }
  });

  test('phone practice match: HUD, joystick, destroyer controls', async ({ browser }) => {
    for (const [tag, viewport] of [
      ['390x844', { width: 390, height: 844 }],
      ['844x390', { width: 844, height: 390 }],
      ['360x800', { width: 360, height: 800 }],
    ] as const) {
      const { ctx, page } = await viewer(browser, 'Mobil', viewport, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'low');
      await page.waitForTimeout(1000);
      await page.getByTestId('btn-practice').click();
      await page.getByTestId('practice-bots').fill('5');
      await page.getByTestId('practice-start').click();
      await expect(page.getByTestId('phase')).toHaveText(/Gizlice|Move in secret|Yok et|Destroy/, { timeout: 90_000 });
      await page.waitForTimeout(800);
      await shot(page, `phone-match-${tag}`);
      await ctx.close();
    }
  });
});
