import { itemById } from './catalog';
import { DEFAULT_LOADOUT } from './loadout';

/**
 * Kill Effects (slot id stays `elimFx` so saved items, presets and loadouts keep working). The effect the
 * KILLER equipped is played on the players they eliminate; the default is the standard fall.
 */
export const KILL_FX_SLOT = 'elimFx' as const;
export const DEFAULT_KILL_FX = DEFAULT_LOADOUT.elimFx as string;

/** The (valid, built) kill effect of a look; anything else → the standard fall. */
export function killFxOfLook(look: readonly string[] | null | undefined): string {
  const id = look?.find((x) => x.startsWith(`${KILL_FX_SLOT}.`));
  const it = id ? itemById(id) : undefined;
  return it && it.slot === KILL_FX_SLOT && it.ready ? it.id : DEFAULT_KILL_FX;
}

/** A look without its kill effect (what other players may see: the effect must not identify its owner). */
export const publicLook = (look: readonly string[]) => look.filter((x) => !x.startsWith(`${KILL_FX_SLOT}.`));

/** Deterministic 32-bit presentation seed from a string (same on server and every client). */
export function fxSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
