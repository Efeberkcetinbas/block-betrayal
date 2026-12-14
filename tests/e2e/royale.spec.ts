import { expect, test } from '@playwright/test';
import { newPlayer } from './helpers';

/** Party Royale demo screens (browser). Data lives in this browser's localStorage (demo). */
test.describe('Party Royale', () => {
  test('Avatar Studio: try on, save (owned only), reload keeps the look, presets', async ({ browser }) => {
    const p = await newPlayer(browser, 'Stylist');
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./');
    await p.page.getByTestId('btn-studio').click();
    await expect(p.page.getByTestId('avatar-studio')).toBeVisible();
    await expect(p.page.getByTestId('coins')).toHaveAttribute('data-coins', '10000');
    // Free item: saved.
    await p.page.getByTestId('slot-top').click();
    await p.page.locator('[data-id="top.hoodie"]').click();
    await expect(p.page.locator('[data-id="top.hoodie"]')).toHaveAttribute('data-state', 'equipped');
    // Not-owned item: try-on only, dropped on save.
    await p.page.getByTestId('slot-hat').click();
    await p.page.locator('[data-id="hat.crown"]').click();
    await expect(p.page.locator('.try-note')).toBeVisible();
    await p.page.getByTestId('studio-save').click();
    await expect(p.page.locator('[data-id="hat.crown"]')).not.toHaveAttribute('data-state', 'equipped');
    // Animation previews run without errors.
    for (const a of ['walk', 'run', 'sprint', 'push', 'elim', 'victory', 'emote']) await p.page.getByTestId(`anim-${a}`).click();
    // Preset.
    await p.page.locator('[data-testid="presets"] summary').click();
    await p.page.getByTestId('preset-name').fill('Cozy');
    await p.page.getByTestId('preset-save').click();
    await expect(p.page.getByTestId('preset')).toHaveCount(1);
    // Reload: the look and preset are still there (demo save).
    await p.page.reload();
    await p.page.getByTestId('btn-studio').click();
    await p.page.getByTestId('slot-top').click();
    await expect(p.page.locator('[data-id="top.hoodie"]')).toHaveAttribute('data-state', 'equipped');
    await p.page.locator('[data-testid="presets"] summary').click();
    await expect(p.page.getByTestId('preset')).toHaveCount(1);
    const save = await p.page.evaluate(() => JSON.parse(localStorage.getItem('bb-demo-save') ?? '{}'));
    expect(save.version).toBe(1);
    expect(save.cosmetics.loadout.top).toBe('top.hoodie');
    expect(save.cosmetics.loadout.hat).toBeNull();
    expect(errors).toEqual([]);
    await p.close();
  });

  test('a corrupt demo save does not stop the game from starting', async ({ browser }) => {
    const p = await newPlayer(browser, 'Broken');
    await p.page.addInitScript(() => localStorage.setItem('bb-demo-save', '{"version":1,"wallet":{"coins":"NaN"},"cosmetics":{"loadout":{"hat":"hat.<script>"}}'));
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./');
    await expect(p.page.getByTestId('btn-quickplay')).toBeVisible();
    await p.page.getByTestId('btn-studio').click();
    await expect(p.page.getByTestId('coins')).toHaveAttribute('data-coins', '10000');
    expect(errors).toEqual([]);
    await p.close();
  });

  test('personal elimination effects play on real (server-confirmed) eliminations in a bot match', async ({ browser }) => {
    test.setTimeout(150_000);
    const p = await newPlayer(browser, 'FxTester');
    // Demo save: own + equip the Black Hole effect (bots get random looks / effects from the server).
    // (newPlayer already opened the page, which created a fresh demo save — replace it, then reload.)
    await p.page.evaluate(() => localStorage.setItem('bb-demo-save', JSON.stringify({ version: 1, inventory: { owned: { 'elimFx.black_hole': 1 } }, cosmetics: { loadout: { elimFx: 'elimFx.black_hole' } } })));
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.reload();
    await p.page.getByTestId('btn-practice').click();
    await p.page.getByTestId('practice-start').click();
    await expect.poll(() => p.page.evaluate(() => (window as unknown as { __bbPersonalFx: { total: number } }).__bbPersonalFx.total), { timeout: 120_000, intervals: [500] }).toBeGreaterThan(0);
    const save = await p.page.evaluate(() => JSON.parse(localStorage.getItem('bb-demo-save')!));
    expect(save.cosmetics.loadout.elimFx).toBe('elimFx.black_hole');
    expect(errors).toEqual([]);
    await p.close();
  });
});
