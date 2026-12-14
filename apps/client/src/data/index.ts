import { createLocalDataLayer } from './repositories';
import { createShop } from './services';
import { createRewards } from './rewards';
import { LocalStorageStore } from './storage';

/**
 * The app's data layer. Demo build: a local document per browser (see save.ts). Swapping to a server
 * implementation later means providing another `DataLayer` here — the UI does not change.
 */
export const data = createLocalDataLayer(new LocalStorageStore());
export const rewards = createRewards(data);
const baseShop = createShop(data);
/** Purchases also check purchase-based achievements (Collector, Fashion Icon) and collection rewards. */
export const shop = {
  ...baseShop,
  async buy(id: string) {
    const r = await baseShop.buy(id);
    if (r.ok) afterPurchase();
    return r;
  },
  async buyBundle(id: string) {
    const r = await baseShop.buyBundle(id);
    if (r.ok) afterPurchase();
    return r;
  },
};
type AfterPurchase = Awaited<ReturnType<typeof rewards.afterPurchase>>;
let purchaseListener: ((r: AfterPurchase) => void) | null = null;
/** The UI registers how to celebrate unlocks (keeps the data layer free of UI imports). */
export const onPurchaseRewards = (fn: (r: AfterPurchase) => void) => (purchaseListener = fn);
function afterPurchase() {
  void rewards.afterPurchase().then((r) => {
    if (r.achievements.length || r.collections.length || r.levelUps.length) purchaseListener?.(r);
  });
}
export type { DataLayer } from './repositories';
