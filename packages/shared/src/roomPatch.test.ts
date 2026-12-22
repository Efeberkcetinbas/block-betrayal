import { describe, expect, it } from 'vitest';
import { applyRoomPatch, roomPatch } from './roomPatch';
import { botRoom } from './sim';
import { LookCache, LookDelta } from './lookDelta';
import type { PublicRoomState } from './types';

/** P15.19: a patch rebuilds EXACTLY the state the full broadcast would have been. */
describe('room patches', () => {
  it('Brawl Royale 10: every brawl-window broadcast rebuilt from patches equals the full one; patches are much smaller', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = botRoom(10, { mode: 'brawl_royale', series: 3 }, seed, { capture: true });
      r.start();
      r.run();
      const d = new LookDelta();
      const wire = r.pub.map((s) => d.strip(s));
      const full = new LookCache();
      const fromPatches = new LookCache();
      let base: PublicRoomState = wire[0];
      fromPatches.fill(base);
      full.fill(base);
      let patched = 0;
      let bytesFull = 0;
      let bytesPatch = 0;
      for (let i = 1; i < wire.length; i++) {
        const a = wire[i - 1];
        const b = wire[i];
        const p = a.phase === 'FINAL_DUEL' && b.phase === 'FINAL_DUEL' && a.round === b.round ? roomPatch(a, b) : null;
        base = p ? applyRoomPatch(base, p) : b;
        if (p) {
          patched++;
          bytesFull += JSON.stringify(b).length;
          bytesPatch += JSON.stringify(p).length;
        }
        expect(fromPatches.fill(base)).toEqual(full.fill(b));
      }
      expect(patched).toBeGreaterThan(20);
      expect(bytesPatch).toBeLessThan(bytesFull * 0.6);
    }
  });

  it('deleted fields, changed players, a changed player list', () => {
    const r = botRoom(4, {}, 7, { capture: true });
    r.start();
    r.run();
    const a = r.pub.find((s) => s.phase === 'MOVEMENT')!;
    const b = structuredClone(a);
    b.players[1] = { ...b.players[1], alive: false };
    delete (b as Partial<PublicRoomState>).destruction;
    (b as unknown as Record<string, unknown>).serverNow = a.serverNow + 200;
    const p = roomPatch(a, b);
    if (p) {
      expect(p.pl?.map((x) => x.id)).toEqual([b.players[1].id]);
      expect(applyRoomPatch(a, p)).toEqual(b);
    }
    // A different list (someone left) is sent whole.
    const c = structuredClone(a);
    c.players = c.players.slice(1);
    const q = roomPatch(a, c);
    if (q) {
      expect(q.set.players).toEqual(c.players);
      expect(applyRoomPatch(a, q)).toEqual(c);
    }
    // The base is never mutated.
    const before = JSON.stringify(a);
    if (p) applyRoomPatch(a, p);
    expect(JSON.stringify(a)).toBe(before);
  });
});
