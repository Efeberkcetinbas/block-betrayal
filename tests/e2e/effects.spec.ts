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
    // "BLOCK DESTROYED · <effect>" appears on both right after the break.
    const banner = async (p: Player) => {
      const el = p.page.locator('[data-testid="announcer"][data-kind="destroyed"]');
      await expect(el).toBeVisible({ timeout: 40_000 });
      return { text: await el.textContent(), at: Date.now() };
    };
    const [ba, bb] = await Promise.all([banner(a), banner(b)]);
    expect(ba.text).toBe(bb.text);
    expect(Math.abs(ba.at - bb.at)).toBeLessThan(1500);
    // Same round result on both.
    const result = async (p: Player) => {
      const el = p.page.getByTestId('round-result');
      await expect(el).toBeVisible({ timeout: 20_000 });
      return el.getAttribute('data-count');
    };
    const [ra, rb] = await Promise.all([result(a), result(b)]);
    expect(ra).toBe(rb);
    await a.close();
    await b.close();
  });
});
