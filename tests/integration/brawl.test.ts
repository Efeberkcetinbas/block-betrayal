import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, SHOWDOWN, type GameEngine, type PublicRoomState } from '@bb/shared';
import { FAST, makeRoom, setMoveSeconds, sleep, startServer, TestClient } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

/**
 * Block Brawl with TEN real Socket.IO clients (one process, real server, real sockets): a 10-player final
 * brawl, and parallel local brawls that hand the match back to normal rounds. These are socket clients driven
 * by the test, not people — they prove sync / validation / flow, not how the game feels.
 */
let server: GameServer;
let url: string;
const all: TestClient[] = [];
const track = <T extends TestClient[]>(cs: T) => (all.push(...cs), cs);
const FINAL_MS = 9000;
const LOCAL_MS = 4000;

beforeAll(async () => {
  ({ server, url } = await startServer({
    timings: { ...FAST, roundResult: 700, finalCountdown: 500, finalDuel: FINAL_MS, finalResult: 500, localBrawl: LOCAL_MS },
    rateLimit: { capacity: 5000, refillPerSec: 5000 },
  }));
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

async function until(pred: () => boolean, ms = 20_000) {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error('timeout');
    await sleep(3);
  }
}

/** Round 1 plays normally; during ROUND_RESULT only `keep` blocks stay and alive players stand at `at`. */
async function arrange(cs: TestClient[], keep: string[], at: Map<string, [number, number]>) {
  const engine = server.rooms.get(cs[0].code)! as GameEngine;
  setMoveSeconds(server, cs[0].code, 1);
  await cs[0].emit(C2S.startMatch, {});
  await until(() => engine.phase === 'ROUND_RESULT');
  const k = new Set(keep);
  engine.board.holes.clear();
  for (let x = 0; x < engine.board.size; x++) for (let y = 0; y < engine.board.size; y++) if (!k.has(`${x},${y}`)) engine.board.holes.add(`${x},${y}`);
  for (const m of engine.members.values()) {
    const pos = at.get(m.id);
    m.alive = !!pos;
    m.eliminatedRound = pos ? null : 1;
    m.position = pos ?? null;
  }
  return engine;
}
const around = (cx: number, cy: number, i: number, n: number): [number, number] => [cx + 0.2 * Math.cos((2 * Math.PI * i) / n), cy + 0.2 * Math.sin((2 * Math.PI * i) / n)];

/** Presses at `rate`/s through the real socket until stopped; returns acks. */
function presser(c: TestClient, brawlId: () => string, rate: number) {
  let seq = 0;
  let stop = false;
  const acks: { ok: boolean; error?: string }[] = [];
  const loop = (async () => {
    while (!stop) {
      seq++;
      void c.emit(C2S.push, { brawl: brawlId(), seq }).then((r) => acks.push(r as { ok: boolean; error?: string }));
      await sleep(1000 / rate);
    }
  })();
  return {
    acks,
    stop: async () => {
      stop = true;
      await loop;
    },
  };
}

describe('Block Brawl — 10 real clients', () => {
  it('10 players stranded on the last block → one final brawl everyone sees identically; eliminations in order; one champion', async () => {
    const cs = track(await makeRoom(url, 10, { gridSize: 6, maxPlayers: 10 }));
    const at = new Map(cs.map((c, i) => [c.playerId, around(3, 3, i, 10)] as const));
    const engine = await arrange(cs, ['3,3', '0,0'], at); // 0,0 is unreachable — does not matter
    const intro = await Promise.all(cs.map((c) => c.waitPhase('FINAL_COUNTDOWN', undefined, 5000)));
    for (const s of intro) {
      expect(s.brawls).toHaveLength(1);
      expect(s.brawls[0]).toMatchObject({ final: true, stage: 'ring', cell: [3, 3], startedAt: null });
      expect(s.brawls[0].fighters.map((f) => f.id).sort()).toEqual(cs.map((c) => c.playerId).sort());
    }
    const id = intro[0].brawls[0].id;
    expect(new Set(intro.map((s) => s.brawls[0].id))).toEqual(new Set([id]));
    expect(await cs[0].emit(C2S.push, { brawl: id, seq: 1 })).toEqual({ ok: false, error: 'WRONG_PHASE' }); // intro: no presses yet
    expect(await cs[0].emit(C2S.push, { brawl: 'x'.repeat(41), seq: 1 })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });

    await Promise.all(cs.map((c) => c.waitPhase('FINAL_DUEL', undefined, 3000)));
    // Different press rates: client i presses (3 + i) times per second.
    const ps = cs.map((c, i) => presser(c, () => id, 3 + i));
    await Promise.all(cs.map((c) => c.waitPhase('FINAL_RESULT', undefined, FINAL_MS + 6000)));
    await Promise.all(ps.map((p) => p.stop()));
    await sleep(150);
    const fin = cs.map((c) => c.state.brawls[0]);
    for (const b of fin) expect(b).toEqual(fin[0]); // same final state everywhere
    const b = fin[0];
    expect(b.result).not.toBeNull();
    const out = b.fighters.filter((f) => f.out);
    if (b.result!.winnerId) expect(out).toHaveLength(9);
    // Server-side cap: nobody ever has more committed presses than the cap allows for the brawl's length.
    const maxPossible = Math.ceil(((b.endsAt! - b.startedAt!) / 1000 + 2) * SHOWDOWN.maxPressRate);
    for (const f of b.fighters) expect(f.presses).toBeLessThanOrEqual(maxPossible);
    // Out order follows the clock; the slowest presser never outlasts the fastest one.
    const outAt = new Map(out.map((f) => [f.id, f.out!.at]));
    const slow = cs[0].playerId;
    const fast = cs[9].playerId;
    expect(outAt.has(slow)).toBe(true);
    if (outAt.has(fast)) expect(outAt.get(fast)!).toBeGreaterThanOrEqual(outAt.get(slow)!);
    // Only real errors are cap / out / phase related — never accepted from someone who is not a fighter.
    const errs = new Set(ps.flatMap((p) => p.acks.filter((a) => !a.ok).map((a) => a.error)));
    for (const e of errs) expect(['RATE_LIMITED', 'NOT_ALIVE', 'WRONG_PHASE', 'BAD_PAYLOAD']).toContain(e);

    const over = await Promise.all(cs.map((c) => c.waitPhase('GAME_OVER', undefined, 5000)));
    for (const s of over) {
      expect(s.gameOver!.winnerId).toBe(b.result!.winnerId);
      expect(s.gameOver!.brawls).toHaveLength(1);
    }
    const go = over[0].gameOver!;
    expect(new Set(go.rankings.map((r) => r.place)).size).toBe(go.rankings.length); // no shared places
    expect(engine.brawls).toHaveLength(1);
  }, 40_000);

  it('parallel local brawls (4 + 3 + 2 fighters, 1 player elsewhere) → unique ids, survivors only, then normal rounds continue', async () => {
    const cs = track(await makeRoom(url, 10, { gridSize: 7, maxPlayers: 10 }));
    const id = (i: number) => cs[i].playerId;
    const at = new Map<string, [number, number]>();
    [0, 1, 2, 3].forEach((i, k) => at.set(id(i), around(1, 1, k, 4)));
    [4, 5, 6].forEach((i, k) => at.set(id(i), around(5, 5, k, 3)));
    [7, 8].forEach((i, k) => at.set(id(i), around(1, 5, k, 2)));
    at.set(id(9), [5, 1]); // alone on its block: no brawl, just waits
    const engine = await arrange(cs, ['1,1', '5,5', '1,5', '5,1'], at);
    const intro = await Promise.all(cs.map((c) => c.waitPhase('FINAL_COUNTDOWN', undefined, 5000)));
    const brawls = intro[0].brawls;
    expect(brawls.map((b) => b.fighters.length).sort()).toEqual([2, 3, 4]);
    expect(new Set(brawls.map((b) => b.id)).size).toBe(3);
    for (const b of brawls) expect(b.final).toBe(false);
    for (const s of intro) expect(s.brawls.map((b) => b.id)).toEqual(brawls.map((b) => b.id));
    for (const s of intro) expect(s.round).toBe(2); // the brawl takes a round slot, before any destroyer pick
    const mine = (c: TestClient) => (s: PublicRoomState) => s.brawls.find((b) => b.fighters.some((f) => f.id === c.playerId))?.id ?? 'none';

    await Promise.all(cs.map((c) => c.waitPhase('FINAL_DUEL', undefined, 4000)));
    // The lone player and a fighter of another brawl cannot press into a brawl.
    expect(await cs[9].emit(C2S.push, { brawl: brawls[0].id, seq: 1 })).toEqual({ ok: false, error: 'NOT_IN_MATCH' });
    const other = brawls.find((b) => !b.fighters.some((f) => f.id === id(0)))!;
    expect(await cs[0].emit(C2S.push, { brawl: other.id, seq: 1 })).toEqual({ ok: false, error: 'NOT_IN_MATCH' });
    const ps = cs.slice(0, 9).map((c, i) => presser(c, () => mine(c)(c.state), 4 + i));
    await Promise.all(cs.map((c) => c.waitPhase('FINAL_RESULT', undefined, LOCAL_MS + 6000)));
    await Promise.all(ps.map((p) => p.stop()));
    const res = cs.map((c) => c.state.brawls);
    for (const r of res) expect(r).toEqual(res[0]);
    for (const b of res[0]) {
      expect(b.result?.winnerId).toBeTruthy(); // a local brawl always leaves exactly one survivor
      expect(b.fighters.filter((f) => !f.out).map((f) => f.id)).toEqual([b.result!.winnerId]);
    }
    // Then the normal match continues: 3 brawl survivors + the lone player, a fresh round with a destroyer.
    const next = await Promise.all(cs.map((c) => c.waitPhase('ROLE_ASSIGNMENT', undefined, 5000)));
    for (const s of next) {
      expect(s.aliveCount).toBe(4);
      expect(s.brawls).toEqual([]);
      expect(s.round).toBe(3);
    }
    expect(engine.current?.destroyerId).toBeTruthy();
    expect(engine.strandedGroups()).toEqual([]); // nobody is locked into brawling again
  }, 40_000);
});
