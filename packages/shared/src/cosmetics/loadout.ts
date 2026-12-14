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
export const REQUIRED_SLOTS: Slot[] = ['skin', 'face', 'walk', 'run', 'push', 'trail', 'elimFx', 'victory', 'emote', 'title', 'banner'];

export type LoadoutError = 'UNKNOWN_ITEM' | 'WRONG_SLOT' | 'NOT_AVAILABLE' | 'MISSING_REQUIRED' | 'INCOMPATIBLE';

/**
 * Server + client validation of a loadout: every id must exist in the catalog, sit in its own slot and
 * be built; required slots filled; compatibility rules (`blocks`) respected.
 * NOTE (demo): ownership cannot be verified securely without a database — see docs/COSMETICS.md.
 */
export function validateLoadout(l: Loadout): { ok: true } | { ok: false; error: LoadoutError; slot: Slot } {
  for (const slot of SLOTS) {
    const id = l[slot];
    if (id === null) {
      if (REQUIRED_SLOTS.includes(slot)) return { ok: false, error: 'MISSING_REQUIRED', slot };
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
    if (v === null && !REQUIRED_SLOTS.includes(slot)) {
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
  for (const s of REQUIRED_SLOTS) if (!next[s]) next[s] = fallback(s);
  return next;
}
