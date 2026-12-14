import { create } from 'zustand';
import { levelFromXp, type Loadout } from '@bb/shared';
import { data } from '../data';
import { SAVE_KEY, type DemoSave } from '../data/save';

/**
 * UI view of the demo profile. Components read this store; changes go through the data layer
 * (`data.*` repositories / services), which notifies the store. Components never touch storage.
 */
interface ProfileView {
  save: DemoSave;
  coins: number;
  level: number;
  xpInto: number;
  xpNeed: number;
  loadout: Loadout;
  owned: (id: string) => boolean;
  persistent: boolean;
}

const view = (save: DemoSave): ProfileView => {
  const lv = levelFromXp(save.progression.xp);
  return {
    save,
    coins: save.wallet.coins,
    level: lv.level,
    xpInto: lv.into,
    xpNeed: lv.need,
    loadout: save.cosmetics.loadout,
    owned: (id: string) => id in save.inventory.owned,
    persistent: data.tx.persistent,
  };
};

export const useProfile = create<ProfileView>(() => view(data.tx.snapshot()));
data.backend.subscribe((doc) => useProfile.setState(view(structuredClone(doc))));

// Other tabs: pick up their changes (purchases, rewards) when the save changes underneath us.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key === SAVE_KEY) data.backend.refresh();
  });
