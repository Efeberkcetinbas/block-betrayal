import type { PublicRoomState } from './types';

/**
 * P14.12 network: room broadcasts repeated every player's full public look (~20 cosmetic ids each) in every message
 * — about two thirds of a 10-player public state. A look is now sent only when it changed since the last broadcast
 * to that room; unchanged ones carry `lookSame: true` and clients keep the last look they saw. Every socket that
 * enters a room (join, resume) receives a FULL state first, so a client always has a base to fill from.
 * Looks are public data either way; nothing secret is added or removed.
 */
export class LookDelta {
  private last = new Map<string, string>();
  strip(s: PublicRoomState): PublicRoomState {
    const seen = new Set<string>();
    const players = s.players.map((p) => {
      seen.add(p.id);
      const key = p.look ? p.look.join('|') : '';
      if (key && this.last.get(p.id) === key) {
        const { look: _omit, ...rest } = p;
        return { ...rest, lookSame: true as const };
      }
      this.last.set(p.id, key);
      return p;
    });
    for (const id of [...this.last.keys()]) if (!seen.has(id)) this.last.delete(id);
    return { ...s, players };
  }
}

/** Client side: restores `lookSame` players from the last look received for them (full states refresh it). */
export class LookCache {
  private looks = new Map<string, string[] | undefined>();
  fill(s: PublicRoomState): PublicRoomState {
    const players = s.players.map((p) => {
      if (p.lookSame) {
        const { lookSame: _flag, ...rest } = p;
        const look = this.looks.get(p.id);
        return look ? { ...rest, look } : rest;
      }
      this.looks.set(p.id, p.look);
      return p;
    });
    return { ...s, players };
  }
  /** Same as fill(), but on the received object itself (every listener of that message then sees full looks). */
  fillInPlace(s: PublicRoomState): PublicRoomState {
    for (const p of s.players) {
      if (p.lookSame) {
        delete p.lookSame;
        const look = this.looks.get(p.id);
        if (look) p.look = look;
      } else this.looks.set(p.id, p.look);
    }
    return s;
  }
  clear() {
    this.looks.clear();
  }
}
