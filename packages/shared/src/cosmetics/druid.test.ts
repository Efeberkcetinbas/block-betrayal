import { describe, expect, it } from 'vitest';
import { CATALOG, itemById, purchasable } from './catalog';
import { DEFAULT_LOADOUT, equip, signatureKillFx, validateLoadout } from './loadout';
import { killFxOfLook, publicLook } from './kill';
import { loadoutIds } from './loadout';

/** Emerald Druid: a cosmetic character costume with its own signature kill effect. */
describe('Emerald Druid costume + Emerald Spirit kill effect', () => {
  const costume = itemById('costume.emerald_druid')!;
  const fx = itemById('elimFx.emerald_spirit')!;

  it('both items are built; the costume is sold and grants the effect; the effect is never sold alone', () => {
    expect(costume).toMatchObject({ slot: 'costume', ready: true, rarity: 'legendary', grants: ['elimFx.emerald_spirit'] });
    expect(purchasable(costume)).toBe(true);
    expect(costume.price).toBeGreaterThan(0);
    expect(fx).toMatchObject({ slot: 'elimFx', ready: true, collection: 'signature', grantedBy: 'costume.emerald_druid', price: 0 });
    expect(purchasable(fx)).toBe(false);
    expect(signatureKillFx('costume.emerald_druid')).toBe('elimFx.emerald_spirit');
    expect(signatureKillFx('costume.dark_wizard')).toBeNull();
    // Only cosmetic data: no gameplay field on the items.
    for (const x of [costume, fx]) expect(Object.keys(x).sort()).toEqual(expect.arrayContaining(['id', 'slot', 'name', 'rarity', 'price', 'ready']));
    expect(CATALOG.filter((x) => x.grants?.length).map((x) => x.id)).toEqual(['costume.emerald_druid']);
  });

  it('equipping the costume equips its kill effect when the standard one is equipped; another effect is kept', () => {
    const l = equip({ ...DEFAULT_LOADOUT }, 'costume', 'costume.emerald_druid');
    expect(l.elimFx).toBe('elimFx.emerald_spirit');
    expect(validateLoadout(l)).toEqual({ ok: true });
    for (const s of ['hair', 'hat', 'top', 'bottom', 'shoes', 'mask', 'glasses', 'back'] as const) expect(l[s]).toBeNull();
    const own = equip(equip({ ...DEFAULT_LOADOUT }, 'elimFx', 'elimFx.black_hole'), 'costume', 'costume.emerald_druid');
    expect(own.elimFx).toBe('elimFx.black_hole');
  });

  it('taking the costume off (other costume, none, or an item it blocks) puts the standard kill effect back; it can still be equipped alone', () => {
    const druid = equip({ ...DEFAULT_LOADOUT }, 'costume', 'costume.emerald_druid');
    expect(equip(druid, 'costume', 'costume.viking').elimFx).toBe(DEFAULT_LOADOUT.elimFx);
    expect(equip(druid, 'costume', null).elimFx).toBe(DEFAULT_LOADOUT.elimFx);
    const hat = equip(druid, 'hat', 'hat.cap');
    expect(hat.costume).toBeNull();
    expect(hat.elimFx).toBe(DEFAULT_LOADOUT.elimFx);
    const alone = equip({ ...DEFAULT_LOADOUT }, 'elimFx', 'elimFx.emerald_spirit');
    expect(alone.elimFx).toBe('elimFx.emerald_spirit');
    expect(validateLoadout(alone)).toEqual({ ok: true });
    // Re-equipping the effect after the costume is gone keeps it.
    expect(equip(equip(druid, 'costume', null), 'elimFx', 'elimFx.emerald_spirit').elimFx).toBe('elimFx.emerald_spirit');
  });

  it('network form: the public look shows the costume, the kill effect stays private; the server picks Emerald Spirit as this player\'s kill effect', () => {
    const ids = loadoutIds(equip({ ...DEFAULT_LOADOUT }, 'costume', 'costume.emerald_druid'));
    expect(publicLook(ids)).toContain('costume.emerald_druid');
    expect(publicLook(ids)).not.toContain('elimFx.emerald_spirit');
    expect(killFxOfLook(ids)).toBe('elimFx.emerald_spirit');
  });
});
