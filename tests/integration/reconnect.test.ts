import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S } from '@bb/shared';
import { makeRoom, setMoveSeconds, sleep, startServer, TestClient, toMovement } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

let server: GameServer;
let url: string;
const all: TestClient[] = [];

beforeAll(async () => {
  ({ server, url } = await startServer({ reconnectGraceMs: 1500 }));
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

describe('disconnects and reconnection', () => {
  it('shows a disconnected player, keeps the timer running and restores their own position on reconnect', async () => {
    const cs = await makeRoom(url, 3, { gridSize: 6, moveSeconds: 20 });
    all.push(...cs);
    const { destroyer } = await toMovement(cs);
    const runner = cs.find((c) => c !== destroyer)!;
    const other = cs.find((c) => c !== destroyer && c !== runner)!;
    await runner.walkTo([2.5, 2.5]);
    const before = await runner.settle();
    const deadline = other.state.phaseEndsAt;
    const oldId = runner.playerId;

    runner.socket.disconnect();
    const seen = await other.waitFor((s) => s.players.find((p) => p.id === oldId)!.connected === false);
    expect(seen.phase).toBe('MOVEMENT');
    expect(seen.phaseEndsAt).toBe(deadline); // timer not paused

    runner.moves = [];
    const r = await runner.reconnect();
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.playerId).toBe(oldId);
    const priv = await runner.waitPrivate((p) => p.round === 1 && p.role === 'runner');
    expect(priv.role).toBe('runner');
    await sleep(100);
    // The server restores the authoritative position and the last input sequence.
    expect(runner.lastMove.x).toBe(before.x);
    expect(runner.lastMove.y).toBe(before.y);
    expect(runner.lastMove.seq).toBe(before.seq);
    expect(runner.state.phaseEndsAt).toBe(deadline);
    // Movement continues from there with new sequence numbers.
    runner.predicted = { ...runner.predicted!, x: before.x, y: before.y, vx: 0, vy: 0 };
    await runner.hold(1, 0, 6);
    const after = await runner.settle();
    expect(after.x).toBeGreaterThan(before.x);
    await other.waitFor((s) => s.players.find((p) => p.id === oldId)!.connected === true);
  });

  it('rejects invalid reconnect tokens', async () => {
    const c = new TestClient(url, 'Tok');
    all.push(c);
    await c.connected();
    expect(await c.emit(C2S.resume, { token: 'a'.repeat(48) })).toEqual({ ok: false, error: 'BAD_TOKEN' });
    expect(await c.emit(C2S.resume, { token: 'nope' })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
  });

  it('removes a player after the 30s grace window (shortened in tests) and the match continues', async () => {
    const cs = await makeRoom(url, 3, { gridSize: 5 });
    all.push(...cs);
    await toMovement(cs);
    const quitter = cs[2];
    const id = quitter.playerId;
    quitter.socket.disconnect();
    const s = await cs[0].waitFor((st) => !st.players.some((p) => p.id === id), 6000);
    expect(s.players).toHaveLength(2);
    expect(['MOVEMENT', 'REVEAL', 'DESTRUCTION', 'ELIMINATION', 'ROUND_RESULT', 'ROLE_ASSIGNMENT'].includes(s.phase)).toBe(true);
  });

  it('does not freeze when the destroyer disconnects: their last target or an automatic target is used', async () => {
    const cs = await makeRoom(url, 3, { gridSize: 5 });
    all.push(...cs);
    setMoveSeconds(server, cs[0].code, 1);
    const { destroyer } = await toMovement(cs);
    destroyer.socket.disconnect();
    const others = cs.filter((c) => c !== destroyer);
    const d = await others[0].waitPhase('DESTRUCTION', 1, 8000);
    expect(d.destruction!.targets).toHaveLength(1);
    await others[0].waitPhase('ROUND_RESULT', 1);
  });

  it('cleans up empty rooms', async () => {
    const cs = await makeRoom(url, 2);
    const code = cs[0].code;
    expect(server.rooms.get(code)).toBeDefined();
    for (const c of cs) await c.emit(C2S.leaveRoom, {});
    await sleep(50);
    expect(server.rooms.get(code)).toBeUndefined();
    cs.forEach((c) => c.close());
  });

  it('a second tab resuming the same session replaces the first socket', async () => {
    const cs = await makeRoom(url, 2);
    all.push(...cs);
    const original = cs[1];
    const twin = new TestClient(url, 'Twin');
    all.push(twin);
    await twin.connected();
    const r = await twin.emit(C2S.resume, { token: original.token });
    expect(r.ok).toBe(true);
    await sleep(100);
    expect(original.socket.connected).toBe(false);
    expect(original.received.some((m) => m.event === 'room:kicked')).toBe(true);
  });
});
