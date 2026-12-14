import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, CATALOG, ECONOMY, LEVEL_REWARDS, levelFromXp, xpToNext, priceFor, SLOTS, RARITIES, itemById } from '@bb/shared';
import { MIGRATIONS, SAVE_KEY, SAVE_VERSION, freshSave, loadSave } from './save';
import { MemoryStore } from './storage';
import { createLocalDataLayer } from './repositories';

const layer = (initial?: string) => {
  const store = new MemoryStore();
  if (initial !== undefined) store.set(SAVE_KEY, initial);
  return { store, d: createLocalDataLayer(store, () => 1_700_000_000_000) };
};

describe('demo save: versioned, migrated, never crashes', () => {
  it('a new browser gets a demo profile with 10 000 Block Coins', async () => {
    const { d, store } = layer();
    expect(await d.wallet.balance()).toBe(ECONOMY.startCoins);
    expect(ECONOMY.startCoins).toBe(10_000);
    expect((await d.profile.get()).demo).toBe(true);
    expect(JSON.parse(store.get(SAVE_KEY)!).version).toBe(SAVE_VERSION);
  });

  it.each([
    ['garbage text', '{{{not json'],
    ['an array', '[1,2,3]'],
    ['null', 'null'],
    ['a number', '42'],
    ['empty object', '{}'],
    ['wrong types everywhere', JSON.stringify({ version: 1, wallet: { coins: 'lots', ledger: 'x' }, inventory: { owned: [1, 2], favorites: {} }, stats: { wins: -5, matches: 'many' }, quests: 7, cosmetics: { presets: 'no' } })],
    ['negative / huge / NaN numbers', JSON.stringify({ version: 1, wallet: { coins: -500 }, progression: { xp: 1e300 }, stats: { wins: Number.NaN } })],
    ['a version from the future', JSON.stringify({ version: 999, wallet: { coins: 1234 } })],
  ])('loads %s without throwing and always ends with a usable save', async (_, text) => {
    const { d } = layer(text);
    const coins = await d.wallet.balance();
    expect(Number.isInteger(coins)).toBe(true);
    expect(coins).toBeGreaterThanOrEqual(0);
    const s = d.tx.snapshot();
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.stats.wins).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(s.cosmetics.presets)).toBe(true);
    expect(Object.keys(s.achievements).sort()).toEqual(ACHIEVEMENTS.map((a) => a.id).sort());
  });

  it('keeps valid data across a save → load round trip (incl. a future version keeping known fields)', async () => {
    const { d, store } = layer();
    await d.wallet.debit('t1', 300, 'test');
    await d.inventory.grant(['hat.cap']);
    const again = createLocalDataLayer(store);
    expect(await again.wallet.balance()).toBe(ECONOMY.startCoins - 300);
    expect(await again.inventory.has('hat.cap')).toBe(true);
    const future = loadSave(JSON.stringify({ ...JSON.parse(store.get(SAVE_KEY)!), version: 7, newField: 1 }));
    expect(future.save.wallet.coins).toBe(ECONOMY.startCoins - 300);
  });

  it('migrations upgrade old documents step by step (v0 → current)', () => {
    expect(Object.keys(MIGRATIONS).map(Number).sort((a, b) => a - b)).toEqual(Array.from({ length: SAVE_VERSION }, (_, i) => i + 1));
    const old = loadSave(JSON.stringify({ wallet: { coins: 777 }, inventory: { owned: { 'hat.cap': 1 } } }));
    expect(old.save.version).toBe(SAVE_VERSION);
    expect(old.save.wallet.coins).toBe(777);
    expect(old.save.inventory.owned['hat.cap']).toBe(1);
  });

  it('works without persistent storage (blocked localStorage): memory fallback', async () => {
    const { d } = layer();
    expect(d.tx.persistent).toBe(false);
    expect(await d.wallet.balance()).toBe(ECONOMY.startCoins);
  });
});

describe('wallet / inventory / presets rules', () => {
  it('balance never goes negative, bad amounts rejected, the same transaction id applies once', async () => {
    const { d } = layer();
    expect(await d.wallet.debit('big', ECONOMY.startCoins + 1, 'x')).toEqual({ ok: false, error: 'INSUFFICIENT_FUNDS' });
    expect(await d.wallet.debit('neg', -5, 'x')).toEqual({ ok: false, error: 'BAD_AMOUNT' });
    expect(await d.wallet.credit('frac', 1.5, 'x')).toEqual({ ok: false, error: 'BAD_AMOUNT' });
    expect(await d.wallet.debit('a', 1000, 'x')).toEqual({ ok: true, balance: ECONOMY.startCoins - 1000 });
    expect(await d.wallet.debit('a', 1000, 'x')).toEqual({ ok: false, error: 'DUPLICATE_TX' });
    expect(await d.wallet.credit('r', 50, 'x')).toEqual({ ok: true, balance: ECONOMY.startCoins - 950 });
    expect(await d.wallet.credit('r', 50, 'x')).toEqual({ ok: false, error: 'DUPLICATE_TX' });
    expect(await d.wallet.debit('all', ECONOMY.startCoins - 950, 'x')).toEqual({ ok: true, balance: 0 });
    expect(await d.wallet.debit('more', 1, 'x')).toEqual({ ok: false, error: 'INSUFFICIENT_FUNDS' });
  });

  it('a failing transaction writes nothing (all-or-nothing)', async () => {
    const { d } = layer();
    await expect(
      d.tx.transact((doc) => {
        doc.wallet.coins = 0;
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await d.wallet.balance()).toBe(ECONOMY.startCoins);
  });

  it('grants are idempotent, favorites toggle, presets capped at 6', async () => {
    const { d } = layer();
    expect(await d.inventory.grant(['hat.cap', 'hat.beanie'])).toEqual(['hat.cap', 'hat.beanie']);
    expect(await d.inventory.grant(['hat.cap'])).toEqual([]);
    expect(await d.inventory.toggleFavorite('hat.cap')).toBe(true);
    expect(await d.inventory.toggleFavorite('hat.cap')).toBe(false);
    const l = await d.cosmetics.loadout();
    for (let i = 0; i < 6; i++) expect(await d.cosmetics.savePreset({ name: `P${i}`, loadout: l })).not.toBeNull();
    expect(await d.cosmetics.savePreset({ name: 'P7', loadout: l })).toBeNull();
  });

  it('other tabs: a change written by another instance is not overwritten by a stale one', async () => {
    const { d, store } = layer();
    const other = createLocalDataLayer(store);
    await other.wallet.debit('tab2', 2000, 'x');
    await d.wallet.debit('tab1', 1000, 'x'); // re-reads before applying
    expect(await createLocalDataLayer(store).wallet.balance()).toBe(ECONOMY.startCoins - 3000);
  });
});

describe('catalog + economy config', () => {
  it('ids are unique, well-formed and in their slot; prices sit in the rarity range; free/earned items cost 0', () => {
    const ids = new Set<string>();
    for (const x of CATALOG) {
      expect(ids.has(x.id)).toBe(false);
      ids.add(x.id);
      expect(x.id).toMatch(/^[a-zA-Z]+\.[a-z0-9_]+$/);
      expect(SLOTS).toContain(x.slot);
      expect(x.id.startsWith(`${x.slot}.`)).toBe(true);
      expect(RARITIES).toContain(x.rarity);
      if (x.free || x.unlock) expect(x.price).toBe(0);
      else {
        const [lo, hi] = ECONOMY.priceRanges[x.rarity];
        expect(x.price).toBeGreaterThanOrEqual(lo);
        expect(x.price).toBeLessThanOrEqual(hi);
      }
    }
    expect(priceFor('mythic', 4)).toBe(10_000);
  });

  it('the named catalogs are complete: 24 costumes, 80 personal elimination effects in 8 collections of 10', () => {
    expect(CATALOG.filter((x) => x.slot === 'costume')).toHaveLength(24);
    const fx = CATALOG.filter((x) => x.slot === 'elimFx' && x.collection);
    expect(fx).toHaveLength(80);
    const per = new Map<string, number>();
    fx.forEach((x) => per.set(String(x.collection), (per.get(String(x.collection)) ?? 0) + 1));
    expect([...per.values()]).toEqual([10, 10, 10, 10, 10, 10, 10, 10]);
    for (const l of LEVEL_REWARDS) expect(itemById(l.item)?.unlock?.level).toBe(l.level);
  });

  it('XP curve: fast early levels, gradually slower; levelFromXp is consistent', () => {
    expect(xpToNext(1)).toBe(100);
    for (let l = 1; l < 99; l++) expect(xpToNext(l + 1)).toBeGreaterThan(xpToNext(l));
    let total = 0;
    for (let l = 1; l < 30; l++) {
      expect(levelFromXp(total).level).toBe(l);
      total += xpToNext(l);
    }
    expect(levelFromXp(1e12).level).toBe(ECONOMY.maxLevel);
  });

  it('fresh saves are independent objects', () => {
    const a = freshSave();
    const b = freshSave();
    a.inventory.owned.x = 1;
    expect(b.inventory.owned).toEqual({});
    expect(a.profile.id).not.toBe(b.profile.id);
  });
});
