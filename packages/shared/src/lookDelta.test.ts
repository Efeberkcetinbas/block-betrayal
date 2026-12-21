import { describe, expect, it } from 'vitest';
import { LookCache, LookDelta } from './lookDelta';
import type { PublicRoomState } from './types';

const room = (looks: Record<string, string[] | undefined>) => ({ players: Object.entries(looks).map(([id, look]) => ({ id, look })) }) as unknown as PublicRoomState;

describe('P14.12 look delta (room broadcasts)', () => {
  it('sends a look once, then only when it changes; the client restores the same full state', () => {
    const d = new LookDelta();
    const c = new LookCache();
    const a = ['costume.astronaut', 'walk.robot'];
    const b = ['hat.cap'];
    const s1 = d.strip(room({ p1: a, p2: b }));
    expect(s1.players.every((p) => p.look && !p.lookSame)).toBe(true);
    expect(c.fill(s1).players.map((p) => p.look)).toEqual([a, b]);
    const s2 = d.strip(room({ p1: a, p2: b }));
    expect(s2.players.every((p) => !p.look && p.lookSame)).toBe(true);
    expect(JSON.stringify(s2).length).toBeLessThan(JSON.stringify(s1).length);
    expect(c.fill(s2).players.map((p) => p.look)).toEqual([a, b]);
    const a2 = ['costume.zombie'];
    const s3 = d.strip(room({ p1: a2, p2: b }));
    expect(s3.players[0].look).toEqual(a2);
    expect(s3.players[1].lookSame).toBe(true);
    expect(c.fill(s3).players.map((p) => p.look)).toEqual([a2, b]);
  });
  it('a player who leaves and comes back gets the full look again; in-place fill matches fill()', () => {
    const d = new LookDelta();
    d.strip(room({ p1: ['hat.cap'] }));
    d.strip(room({}));
    expect(d.strip(room({ p1: ['hat.cap'] })).players[0].look).toEqual(['hat.cap']);
    const c1 = new LookCache();
    const c2 = new LookCache();
    const full = room({ p1: ['hat.cap'] });
    c1.fill(full);
    c2.fillInPlace(room({ p1: ['hat.cap'] }));
    const same = { players: [{ id: 'p1', lookSame: true }] } as unknown as PublicRoomState;
    expect(c2.fillInPlace(JSON.parse(JSON.stringify(same)))).toEqual(c1.fill(same));
  });
});
