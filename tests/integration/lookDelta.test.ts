import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { C2S, DEFAULT_LOADOUT, equip, loadoutIds, publicLook, S2C, type PublicRoomState } from '@bb/shared';
import { FAST, makeRoom, startServer, type TestClient } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

/**
 * P14.12 look delta with real Socket.IO clients: what is actually on the wire (raw sockets, no LookCache), and that
 * every socket entering a room — join or resume — first receives a FULL state. Test clients, not people.
 */
let server: GameServer;
let url: string;
const all: TestClient[] = [];
const raws: Socket[] = [];

beforeAll(async () => {
  ({ server, url } = await startServer({ timings: { ...FAST }, rateLimit: { capacity: 5000, refillPerSec: 5000 } }));
});
afterAll(async () => {
  all.forEach((c) => c.close());
  raws.forEach((s) => s.disconnect());
  await server.close();
});

function raw() {
  const s = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  raws.push(s);
  const wire: PublicRoomState[] = [];
  s.on(S2C.roomState, (st: PublicRoomState) => wire.push(JSON.parse(JSON.stringify(st))));
  const emit = (ev: string, payload: unknown) => new Promise<{ ok: boolean }>((res) => s.emit(ev, payload, res));
  return { s, wire, emit };
}
const until = async (pred: () => boolean, ms = 5000) => {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 20));
  }
};
const lookOf = (i: number) => loadoutIds(equip({ ...DEFAULT_LOADOUT }, 'hat', ['hat.cap', 'hat.crown', 'hat.viking', 'hat.wizard'][i % 4]));

describe('look delta on the wire — real clients', () => {
  it('a newcomer and a resumed socket first get every look; later broadcasts carry only changed looks', async () => {
    const cs = await makeRoom(url, 3, { maxPlayers: 6 });
    all.push(...cs);
    for (const [i, c] of cs.entries()) expect((await c.emit(C2S.setCosmetics, { look: lookOf(i) })).ok).toBe(true);
    await Promise.all(cs.map((c) => c.waitFor((s) => cs.every((x, i) => s.players.find((p) => p.id === x.playerId)?.look?.join() === publicLook(lookOf(i)).join()))));

    // Join: the very first state this socket receives is full — no lookSame, every look present.
    const nb = raw();
    await new Promise<void>((r) => nb.s.once('connect', () => r()));
    expect((await nb.emit(C2S.joinRoom, { code: cs[0].code, name: 'Late' })).ok).toBe(true);
    await until(() => nb.wire.length > 0);
    const first = nb.wire[0];
    expect(first.players.length).toBe(4);
    expect(first.players.some((p) => p.lookSame)).toBe(false);
    for (const [i, c] of cs.entries()) expect(first.players.find((p) => p.id === c.playerId)!.look).toEqual(publicLook(lookOf(i)));

    // A later change: only that player's look travels; the others are flagged unchanged, and the message is smaller.
    const n0 = nb.wire.length;
    expect((await cs[1].emit(C2S.setCosmetics, { look: lookOf(3) })).ok).toBe(true);
    await until(() => nb.wire.length > n0);
    const delta = nb.wire[nb.wire.length - 1];
    expect(delta.players.find((p) => p.id === cs[1].playerId)!.look).toEqual(publicLook(lookOf(3)));
    for (const c of [cs[0], cs[2]]) {
      const p = delta.players.find((x) => x.id === c.playerId)!;
      expect(p.look).toBeUndefined();
      expect(p.lookSame).toBe(true);
    }
    expect(JSON.stringify(delta).length).toBeLessThan(JSON.stringify(first).length);
    // The regular clients (LookCache, like the real client) still see every look.
    await Promise.all(cs.map((c) => c.waitFor((s) => s.players.find((p) => p.id === cs[1].playerId)?.look?.join() === publicLook(lookOf(3)).join())));
    for (const c of cs) expect(c.state.players.find((p) => p.id === cs[2].playerId)!.look).toEqual(publicLook(lookOf(2)));

    // Resume on a fresh socket: again a full state first.
    const rs = raw();
    await new Promise<void>((r) => rs.s.once('connect', () => r()));
    expect((await rs.emit(C2S.resume, { token: cs[2].token })).ok).toBe(true);
    await until(() => rs.wire.length > 0);
    expect(rs.wire[0].players.some((p) => p.lookSame)).toBe(false);
    expect(rs.wire[0].players.find((p) => p.id === cs[1].playerId)!.look).toEqual(publicLook(lookOf(3)));
  });
});
