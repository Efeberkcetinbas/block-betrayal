import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, DEFAULT_KILL_FX, DEFAULT_LOADOUT, equip, loadoutIds, type Cell } from '@bb/shared';
import { makeRoom, setMoveSeconds, setTargets, sleep, startServer, TestClient, toMovement } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

/**
 * Kill Effects with real Socket.IO clients: the effect played on a victim is the KILLER's equipped effect,
 * decided by the server and identical for every client. Test clients, not people.
 */
let server: GameServer;
let url: string;
const all: TestClient[] = [];
beforeAll(async () => {
  ({ server, url } = await startServer());
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

const FX = ['elimFx.alien_abduction', 'elimFx.black_hole', 'elimFx.thunder_body', 'elimFx.rubber_duck'];
const lookWith = (fx: string) => loadoutIds(equip({ ...DEFAULT_LOADOUT }, 'elimFx', fx));
async function room(n: number, moveSeconds = 4, grid = 6) {
  const cs = await makeRoom(url, n, { gridSize: grid });
  all.push(...cs);
  for (const [i, c] of cs.entries()) expect(await c.emit(C2S.setCosmetics, { look: lookWith(FX[i]) })).toEqual({ ok: true, data: null });
  setMoveSeconds(server, cs[0].code, moveSeconds);
  return cs;
}
const fxOf = (cs: TestClient[], c: TestClient) => FX[cs.indexOf(c)];

describe('Kill Effects — server attribution (real clients)', () => {
  it('scenario 1/2: every rival the destroyer eliminates gets the DESTROYER\'s effect (not their own); all clients see the same; no killer named before GAME_OVER', async () => {
    const cs = await room(4);
    const { destroyer } = await toMovement(cs);
    const [r1, r2, safe] = cs.filter((c) => c !== destroyer);
    const T: Cell = [2, 2];
    await setTargets(destroyer, [T]);
    await Promise.all([r1.walkTo([2.2, 2.2]), r2.walkTo([1.8, 1.8]), destroyer.walkTo([4.5, 4.5]), safe.walkTo([0.5, 4.5])]);
    const res = await Promise.all(cs.map((c) => c.waitPhase('ROUND_RESULT', 1, 12_000)));
    const k0 = res[0].destruction!.kills!;
    expect(k0.map((k) => k.victimId).sort()).toEqual([r1.playerId, r2.playerId].sort());
    for (const k of k0) {
      expect(k).toMatchObject({ reason: 'attack', fx: fxOf(cs, destroyer) });
      expect(k.fx).not.toBe(fxOf(cs, cs.find((c) => c.playerId === k.victimId)!)); // never the victim's own
      expect(k.killerId).toBeUndefined(); // the destroyer stays anonymous
      expect(typeof k.at).toBe('number');
    }
    for (const r of res) expect(r.destruction!.kills).toEqual(k0); // identical for every client
    // Nothing about kills before the attack is public (DANGER), never the destroyer's id in any public state.
    for (const c of cs)
      for (const st of c.states) {
        if (['MOVEMENT', 'FREEZE', 'REVEAL'].includes(st.phase)) expect(st.destruction).toBeNull();
        expect(JSON.stringify(st.players.map((p) => p.look))).not.toMatch(/elimFx\./);
      }
  }, 40_000);

  it('scenario 5 + self-hit rule: the destroyer caught by their own attack falls normally — and so does everyone in that attack (no tell); the server still credits the destroyer; draw-free winner gets a ceremony', async () => {
    const cs = await room(3);
    const { destroyer } = await toMovement(cs);
    const [victim, safe] = cs.filter((c) => c !== destroyer);
    await setTargets(destroyer, [[2, 2]]);
    await Promise.all([victim.walkTo([2.2, 2.2]), destroyer.walkTo([1.8, 1.8]), safe.walkTo([4.5, 0.5])]);
    const res = await safe.waitPhase('ROUND_RESULT', 1, 12_000);
    for (const k of res.destruction!.kills!) expect(k).toMatchObject({ reason: 'attack', fx: DEFAULT_KILL_FX });
    const over = await safe.waitPhase('GAME_OVER', undefined, 12_000);
    const kills = over.gameOver!.kills!;
    expect(kills.find((k) => k.victimId === victim.playerId)).toMatchObject({ killerId: destroyer.playerId, fx: DEFAULT_KILL_FX });
    expect(kills.find((k) => k.victimId === destroyer.playerId)).toMatchObject({ killerId: null });
    expect(over.gameOver!.winnerId).toBe(safe.playerId);
    expect(over.gameOver!.ceremony).toMatchObject({ victory: 'victory.cheer' });
    // The host's rematch waits for the ceremony on the SERVER clock (nobody's animation can be cut).
    const host = cs[0];
    expect(await host.emit(C2S.playAgain, {})).toEqual({ ok: false, error: 'CEREMONY_RUNNING' });
    await sleep(over.gameOver!.ceremony!.ms + 150);
    expect((await host.emit(C2S.playAgain, {})).ok).toBe(true);
  }, 40_000);

  it('scenario 4: walking off the edge is the standard fall with no killer', async () => {
    const cs = await room(2, 3, 5);
    const { destroyer } = await toMovement(cs);
    const runner = cs.find((c) => c !== destroyer)!;
    await setTargets(destroyer, [[4, 4]]);
    await Promise.all([runner.hold(-1, 0, 50), destroyer.walkTo([2, 2])]);
    const over = await runner.waitPhase('GAME_OVER', undefined, 12_000);
    expect(over.gameOver!.kills).toEqual([{ round: 1, victimId: runner.playerId, killerId: null, reason: 'edge', fx: DEFAULT_KILL_FX }]);
    for (const st of runner.states) expect(st.destruction?.kills?.some((k) => k.victimId === runner.playerId) ?? false).toBe(false);
  }, 30_000);

  it('a draw has no ceremony and no winner animation; rematch is available at once', async () => {
    const cs = await room(2, 3, 5);
    const { destroyer } = await toMovement(cs);
    const runner = cs.find((c) => c !== destroyer)!;
    await setTargets(destroyer, [[2, 2]]);
    await Promise.all([runner.walkTo([2, 2]), destroyer.walkTo([2.1, 2.1])]);
    const over = await runner.waitPhase('GAME_OVER', undefined, 12_000);
    expect(over.gameOver!.draw).toBe(true);
    expect(over.gameOver!.ceremony).toBeUndefined();
    expect((await cs[0].emit(C2S.playAgain, {})).ok).toBe(true);
  }, 30_000);
});

describe('Emerald Druid — character costume + signature kill effect (real clients)', () => {
  it('the druid look is accepted; everyone sees the costume (never the kill effect); the druid destroyer\'s victims get Emerald Spirit', async () => {
    const cs = await makeRoom(url, 4, { gridSize: 6 });
    all.push(...cs);
    // Equipping the costume equips its signature kill effect (same shared rule the Studio uses).
    const druid = loadoutIds(equip({ ...DEFAULT_LOADOUT }, 'costume', 'costume.emerald_druid'));
    expect(druid).toContain('elimFx.emerald_spirit');
    for (const c of cs) expect(await c.emit(C2S.setCosmetics, { look: druid })).toEqual({ ok: true, data: null });
    setMoveSeconds(server, cs[0].code, 4);
    const { destroyer } = await toMovement(cs);
    // In the match every client sees every druid (public look: costume yes, kill effect no).
    for (const c of cs) {
      const st = c.states.at(-1)!;
      for (const p of st.players) {
        expect(p.look).toContain('costume.emerald_druid');
        expect(p.look).not.toContain('elimFx.emerald_spirit');
      }
      expect(c.priv?.killFx).toBe('elimFx.emerald_spirit'); // own kill effect: private only
    }
    const [r1, r2, safe] = cs.filter((c) => c !== destroyer);
    await setTargets(destroyer, [[2, 2]]);
    await Promise.all([r1.walkTo([2.2, 2.2]), r2.walkTo([1.8, 1.8]), destroyer.walkTo([4.5, 4.5]), safe.walkTo([0.5, 4.5])]);
    const res = await Promise.all(cs.map((c) => c.waitPhase('ROUND_RESULT', 1, 12_000)));
    const kills = res[0].destruction!.kills!;
    expect(kills.map((k) => k.victimId).sort()).toEqual([r1.playerId, r2.playerId].sort());
    for (const k of kills) expect(k).toMatchObject({ reason: 'attack', fx: 'elimFx.emerald_spirit' });
    for (const k of kills) expect(k.killerId).toBeUndefined();
    for (const r of res) expect(r.destruction!.kills).toEqual(kills); // same on every client
  }, 40_000);
});

