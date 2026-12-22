import { expect, test } from '@playwright/test';
import { createRoom, joinByCode, newPlayer, waitMovement, type Player } from './helpers';

const setQuality = (p: Player, q: string) =>
  p.page.addInitScript((quality) => {
    const raw = JSON.parse(localStorage.getItem('block-betrayal-settings') ?? '{"state":{}}');
    raw.state = { ...raw.state, quality, shadows: null };
    localStorage.setItem('block-betrayal-settings', JSON.stringify(raw));
  }, q);

/**
 * Two independent browsers on DIFFERENT graphics quality (Low vs Ultra) play rounds together: they
 * must see the same destruction effect at the same moment and the same result — quality changes how
 * much is drawn, never what happens or when.
 */
test.describe('destruction effects in real multiplayer', () => {
  test('Low and Ultra clients see the same effect, at the same break, with the same outcome', async ({ browser }) => {
    test.setTimeout(240_000);
    const a = await newPlayer(browser, 'Lowa');
    const b = await newPlayer(browser, 'Ultra');
    await setQuality(a, 'low');
    await setQuality(b, 'ultra');
    await a.page.reload();
    await b.page.reload();
    const code = await createRoom(a);
    await joinByCode(b, code);
    await a.page.getByTestId('lobby-ready').click();
    await b.page.getByTestId('lobby-ready').click();
    await Promise.all([waitMovement(a), waitMovement(b)]);
    // "BLOCK DESTROYED · <effect>" appears on both right after the break. The banner lives ~1 s; polling for it
    // could step over it on a slow software-rendered page and then catch the NEXT round's banner (that was a
    // flaky failure, also on the previous release), so every banner is recorded in the page with a
    // MutationObserver and the FIRST one of each client is compared.
    const record = (p: Player) =>
      p.page.evaluate(() => {
        const w = window as unknown as { __banners: { text: string; at: number }[]; __results: string[] };
        w.__banners = [];
        w.__results = [];
        const seen = new WeakSet<Element>();
        const scan = () => {
          document.querySelectorAll('[data-testid="announcer"][data-kind="destroyed"]').forEach((el) => {
            if (seen.has(el)) return;
            seen.add(el);
            w.__banners.push({ text: el.textContent ?? '', at: Date.now() });
          });
          // The round result is shown for a short phase only; record it the moment it is rendered (a polling
          // assertion on a slow software-rendered Ultra page can miss the whole phase).
          document.querySelectorAll('[data-testid="round-result"]').forEach((el) => {
            if (seen.has(el)) return;
            seen.add(el);
            w.__results.push(el.getAttribute('data-count') ?? '');
          });
        };
        new MutationObserver(scan).observe(document.body, { childList: true, subtree: true, attributes: true });
        scan();
      });
    await Promise.all([record(a), record(b)]);
    const first = async (p: Player) => {
      await expect.poll(() => p.page.evaluate(() => (window as unknown as { __banners: unknown[] }).__banners.length), { timeout: 40_000 }).toBeGreaterThan(0);
      return p.page.evaluate(() => (window as unknown as { __banners: { text: string; at: number }[] }).__banners[0]);
    };
    const [ba, bb] = await Promise.all([first(a), first(b)]);
    expect(ba.text).toContain('BLOCK DESTROYED');
    expect(ba.text).toBe(bb.text);
    expect(Math.abs(ba.at - bb.at)).toBeLessThan(1500);
    // Same round result on both.
    const result = async (p: Player) => {
      await expect.poll(() => p.page.evaluate(() => (window as unknown as { __results: string[] }).__results.length), { timeout: 30_000 }).toBeGreaterThan(0);
      return p.page.evaluate(() => (window as unknown as { __results: string[] }).__results[0]);
    };
    const [ra, rb] = await Promise.all([result(a), result(b)]);
    expect(ra).toBe(rb);
    await a.close();
    await b.close();
  });
});
