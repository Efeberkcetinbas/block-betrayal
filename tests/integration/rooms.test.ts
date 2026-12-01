import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, type RoomSummary } from '@bb/shared';
import { makeRoom, setMoveSeconds, startServer, TestClient, toMovement } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

let server: GameServer;
let url: string;
const all: TestClient[] = [];
const track = <T extends TestClient[]>(cs: T) => (all.push(...cs), cs);

beforeAll(async () => {
  ({ server, url } = await startServer());
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

describe('room system (real socket.io clients)', () => {
  it('two real clients join the same room and see each other', async () => {
    const [a, b] = track(await makeRoom(url, 2));
    expect(a.code).toHaveLength(6);
    expect(b.code).toBe(a.code);
    expect(a.state.players.map((p) => p.name).sort()).toEqual(['P1', 'P2']);
    expect(b.state.players.find((p) => p.id === a.playerId)?.isHost).toBe(true);
  });

  it('ten real clients join one room; the 11th is rejected with ROOM_FULL', async () => {
    const clients = track(await makeRoom(url, 10));
    for (const c of clients) expect(c.state.players).toHaveLength(10);
    const eleventh = track([new TestClient(url, 'Late11')])[0];
    const r = await eleventh.join(clients[0].code);
    expect(r).toEqual({ ok: false, error: 'ROOM_FULL' });
    expect(server.rooms.get(clients[0].code)!.members.size).toBe(10);
  });

  it('ten real clients play a full round and are all resolved by the server', async () => {
    const clients = track(await makeRoom(url, 10, { gridSize: 8 }));
    setMoveSeconds(server, clients[0].code, 3);
    const { destroyers } = await toMovement(clients);
    expect(destroyers).toHaveLength(1);
    // All ten move at the same time with real-time inputs.
    await Promise.all(clients.map((c, i) => c.hold(i % 2 ? 0.6 : -0.6, i % 3 ? 0.5 : -0.5, 20, i % 4 === 0)));
    const finals = await Promise.all(clients.map((c) => c.settle()));
    await Promise.all(clients.map((c) => c.waitPhase('ROUND_RESULT', 1)));
    const results = clients.map((c) => c.state.destruction);
    expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(results[0]!.targets).toHaveLength(1);
    const reveal = clients[0].states.find((s) => s.phase === 'REVEAL')!.reveal!;
    clients.forEach((c, i) => expect(reveal.finals[c.playerId]).toEqual([finals[i].x, finals[i].y]));
  });

  it('runs several rooms at the same time without mixing state', async () => {
    const roomA = track(await makeRoom(url, 3));
    const roomB = track(await makeRoom(url, 2));
    expect(roomA[0].code).not.toBe(roomB[0].code);
    await toMovement(roomA);
    // Room B is untouched by room A's match.
    expect(roomB[0].state.phase).toBe('LOBBY');
    const idsA = new Set(roomA[0].state.players.map((p) => p.id));
    for (const c of roomB) {
      for (const s of c.states) for (const p of s.players) expect(idsA.has(p.id)).toBe(false);
      for (const s of c.states) expect(s.code).toBe(roomB[0].code);
    }
    await toMovement(roomB);
    expect(roomA[0].state.code).not.toBe(roomB[0].state.code);
  });

  it('rejects unknown rooms, bad names and malformed payloads', async () => {
    const c = track([new TestClient(url, 'X')])[0];
    await c.connected();
    expect(await c.emit(C2S.joinRoom, { code: 'ZZZZZZ', name: 'Valid' })).toEqual({ ok: false, error: 'ROOM_NOT_FOUND' });
    expect(await c.emit(C2S.createRoom, { name: 'a' })).toEqual({ ok: false, error: 'BAD_NAME' });
    expect(await c.emit(C2S.createRoom, { name: 'x'.repeat(40) })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c.emit(C2S.createRoom, { name: 'Valid', role: 'destroyer' })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c.emit(C2S.joinRoom, { code: 12, name: 'Valid' })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c.emit(C2S.setReady, { ready: true })).toEqual({ ok: false, error: 'NOT_IN_ROOM' });
  });

  it('only the host can change settings or start, and host passes on when the host leaves', async () => {
    const [host, guest, third] = track(await makeRoom(url, 3));
    expect(await guest.emit(C2S.updateSettings, { settings: { map: 'lava' } })).toEqual({ ok: false, error: 'NOT_HOST' });
    expect(await guest.emit(C2S.startMatch, {})).toEqual({ ok: false, error: 'NOT_HOST' });
    expect((await host.emit(C2S.updateSettings, { settings: { map: 'lava', gridSize: 6 } })).ok).toBe(true);
    await guest.waitFor((s) => s.settings.map === 'lava' && s.gridSize === 6);
    await host.emit(C2S.leaveRoom, {});
    const s = await guest.waitFor((st) => st.players.length === 2);
    expect(s.hostId).toBe(guest.playerId);
    expect(third.state.hostId ?? s.hostId).toBe(guest.playerId);
  });

  it('lists public rooms, hides private rooms, and quick play joins an open room', async () => {
    const pub = track([new TestClient(url, 'Pub')])[0];
    await pub.create({ isPrivate: false });
    const priv = track([new TestClient(url, 'Priv')])[0];
    await priv.create({ isPrivate: true });
    const looker = track([new TestClient(url, 'Look')])[0];
    await looker.connected();
    const list = await looker.emit<RoomSummary[]>(C2S.listRooms, {});
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    const codes = list.data.map((r) => r.code);
    expect(codes).toContain(pub.code);
    expect(codes).not.toContain(priv.code);
    const qp = await looker.emit<{ code: string }>(C2S.quickPlay, { name: 'Quick' });
    expect(qp.ok).toBe(true);
    if (qp.ok) expect(server.rooms.get(qp.data.code)!.settings.isPrivate).toBe(false);
  });

  it('late joiners during a match wait as spectators and are not part of the match', async () => {
    const clients = track(await makeRoom(url, 2, { maxPlayers: 4 }));
    await toMovement(clients);
    const late = track([new TestClient(url, 'Spec')])[0];
    const r = await late.join(clients[0].code);
    expect(r.ok).toBe(true);
    const me = (await late.waitFor((s) => s.players.length === 3)).players.find((p) => p.id === late.playerId)!;
    expect(me.inMatch).toBe(false);
    expect(me.alive).toBe(false);
    const lockAttempt = await late.emit(C2S.moveInput, { round: 1, inputs: [{ s: 1, x: 1, y: 0, r: false }] });
    expect(lockAttempt).toEqual({ ok: false, error: 'NOT_IN_MATCH' });
  });

  it('serves a health check endpoint', async () => {
    const res = await fetch(`${url}/health`);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
  });
});

