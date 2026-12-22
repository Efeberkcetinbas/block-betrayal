import { expect, test } from '@playwright/test';
import { createRoom, joinByCode, newPlayer } from './helpers';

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
    expect(save.version).toBe(2); // P15.13: demo save v2 (per-mode stats; v1 saves migrate)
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

  test('kill effects play on real (server-confirmed) eliminations in a bot match (bots carry random kill effects)', async ({ browser }) => {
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

  test('Emerald Druid: found in the Studio, previewed, bought (comes with its kill effect), saved, kept after reload, and rendered with glowing hands in another player\'s online match', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await newPlayer(browser, 'Druid', {}, 'tr');
    const errors: string[] = [];
    a.page.on('pageerror', (e) => errors.push(String(e)));
    await a.page.getByTestId('btn-studio').click();
    await a.page.getByTestId('slot-costume').click();
    const tile = a.page.locator('[data-testid="item-grid"] [data-id="costume.emerald_druid"]');
    await expect(tile).toBeVisible();
    await tile.click();
    await expect(a.page.getByTestId('item-detail')).toContainText('Emerald Druid');
    await expect(a.page.getByTestId('item-detail')).toContainText('Zümrüt Ruh');
    // 3D preview: hand auras are mounted on the studio character; the kill preview plays the druid's own effect.
    await expect.poll(() => a.page.evaluate(() => (window as unknown as { __bbAvatars: { auras(): number } }).__bbAvatars.auras())).toBeGreaterThanOrEqual(2);
    const played = () => a.page.evaluate(() => (window as unknown as { __bbPersonalFx: { played: number } }).__bbPersonalFx.played);
    const n0 = await played();
    await a.page.getByTestId('anim-elim').click();
    await expect.poll(played, { timeout: 20_000 }).toBe(n0 + 1);
    // Buy (demo coins) → the costume and its kill effect, then save.
    await a.page.getByTestId('studio-buy').click();
    await a.page.getByTestId('studio-buy-ok').click();
    await a.page.getByTestId('studio-save').click();
    await expect(tile).toHaveAttribute('data-state', 'equipped');
    await a.page.getByTestId('slot-elimFx').click();
    const fxTile = a.page.locator('[data-testid="item-grid"] [data-id="elimFx.emerald_spirit"]');
    await expect(fxTile).toHaveAttribute('data-state', 'equipped');
    await fxTile.click();
    await expect(a.page.getByTestId('comes-with')).toContainText('Emerald Druid');
    // Reload: still the druid.
    await a.page.reload();
    const save = await a.page.evaluate(() => JSON.parse(localStorage.getItem('bb-demo-save') ?? '{}'));
    expect(save.cosmetics.loadout).toMatchObject({ costume: 'costume.emerald_druid', elimFx: 'elimFx.emerald_spirit' });
    expect(save.inventory.owned).toHaveProperty(['costume.emerald_druid']);
    expect(save.inventory.owned).toHaveProperty(['elimFx.emerald_spirit']);
    // Online match: the other player's browser renders the druid (costume + both hand auras).
    const b2 = await newPlayer(browser, 'Watcher');
    const code = await createRoom(a);
    await joinByCode(b2, code);
    await a.page.getByTestId('start-match').click();
    // (Role assignment: everyone is shown; during the secret movement other players are not rendered at all.)
    const seen = () =>
      b2.page.evaluate(() => {
        const h = (window as unknown as { __bbAvatars: { costumes(): Record<string, string | null>; auras(): number } }).__bbAvatars;
        const c = h.costumes();
        return `${c.Druid}|${c.Watcher ?? null}|${h.auras() >= 2}`;
      });
    await expect.poll(seen, { timeout: 30_000, intervals: [100] }).toBe('costume.emerald_druid|null|true');
    expect(errors).toEqual([]);
    await a.close();
    await b2.close();
  });

  test('Kill Effects in the shop: renamed category, rival-centred description, attacker + target preview that replays', async ({ browser }) => {
    const p = await newPlayer(browser, 'KillShop');
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.getByTestId('btn-shop').click();
    await expect(p.page.getByTestId('cat-effects')).toContainText('Kill Effects');
    await p.page.getByTestId('cat-effects').click();
    await p.page.locator('[data-testid="shop-grid"] [data-id="elimFx.black_hole"]').click();
    await expect(p.page.getByTestId('shop-detail')).toContainText('Rivals you eliminate are pulled into a black hole.');
    await expect(p.page.getByTestId('kill-note')).toBeVisible();
    const played = () => p.page.evaluate(() => (window as unknown as { __bbPersonalFx: { played: number } }).__bbPersonalFx.played); // preview manager count (in-game totals are separate)
    const n0 = await played();
    await p.page.getByTestId('shop-preview').click();
    await expect.poll(played, { timeout: 20_000 }).toBe(n0 + 1); // played once on the target dummy
    await p.page.waitForTimeout(600);
    await p.page.getByTestId('shop-preview').click(); // replay
    await expect.poll(played, { timeout: 20_000 }).toBe(n0 + 2);
    expect(errors).toEqual([]);
    await p.close();
    // Turkish labels.
    const tr = await newPlayer(browser, 'KillShopTR', {}, 'tr');
    await tr.page.getByTestId('btn-shop').click();
    await expect(tr.page.getByTestId('cat-effects')).toContainText('Rakip Yok Etme Efektleri');
    await tr.page.getByTestId('cat-effects').click();
    await tr.page.locator('[data-testid="shop-grid"] [data-id="elimFx.black_hole"]').click();
    await expect(tr.page.getByTestId('shop-detail')).toContainText('Elediğin rakipler kara deliğe çekilir.');
    await tr.close();
  });

  test('Item Shop: buy with demo coins (confirm), balance drops, equip, cannot buy twice, survives reload; Locker shows it', async ({ browser }) => {
    const p = await newPlayer(browser, 'Shopper');
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.getByTestId('btn-shop').click();
    await expect(p.page.getByTestId('item-shop')).toBeVisible();
    await p.page.getByTestId('cat-costumes').click();
    const tile = p.page.locator('[data-testid="shop-grid"] [data-id="costume.zombie"]');
    await tile.click();
    const price = Number((await p.page.getByTestId('shop-buy').textContent())!.replace(/[^0-9]/g, ''));
    expect(price).toBeGreaterThan(0);
    await p.page.getByTestId('shop-buy').click();
    await expect(p.page.getByTestId('confirm-buy')).toBeVisible();
    await p.page.getByTestId('confirm-buy-ok').click();
    // The first costume also unlocks achievement tiers (Fashion Icon, Collector) → their coins are added once.
    await expect(p.page.getByTestId('celebration').first()).toBeVisible();
    const bonus = async () => {
      const sv = await p.page.evaluate(() => JSON.parse(localStorage.getItem('bb-demo-save')!));
      const buy = sv.wallet.ledger.filter((e: { tx: string; delta: number }) => e.tx.startsWith('buy:'));
      expect(buy).toEqual([expect.objectContaining({ tx: 'buy:costume.zombie', delta: -price })]);
      return sv.wallet.ledger.filter((e: { delta: number; reason: string }) => e.delta > 0 && ['achievement', 'level', 'collection'].includes(e.reason)).reduce((a: number, e: { delta: number }) => a + e.delta, 0) as number;
    };
    const extra = await bonus();
    expect(extra).toBeGreaterThan(0);
    await expect(p.page.getByTestId('coins').first()).toHaveAttribute('data-coins', String(10_000 - price + extra));
    await expect(p.page.getByTestId('shop-buy')).toHaveCount(0); // owned → no buy button any more
    await p.page.getByTestId('shop-equip').click();
    await expect(tile).toHaveAttribute('data-state', 'equipped');
    // Search + rarity filter work.
    await p.page.getByTestId('cat-effects').click();
    await p.page.getByTestId('shop-search').fill('black');
    await expect(p.page.locator('[data-testid="shop-grid"] [data-testid="item-tile"]')).toHaveCount(1);
    await p.page.getByTestId('shop-search').fill('');
    await p.page.getByTestId('shop-rarity').selectOption('mythic');
    for (const t of await p.page.locator('[data-testid="shop-grid"] [data-testid="item-tile"]').all()) await expect(t).toHaveClass(/r-mythic/);
    // Reload: still owned + equipped, balance kept.
    await p.page.reload();
    await p.page.getByTestId('btn-locker').click();
    await expect(p.page.getByTestId('coins').first()).toHaveAttribute('data-coins', String(10_000 - price + extra)); // no second payout
    await p.page.getByTestId('locker-slot-costume').click();
    await expect(p.page.locator('[data-testid="locker-grid"] [data-id="costume.zombie"]')).toHaveAttribute('data-state', 'equipped');
    const save = await p.page.evaluate(() => JSON.parse(localStorage.getItem('bb-demo-save')!));
    expect(save.wallet.coins).toBe(10_000 - price + extra);
    expect(save.cosmetics.loadout.costume).toBe('costume.zombie');
    expect(errors).toEqual([]);
    await p.close();
  });

  test('match rewards: a finished bot match pays reduced demo coins + XP once, shows the reward screen and advances missions', async ({ browser }) => {
    test.setTimeout(600_000);
    const p = await newPlayer(browser, 'Rewarded');
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    expect((await p.page.evaluate(() => JSON.parse(localStorage.getItem('bb-demo-save')!))).wallet.coins).toBe(10000);
    await p.page.getByTestId('btn-practice').click();
    await p.page.getByTestId('practice-bots').fill('1');
    await p.page.getByTestId('practice-start').click();
    await expect(p.page.getByTestId('game-over')).toBeVisible({ timeout: 540_000 });
    const panel = p.page.getByTestId('match-rewards');
    await expect(panel).toBeVisible({ timeout: 10_000 });
    const coins = Number(await panel.getAttribute('data-coins'));
    const xp = Number(await panel.getAttribute('data-xp'));
    expect(xp).toBeGreaterThan(0);
    await expect(p.page.getByTestId('celebration').first()).toBeVisible(); // first-match bonus / achievement
    const save1 = await p.page.evaluate(() => JSON.parse(localStorage.getItem('bb-demo-save')!));
    expect(save1.processed).toHaveLength(1);
    expect(save1.wallet.coins).toBe(10000 + coins);
    expect(save1.stats.matches).toBe(1);
    expect(save1.stats.practiceMatches).toBe(1);
    // Buttons stay usable while celebrations show (they are banners, not modal).
    await p.page.getByTestId('game-over').getByRole('button', { name: 'Leave' }).click();
    await p.page.getByTestId('btn-missions').click();
    await expect(p.page.getByTestId('missions')).toBeVisible();
    await expect(p.page.getByTestId('mission')).toHaveCount(6);
    const save2 = await p.page.evaluate(() => JSON.parse(localStorage.getItem('bb-demo-save')!));
    expect(save2.wallet.coins).toBe(save1.wallet.coins); // nothing paid twice
    await p.page.getByTestId('royale-back').click();
    await p.page.getByTestId('btn-achievements').click();
    await expect(p.page.locator('[data-testid="achievement"][data-id="the_original"]')).toHaveAttribute('data-tier', '1');
    // Profile shows the local stats; the home player card shows the level.
    await p.page.getByTestId('royale-back').click();
    const lvl = Number(await p.page.getByTestId('player-card').getAttribute('data-level'));
    expect(lvl).toBeGreaterThanOrEqual(1);
    expect(save1.progression.claimedLevels.length).toBe(lvl - 1); // every reached level paid exactly once
    await p.page.getByTestId('btn-profile').click();
    await expect(p.page.getByTestId('profile-stats')).toHaveAttribute('data-matches', '1');
    expect(errors).toEqual([]);
    await p.close();
  });
});

