import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, type PublicRoomState } from '@bb/shared';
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

/** Direction from a position straight out of the nearest board edge. */
const outward = (p: [number, number], size: number): [number, number] => {
  const c = (size - 1) / 2;
  const dx = p[0] - c;
  const dy = p[1] - c;
  return Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
};

describe('Edge Falling over the network (real clients)', () => {
  for (const edgeFalling of [true, false])
    it(`edgeFalling=${edgeFalling}: walking off the outer edge ${edgeFalling ? 'drops' : 'is stopped for'} the player — server and prediction agree`, async () => {
      const cs = track(await makeRoom(url, 2, { gridSize: 6, edgeFalling }));
      expect(cs[1].state.settings.edgeFalling).toBe(edgeFalling); // every player sees the setting
      setMoveSeconds(server, cs[0].code, 3);
      await toMovement(cs);
      const walker = cs[1];
      walker.beginMove();
      const [dx, dy] = outward(walker.me.position!, walker.state.gridSize);
      await walker.hold(dx, dy, 40, true);
      const rev = await walker.waitPhase('REVEAL', 1, 8000);
      const fell = rev.reveal!.fellDuringMove.includes(walker.playerId);
      expect(fell).toBe(edgeFalling);
      expect(walker.predicted!.fallen).toBe(edgeFalling);
      if (!edgeFalling) {
        const fin = rev.reveal!.finals[walker.playerId];
        expect(fin[0]).toBeCloseTo(walker.predicted!.x, 3);
        expect(fin[1]).toBeCloseTo(walker.predicted!.y, 3);
      }
    });

  it('the host cannot change Edge Falling once the match has started', async () => {
    const cs = track(await makeRoom(url, 2, { gridSize: 6, edgeFalling: false }));
    await toMovement(cs);
    expect(await cs[0].emit(C2S.updateSettings, { settings: { edgeFalling: true } })).toEqual({ ok: false, error: 'WRONG_PHASE' });
    const s: PublicRoomState = cs[1].state;
    expect(s.settings.edgeFalling).toBe(false);
  });
});
