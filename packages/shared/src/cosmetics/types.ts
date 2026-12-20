/**
 * Cosmetics (Party Royale). Purely visual: nothing here may change speed, hitbox, physical support,
 * stamina, push power or any other game rule. The server only validates that a loadout is made of real
 * catalog ids in the right slots and that the combination is allowed.
 */

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic';
export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

/** Equippable slots — one item each (a loadout). */
export const SLOTS = [
  'skin',
  'hair',
  'hairColor',
  'face',
  'top',
  'bottom',
  'shoes',
  'hat',
  'glasses',
  'mask',
  'back',
  'wings',
  'costume',
  'walk',
  'run',
  'push',
  'trail',
  'elimFx',
  'victory',
  'emote',
  'title',
  'banner',
] as const;
export type Slot = (typeof SLOTS)[number];

/** Shop/locker categories (several slots per category). */
export type ShopCategory =
  | 'featured'
  | 'skins'
  | 'outfits'
  | 'accessories'
  | 'costumes'
  | 'effects'
  | 'walking'
  | 'running'
  | 'trails'
  | 'pushes'
  | 'victories'
  | 'emotes'
  | 'bundles'
  | 'profile';

export const SLOT_CATEGORY: Record<Slot, Exclude<ShopCategory, 'featured' | 'bundles'>> = {
  skin: 'skins',
  hair: 'skins',
  hairColor: 'skins',
  face: 'skins',
  top: 'outfits',
  bottom: 'outfits',
  shoes: 'outfits',
  hat: 'accessories',
  glasses: 'accessories',
  mask: 'accessories',
  back: 'accessories',
  wings: 'accessories',
  costume: 'costumes',
  walk: 'walking',
  run: 'running',
  push: 'pushes',
  trail: 'trails',
  elimFx: 'effects',
  victory: 'victories',
  emote: 'emotes',
  title: 'profile',
  banner: 'profile',
};

export type EffectCollection = 'elemental' | 'cosmic' | 'funny' | 'digital' | 'magic' | 'luxury' | 'cartoon' | 'mystery' | 'signature';

export interface Unlock {
  /** Earned at this player level (level reward), not sold. */
  level?: number;
  /** Earned by an achievement tier, not sold. */
  achievement?: string;
}

export interface CosmeticItem {
  /** Unique id `<slot>.<key>` (a-z, 0-9, _). */
  id: string;
  slot: Slot;
  name: string;
  rarity: Rarity;
  /** Block Coins (demo). 0 = free starter item. */
  price: number;
  /** Free for everybody (starter set). */
  free?: boolean;
  /** Not sold: earned via level / achievement. */
  unlock?: Unlock;
  /** False = not built yet → never purchasable, never equippable, hidden from the shop. */
  ready: boolean;
  collection?: EffectCollection | string;
  /** Short description (EN / TR). */
  desc?: { en: string; tr: string };
  /** Slots that must be empty while this is equipped (compatibility rules). */
  blocks?: Slot[];
  /** Visual parameters the client renderer reads (colours etc.) — never game data. */
  data?: Record<string, string | number | boolean>;
  /** Shown in the Featured tab. */
  featured?: boolean;
  /** Extra items that come with this one (a character's signature kill effect): granted in the same purchase. */
  grants?: string[];
  /** Not sold alone: comes with this item (e.g. a costume's signature kill effect). */
  grantedBy?: string;
}

export interface Bundle {
  id: string;
  name: string;
  rarity: Rarity;
  items: string[];
  /** Discount on the not-yet-owned items (0.25 = 25 % off). */
  discount: number;
  desc: { en: string; tr: string };
}

export type Loadout = Record<Slot, string | null>;
