import { BUNDLES, bundlePrice, bundleReady, CATALOG, equip, itemById, purchasable, type Loadout, type Slot } from '@bb/shared';
import type { DataLayer } from './repositories';
import type { DemoSave } from './save';

/**
 * Demo shop service. Prices always come from the shared catalog (never from the UI); a purchase is one
 * all-or-nothing transaction (debit + grant), the same item can never be bought twice and the balance
 * can never go negative. DEMO: runs on the local save — not a secure economy (see docs/DEMO-DATA.md).
 */
export type BuyError = 'NOT_FOR_SALE' | 'OWNED' | 'INSUFFICIENT_FUNDS' | 'UNKNOWN';
export type BuyResult = { ok: true; balance: number; granted: string[]; price: number } | { ok: false; error: BuyError };

const owns = (d: DemoSave, id: string) => id in d.inventory.owned || !!itemById(id)?.free;

export function createShop(data: DataLayer) {
  return {
    async buy(itemId: string): Promise<BuyResult> {
      return data.tx.transact((d): BuyResult => {
        const item = itemById(itemId);
        if (!item) return { ok: false, error: 'UNKNOWN' };
        if (!purchasable(item)) return { ok: false, error: 'NOT_FOR_SALE' };
        if (owns(d, item.id)) return { ok: false, error: 'OWNED' };
        if (d.wallet.coins < item.price) return { ok: false, error: 'INSUFFICIENT_FUNDS' };
        const tx = `buy:${item.id}`;
        if (d.wallet.ledger.some((e) => e.tx === tx)) return { ok: false, error: 'OWNED' };
        d.wallet.coins -= item.price;
        d.wallet.ledger.push({ tx, delta: -item.price, reason: 'purchase', at: Date.now() });
        d.wallet.ledger = d.wallet.ledger.slice(-120);
        d.inventory.owned[item.id] = Date.now();
        // A costume's signature extras (its kill effect) come with it in the same transaction.
        const extras = (item.grants ?? []).filter((g) => !owns(d, g));
        for (const g of extras) d.inventory.owned[g] = Date.now();
        return { ok: true, balance: d.wallet.coins, granted: [item.id, ...extras], price: item.price };
      });
    },

    async buyBundle(bundleId: string): Promise<BuyResult> {
      return data.tx.transact((d): BuyResult => {
        const b = BUNDLES.find((x) => x.id === bundleId);
        if (!b) return { ok: false, error: 'UNKNOWN' };
        if (!bundleReady(b)) return { ok: false, error: 'NOT_FOR_SALE' };
        const rest = b.items.filter((id) => !owns(d, id) && purchasable(itemById(id)!));
        if (!rest.length) return { ok: false, error: 'OWNED' };
        const price = bundlePrice(b, (id) => owns(d, id));
        if (d.wallet.coins < price) return { ok: false, error: 'INSUFFICIENT_FUNDS' };
        const tx = `bundle:${b.id}:${rest.join(',')}`;
        if (d.wallet.ledger.some((e) => e.tx === tx)) return { ok: false, error: 'OWNED' };
        d.wallet.coins -= price;
        d.wallet.ledger.push({ tx, delta: -price, reason: 'bundle', at: Date.now() });
        d.wallet.ledger = d.wallet.ledger.slice(-120);
        for (const id of rest) d.inventory.owned[id] = Date.now();
        const extras = rest.flatMap((id) => itemById(id)?.grants ?? []).filter((g) => !owns(d, g));
        for (const g of extras) d.inventory.owned[g] = Date.now();
        return { ok: true, balance: d.wallet.coins, granted: [...rest, ...extras], price };
      });
    },

    /** Equip an owned (or free) item / clear a slot; conflicts resolved by the shared rules. */
    async equip(slot: Slot, id: string | null): Promise<Loadout> {
      const cur = await data.cosmetics.loadout();
      return data.cosmetics.setLoadout(equip(cur, slot, id));
    },
  };
}

/** Collection progress (owned / total) over built items. */
export function collectionProgress(owned: (id: string) => boolean, filter: (id: string) => boolean = () => true) {
  const items = CATALOG.filter((x) => x.ready && filter(x.id));
  const have = items.filter((x) => x.free || owned(x.id)).length;
  return { have, total: items.length, pct: items.length ? Math.round((100 * have) / items.length) : 0 };
}
