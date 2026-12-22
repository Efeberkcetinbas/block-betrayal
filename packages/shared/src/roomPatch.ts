/**
 * P15.19 room patches: during a running Block Brawl (FINAL_DUEL → FINAL_DUEL, up to 5 broadcasts a second) the
 * server sends a P15 client only the top-level fields that changed since the previous broadcast, and only the
 * players that changed. The client rebuilds the exact same state the full broadcast would have been (same object
 * shape, same values) — a pure transport compression of PUBLIC state; it never adds or reveals anything.
 *
 * Safety rules (server, createServer.ts): a patch only goes to a socket that received the previous broadcast of the
 * room (full or patch) and speaks PROTOCOL_VERSION ≥ 2; everyone else (older clients, newcomers, a socket that just
 * got a direct full state) gets the full state as before.
 */
import type { PublicPlayer, PublicRoomState } from './types';

export interface RoomPatch {
  /** Top-level fields that changed (value replaces the old one). `players` only when the list itself changed. */
  set: Record<string, unknown>;
  /** Top-level fields that disappeared. */
  del?: string[];
  /** Changed players (same ids in the same order as before): replace the player with that id. */
  pl?: PublicPlayer[];
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The patch from `prev` to `next`, or null if a patch would not be clearly smaller than the full state. */
export function roomPatch(prev: PublicRoomState, next: PublicRoomState): RoomPatch | null {
  const a = prev as unknown as Record<string, unknown>;
  const b = next as unknown as Record<string, unknown>;
  const set: Record<string, unknown> = {};
  const del: string[] = [];
  let pl: PublicPlayer[] | undefined;
  for (const k of Object.keys(b)) {
    if (k === 'players') continue;
    if (!(k in a) || !same(a[k], b[k])) set[k] = b[k];
  }
  for (const k of Object.keys(a)) if (!(k in b)) del.push(k);
  const pa = prev.players;
  const pb = next.players;
  if (pa.length === pb.length && pa.every((p, i) => p.id === pb[i].id)) {
    const changed = pb.filter((p, i) => !same(pa[i], p));
    if (changed.length) pl = changed;
  } else set.players = pb;
  const patch: RoomPatch = { set, ...(del.length ? { del } : {}), ...(pl ? { pl } : {}) };
  return JSON.stringify(patch).length < JSON.stringify(next).length * 0.8 ? patch : null;
}

/** Rebuilds the full state from the previous one and a patch (never mutates `base`). */
export function applyRoomPatch(base: PublicRoomState, patch: RoomPatch): PublicRoomState {
  const out = { ...(base as unknown as Record<string, unknown>), ...patch.set };
  for (const k of patch.del ?? []) delete out[k];
  if (patch.pl?.length) {
    const byId = new Map(patch.pl.map((p) => [p.id, p]));
    out.players = (out.players as PublicPlayer[]).map((p) => byId.get(p.id) ?? p);
  }
  return out as unknown as PublicRoomState;
}
