import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, DESTRUCTION_EFFECTS, type PublicRoomState } from '@bb/shared';
import { FAST, makeRoom, setMoveSeconds, startServer, TestClient, toMovement } from './helpers';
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

const states = (c: TestClient) => c.received.filter((r) => r.event === 'room:state').map((r) => ({ s: r.payload as PublicRoomState, at: r.at }));

describe('destruction effects & moments over the network (real socket.io clients)', () => {
  it('every client — players and a spectator — gets the SAME effect, only from REVEAL; moments only at ROUND_RESULT', async () => {
    const cs = track(await makeRoom(url, 3, { gridSize: 6 }));
    setMoveSeconds(server, cs[0].code, 2);
    await toMovement(cs);
    const spectator = track([new TestClient(url, 'Watcher')])[0];
    expect((await spectator.join(cs[0].code)).ok).toBe(true);
    const rev = await Promise.all([...cs, spectator].map((c) => c.waitPhase('REVEAL', 1, 8000)));
    const effect = rev[0].effect!;
    expect(DESTRUCTION_EFFECTS).toContain(effect.id);
    for (const r of rev) expect(r.effect).toEqual(effect);
    await Promise.all([...cs, spectator].map((c) => c.waitPhase('ROUND_RESULT', 1, 8000)));
    for (const c of [...cs, spectator])
      for (const { s } of states(c)) {
        if (['LOBBY', 'COUNTDOWN', 'ROLE_ASSIGNMENT', 'MOVEMENT', 'FREEZE'].includes(s.phase)) expect(s.effect).toBeNull();
        if (s.phase !== 'ROUND_RESULT') expect(s.moments).toEqual([]);
        if (s.round === 1 && ['DANGER', 'COLLAPSE', 'ROUND_RESULT'].includes(s.phase)) expect(s.effect).toEqual(effect);
      }
  });

  it('a stalled / vanished client never delays the round for the others (server timeline only)', async () => {
    const cs = track(await makeRoom(url, 3, { gridSize: 6 }));
    setMoveSeconds(server, cs[0].code, 2);
    await toMovement(cs);
    // One player's connection dies mid-round without leaving (frozen tab / lost network).
    cs[2].socket.disconnect();
    const watch = cs[0];
    await watch.waitPhase('ROUND_RESULT', 1, 10_000);
    const seq = states(watch).filter(({ s }) => s.round === 1);
    const at = (p: string) => seq.find(({ s }) => s.phase === p)!.at;
    // Phase-to-phase gaps match the configured timings (± scheduling jitter), not anyone's client.
    const gaps: [string, string, number][] = [
      ['FREEZE', 'REVEAL', FAST.freeze!],
      ['REVEAL', 'DANGER', FAST.reveal!],
      ['DANGER', 'COLLAPSE', FAST.danger!],
      ['COLLAPSE', 'ROUND_RESULT', FAST.collapse!],
    ];
    for (const [a, b, ms] of gaps) {
      const d = at(b) - at(a);
      expect(d).toBeGreaterThanOrEqual(ms - 15);
      expect(d).toBeLessThan(ms + 150);
    }
    // The game goes on (next round or a normal match end) for the remaining players.
    const next = await watch.waitFor((s) => s.phase === 'GAME_OVER' || (s.phase === 'ROLE_ASSIGNMENT' && s.round === 2), 10_000);
    expect(['GAME_OVER', 'ROLE_ASSIGNMENT']).toContain(next.phase);
    expect((await cs[1].emit<{ serverNow: number }>(C2S.ping, {})).ok).toBe(true);
  });
});
