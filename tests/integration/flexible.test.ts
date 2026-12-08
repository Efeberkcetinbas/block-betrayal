import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, type AttackType, type Cell, type GameEngine } from '@bb/shared';
import { FAST, makeRoom, setMoveSeconds, sleep, startServer, type TestClient } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

/**
 * Flexible Attack System + reachability-based Final Showdown with real Socket.IO clients.
 * (Tests force the attack type / board on the server object between phases; everything the clients
 * do goes through the normal validated events.)
 */
let server: GameServer;
let url: string;
const all: TestClient[] = [];
beforeAll(async () => {
  ({ server, url } = await startServer({ timings: { ...FAST, roundResult: 700, finalCountdown: 400, finalDuel: 3000, finalResult: 300 } }));
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

async function until(pred: () => boolean, ms = 15_000) {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error('timeout');
    await sleep(3);
  }
}

/** Starts the match and returns the destroyer client once MOVEMENT begins, with the attack type forced. */
async function movementWith(cs: TestClient[], type: AttackType, keep?: string[]) {
  const engine = server.rooms.get(cs[0].code)! as GameEngine;
  setMoveSeconds(server, cs[0].code, 2);
  await cs[0].emit(C2S.startMatch, {});
  if (keep) {
    // Shape the board during the first ROLE_ASSIGNMENT (before anyone moves): only `keep` stands.
    await until(() => engine.phase === 'ROLE_ASSIGNMENT');
    const k = new Set(keep);
    engine.board.holes.clear();
    for (let x = 0; x < engine.board.size; x++) for (let y = 0; y < engine.board.size; y++) if (!k.has(`${x},${y}`)) engine.board.holes.add(`${x},${y}`);
  }
  await until(() => engine.phase === 'MOVEMENT');
  (engine.current as unknown as { attackType: AttackType }).attackType = type;
  await Promise.all(cs.map((c) => c.waitPhase('MOVEMENT', undefined, 5000)));
  const destroyer = cs.find((c) => c.priv.role === 'destroyer')!;
  return { engine, destroyer, runners: cs.filter((c) => c !== destroyer) };
}

const target = (c: TestClient, anchor: Cell, rotation: number, cells?: Cell[]) => c.emit(C2S.setTargets, { round: c.state.round, anchor, rotation, ...(cells ? { cells } : {}) });
const key = (cs: readonly Cell[]) => cs.map((c) => `${c[0]},${c[1]}`).sort().join('|');

describe('Flexible Attack System over the network', () => {
  it('triple strike: the destroyer destroys 1 or 2 chosen blocks; everyone sees exactly those; others are untouched', async () => {
    for (const chosen of [[[1, 1]], [[1, 1], [2, 1]]] as Cell[][]) {
      const cs = await makeRoom(url, 3, { gridSize: 6 });
      all.push(...cs);
      const { engine, destroyer, runners } = await movementWith(cs, 'triple');
      expect(await target(runners[0], [1, 1], 0, chosen)).toEqual({ ok: false, error: 'NOT_DESTROYER' });
      expect(await target(destroyer, [1, 1], 0, chosen)).toEqual({ ok: true, data: null });
      expect(key((await destroyer.waitPrivate((p) => !!p.target)).target!.cells)).toBe(key(chosen));
      const before = new Set(engine.board.holes);
      const d = await Promise.all(cs.map((c) => c.waitPhase('DANGER', undefined, 8000)));
      for (const s of d) expect(key(s.destruction!.targets)).toBe(key(chosen));
      await cs[0].waitPhase('ROUND_RESULT', undefined, 8000);
      const destroyed = [...engine.board.holes].filter((h) => !before.has(h));
      expect(destroyed.sort()).toEqual(chosen.map((c) => `${c[0]},${c[1]}`).sort()); // (0,1) of the triple stands
      expect(engine.board.holes.has('0,1')).toBe(false);
      cs.forEach((c) => c.close());
    }
  });

  it('double strike on an isolated block; capacity, duplicates, far-apart and destroyed blocks are refused', async () => {
    const cs = await makeRoom(url, 3, { gridSize: 6 });
    all.push(...cs);
    // A few separate blocks + one 3-block island; (4,4) is isolated.
    const { destroyer } = await movementWith(cs, 'double', ['0,0', '1,0', '2,0', '4,4', '0,5', '5,2']);
    expect(await target(destroyer, [4, 4], 0, [[4, 4], [5, 4], [3, 4]])).toEqual({ ok: false, error: 'INVALID_TARGET' }); // over capacity
    expect(await target(destroyer, [4, 4], 0, [[4, 4], [4, 4]])).toEqual({ ok: false, error: 'INVALID_TARGET' }); // duplicate
    expect(await target(destroyer, [0, 0], 0, [[0, 0], [2, 0]])).toEqual({ ok: false, error: 'INVALID_TARGET' }); // outside the shape
    expect(await target(destroyer, [3, 3], 0, [[3, 3]])).toEqual({ ok: false, error: 'INVALID_TARGET' }); // destroyed
    expect(await target(destroyer, [4, 4], 0, [[4, 4], [5, 4], [3, 4], [4, 3], [4, 5], [5, 5]])).toEqual({ ok: false, error: 'BAD_PAYLOAD' }); // > 5 cells
    expect(await target(destroyer, [4, 4], 0, [[4, 4]])).toEqual({ ok: true, data: null });
    const d = await Promise.all(cs.map((c) => c.waitPhase('DANGER', undefined, 8000)));
    for (const s of d) expect(s.destruction!.targets).toEqual([[4, 4]]);
  });

  it('without explicit cells (old clients / bots) the standing blocks of the shape are used — shape overhanging the edge', async () => {
    const cs = await makeRoom(url, 2, { gridSize: 6 });
    all.push(...cs);
    const { destroyer } = await movementWith(cs, 'cross');
    expect(await target(destroyer, [0, 0], 0)).toEqual({ ok: true, data: null });
    const d = await cs[0].waitPhase('DANGER', undefined, 8000);
    expect(key(d.destruction!.targets)).toBe(key([[0, 0], [1, 0], [0, 1]]));
  });
});

describe('Final Showdown trigger over the network (reachability)', () => {
  it('two players on an isolated block while other blocks exist → every client enters the showdown on that block', async () => {
    const cs = await makeRoom(url, 3, { gridSize: 6 });
    all.push(...cs);
    const engine = server.rooms.get(cs[0].code)! as GameEngine;
    setMoveSeconds(server, cs[0].code, 1);
    await cs[0].emit(C2S.startMatch, {});
    await until(() => engine.phase === 'ROUND_RESULT');
    const keep = new Set(['2,2', '0,5', '5,0', '5,1']);
    engine.board.holes.clear();
    for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) if (!keep.has(`${x},${y}`)) engine.board.holes.add(`${x},${y}`);
    const [a, b] = [cs[0].playerId, cs[1].playerId];
    for (const m of engine.members.values()) {
      const on = m.id === a || m.id === b;
      m.alive = on;
      m.eliminatedRound = on ? null : 1;
      m.position = on ? [m.id === a ? 1.8 : 2.2, 2] : null;
    }
    const s = await Promise.all(cs.map((c) => c.waitPhase('FINAL_COUNTDOWN', undefined, 5000)));
    for (const x of s) {
      expect(x.showdown!.cell).toEqual([2, 2]);
      expect(x.holes.includes('0,5')).toBe(false); // other blocks still there
    }
    const duel = await Promise.all(cs.map((c) => c.waitPhase('FINAL_DUEL', undefined, 3000)));
    expect(new Set(duel.map((x) => x.phaseEndsAt))).toHaveProperty('size', 1);
  });
});
