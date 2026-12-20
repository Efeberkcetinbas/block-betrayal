import { CATALOG, itemById } from './catalog';
import { SLOTS, type Loadout, type Slot } from './types';

/** Starter look: free items only. Empty accessory slots. */
export const DEFAULT_LOADOUT: Loadout = {
  skin: 'skin.peach',
  hair: 'hair.short',
  hairColor: 'hairColor.brown',
  face: 'face.happy',
  top: 'top.tee',
  bottom: 'bottom.jeans',
  shoes: 'shoes.sneakers',
  hat: null,
  glasses: null,
  mask: null,
  back: null,
  wings: null,
  costume: null,
  walk: 'walk.default',
  run: 'run.default',
  push: 'push.default',
  trail: 'trail.world',
  elimFx: 'elimFx.classic_fall',
  victory: 'victory.cheer',
  emote: 'emote.wave',
  title: 'title.newcomer',
  banner: 'banner.default',
};

/** Slots that must never be empty (the character needs a body / a default animation). */
export const REQUIRED_SLOTS: Slot[] = ['skin', 'hair', 'hairColor', 'face', 'top', 'bottom', 'shoes', 'walk', 'run', 'push', 'trail', 'elimFx', 'victory', 'emote', 'title', 'banner'];

/** Slots emptied by an equipped item's rules (e.g. a costume replaces hair / top / bottom / shoes). */
export function blockedSlots(l: Loadout): Set<Slot> {
  const out = new Set<Slot>();
  for (const s of SLOTS) {
    const id = l[s];
    if (id) for (const b of itemById(id)?.blocks ?? []) out.add(b);
  }
  return out;
}

export type LoadoutError = 'UNKNOWN_ITEM' | 'WRONG_SLOT' | 'NOT_AVAILABLE' | 'MISSING_REQUIRED' | 'INCOMPATIBLE';

/**
 * Server + client validation of a loadout: every id must exist in the catalog, sit in its own slot and
 * be built; required slots filled; compatibility rules (`blocks`) respected.
 * NOTE (demo): ownership cannot be verified securely without a database — see docs/COSMETICS.md.
 */
export function validateLoadout(l: Loadout): { ok: true } | { ok: false; error: LoadoutError; slot: Slot } {
  const blocked = blockedSlots(l);
  for (const slot of SLOTS) {
    const id = l[slot];
    if (id === null) {
      if (REQUIRED_SLOTS.includes(slot) && !blocked.has(slot)) return { ok: false, error: 'MISSING_REQUIRED', slot };
      continue;
    }
    const item = itemById(id);
    if (!item) return { ok: false, error: 'UNKNOWN_ITEM', slot };
    if (item.slot !== slot) return { ok: false, error: 'WRONG_SLOT', slot };
    if (!item.ready) return { ok: false, error: 'NOT_AVAILABLE', slot };
  }
  for (const slot of SLOTS) {
    const id = l[slot];
    if (!id) continue;
    for (const b of itemById(id)!.blocks ?? []) if (l[b] !== null) return { ok: false, error: 'INCOMPATIBLE', slot: b };
  }
  return { ok: true };
}

/**
 * Repairs a loadout (corrupt save, removed or unbuilt item, rule change): unknown / wrong-slot / unbuilt
 * ids fall back to the default for required slots or to empty; items blocked by an equipped item are
 * removed. The result always validates (as long as the defaults are built).
 */
export function normalizeLoadout(input: Partial<Record<string, unknown>> | null | undefined, owned?: (id: string) => boolean): Loadout {
  const out = { ...DEFAULT_LOADOUT };
  for (const slot of SLOTS) {
    const v = input?.[slot];
    if (v === null) {
      // Empty: fine for optional slots; a required slot stays empty only if an equipped item blocks it (below).
      out[slot] = null;
      continue;
    }
    if (typeof v !== 'string') continue;
    const item = itemById(v);
    if (item && item.slot === slot && item.ready && (!owned || item.free || owned(item.id))) out[slot] = v;
    else out[slot] = REQUIRED_SLOTS.includes(slot) || DEFAULT_LOADOUT[slot] ? fallback(slot) : null;
  }
  // Defaults must be usable even if a default item is not built yet.
  for (const slot of SLOTS) if (out[slot] && !itemById(out[slot]!)?.ready) out[slot] = fallback(slot);
  // Costumes / masks / wings win over what they block (newest rules first, deterministic order).
  for (const slot of ['costume', 'mask', 'back', 'wings'] as Slot[]) {
    const id = out[slot];
    if (!id) continue;
    for (const b of itemById(id)!.blocks ?? []) if (b !== slot) out[b] = null;
  }
  // Required slots left empty without a blocking item get their default again.
  const blocked = blockedSlots(out);
  for (const slot of REQUIRED_SLOTS) if (out[slot] === null && !blocked.has(slot)) out[slot] = fallback(slot);
  return out;
}

/** First built free item of a slot (or null). */
function fallback(slot: Slot): string | null {
  const def = DEFAULT_LOADOUT[slot];
  if (def && itemById(def)?.ready) return def;
  return CATALOG.find((x) => x.slot === slot && x.ready && x.free)?.id ?? null;
}

/** Equip an item (or clear a slot) and resolve conflicts: what it blocks is unequipped, and anything that blocks it. */
export function equip(l: Loadout, slot: Slot, id: string | null): Loadout {
  const next = { ...l, [slot]: id };
  if (id) {
    for (const b of itemById(id)?.blocks ?? []) next[b] = null;
    for (const s of SLOTS) {
      const other = next[s];
      if (other && s !== slot && itemById(other)?.blocks?.includes(slot)) next[s] = null;
    }
  }
  const blocked = blockedSlots(next);
  for (const s of REQUIRED_SLOTS) if (!next[s] && !blocked.has(s)) next[s] = fallback(s);
  if (next.costume !== l.costume) signatureFollowsCostume(l.costume, next);
  return next;
}

/** A costume's signature kill effect (e.g. the Emerald Druid's Emerald Spirit), if it has one. */
export const signatureKillFx = (costume: string | null | undefined): string | null =>
  (costume && itemById(costume)?.grants?.find((g) => itemById(g)?.slot === 'elimFx')) || null;

/**
 * A costume's signature kill effect is equipped with it when the kill effect is still the standard one, and
 * goes back to the standard one when that costume is taken off (it can still be equipped on its own afterwards).
 */
function signatureFollowsCostume(prevCostume: string | null, next: Loadout) {
  const old = signatureKillFx(prevCostume);
  if (old && next.elimFx === old) next.elimFx = fallback('elimFx');
  const fx = signatureKillFx(next.costume);
  if (fx && (!next.elimFx || next.elimFx === DEFAULT_LOADOUT.elimFx)) next.elimFx = fx;
}

/** Loadout from a list of ids (network form). Null if two ids target the same slot or an id is unknown. */
export function loadoutFromIds(ids: readonly string[]): Loadout | null {
  const out = Object.fromEntries(SLOTS.map((s) => [s, null])) as Loadout;
  for (const id of ids) {
    const item = itemById(id);
    if (!item || out[item.slot] !== null) return null;
    out[item.slot] = id;
  }
  return out;
}

/** Network form of a loadout: the non-empty ids. */
export const loadoutIds = (l: Loadout): string[] => SLOTS.map((s) => l[s]).filter((x): x is string => !!x);

/**
 * Random look for bots (presentation RNG, never the game RNG). Built, sellable or free items only;
 * accessories with some probability; conflicts resolved by the rules.
 */
export function randomLoadout(rng: (max: number) => number): Loadout {
  const pick = (slot: Slot, chance = 1): string | null => {
    if (chance < 1 && rng(1000) >= chance * 1000) return null;
    const pool = CATALOG.filter((x) => x.slot === slot && x.ready && !x.unlock);
    return pool.length ? pool[rng(pool.length)].id : null;
  };
  let l: Loadout = { ...DEFAULT_LOADOUT };
  for (const s of ['skin', 'hair', 'hairColor', 'face', 'top', 'bottom', 'shoes', 'walk', 'run', 'push', 'elimFx', 'victory', 'emote'] as Slot[]) l[s] = pick(s) ?? l[s];
  l.hat = pick('hat', 0.35);
  l.glasses = pick('glasses', 0.25);
  l.mask = pick('mask', 0.08);
  l.back = pick('back', 0.2);
  l.wings = pick('wings', 0.1);
  l.costume = pick('costume', 0.2);
  l = normalizeLoadout(l);
  return l;
}
