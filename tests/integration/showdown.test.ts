import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, SHOWDOWN, type GameEngine, type PublicRoomState } from '@bb/shared';
import { FAST, makeRoom, setMoveSeconds, sleep, startServer, TestClient } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

/** Final Showdown with real Socket.IO clients (two duellists + an eliminated player + a late spectator). */
let server: GameServer;
let url: string;
const all: TestClient[] = [];
const track = <T extends TestClient[]>(cs: T) => (all.push(...cs), cs);
const DUEL = 4000;

beforeAll(async () => {
  ({ server, url } = await startServer({ timings: { ...FAST, roundResult: 700, finalCountdown: 500, finalDuel: DUEL, finalResult: 400 } }));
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

/** Round 1 plays normally; during ROUND_RESULT only one block is left with the two duellists on it. */
async function toShowdown(cs: TestClient[]) {
  const engine = server.rooms.get(cs[0].code)! as GameEngine;
  setMoveSeconds(server, cs[0].code, 1);
  await cs[0].emit(C2S.startMatch, {});
  await until(() => engine.phase === 'ROUND_RESULT');
  const cell = [2, 2] as const;
  engine.board.holes.clear();
  for (let x = 0; x < engine.board.size; x++) for (let y = 0; y < engine.board.size; y++) if (x !== cell[0] || y !== cell[1]) engine.board.holes.add(`${x},${y}`);
  const [a, b] = [cs[0].playerId, cs[1].playerId];
  for (const m of engine.members.values()) {
    const on = m.id === a || m.id === b;
    m.alive = on;
    m.eliminatedRound = on ? null : 1;
    m.position = on ? [cell[0] + (m.id === a ? -0.2 : 0.2), cell[1]] : null;
  }
  await Promise.all(cs.map((c) => c.waitPhase('FINAL_COUNTDOWN', undefined, 5000)));
  return engine;
}

const bid = (c: TestClient) => c.state.brawls[0]?.id ?? 'none';
const push = (c: TestClient, seq: number, brawl = bid(c)) => c.emit(C2S.push, { brawl, seq });

describe('Final Showdown over the network', () => {
  it('everyone sees the same duel; only the two duellists can press; the cap, seq and stale checks hold; push-off wins', async () => {
    const cs = track(await makeRoom(url, 3, { gridSize: 5 }));
    const [A, B, C] = cs;
    await toShowdown(cs);
    // Same public duel for everybody, no secret role, nobody can move.
    const sds = cs.map((c) => c.state.brawls[0]);
    for (const s of sds) expect(s).toEqual(sds[0]);
    expect(sds[0]).toMatchObject({ final: true, fighters: [{ id: A.playerId, presses: 0 }, { id: B.playerId, presses: 0 }], result: null });
    for (const c of cs) expect((await c.waitPrivate((p) => p.round === c.state.round)).role).toBeNull();
    expect(await push(A, 1)).toEqual({ ok: false, error: 'WRONG_PHASE' }); // intro: stale

    await Promise.all(cs.map((c) => c.waitPhase('FINAL_DUEL', undefined, 3000)));
    const duelStart = A.state.phaseEndsAt! - A.state.phaseDuration;
    expect(A.state.brawls[0].endsAt! - A.state.brawls[0].startedAt!).toBe(DUEL);
    void duelStart;
    expect(await push(C, 1)).toEqual({ ok: false, error: 'NOT_IN_MATCH' }); // eliminated player
    expect(await push(A, 5, 'stale-1')).toEqual({ ok: false, error: 'WRONG_ROUND' }); // stale / unknown brawl id

    // A "macro": 60 presses as fast as the socket allows. Only maxPressRate per second can count.
    const t0 = Date.now();
    const res = await Promise.all(Array.from({ length: 60 }, (_, i) => push(A, 10 + i)));
    const accepted = res.filter((r) => r.ok).length;
    const span = (Date.now() - t0) / 1000;
    expect(accepted).toBeLessThanOrEqual(Math.ceil((span + SHOWDOWN.windowMs / 1000) * SHOWDOWN.maxPressRate) + 1);
    expect(res.some((r) => !r.ok && r.error === 'RATE_LIMITED')).toBe(true);
    expect(await push(A, 10)).toEqual({ ok: false, error: 'BAD_PAYLOAD' }); // duplicate seq

    // A late spectator joins mid-duel and sees the live duel but cannot press.
    const D = track([new TestClient(url, 'Late')])[0];
    expect((await D.join(A.code)).ok).toBe(true);
    await D.waitFor((s) => s.phase === 'FINAL_DUEL' && s.brawls.length > 0);
    expect(await push(D, 1)).toEqual({ ok: false, error: 'NOT_IN_MATCH' });

    // A keeps pressing at an honest 14/s until B is pushed off.
    let seq = 1000;
    while (A.state.phase === 'FINAL_DUEL' && Date.now() - t0 < DUEL) {
      await push(A, ++seq);
      await sleep(72);
    }
    const fin = await Promise.all([A, B, C, D].map((c) => c.waitPhase('FINAL_RESULT', undefined, DUEL)));
    for (const s of fin) expect(s.brawls[0].result).toEqual({ winnerId: A.playerId, reason: 'push' });
    expect(fin[0].brawls[0].duel!.offset).toBe(1);
    expect(fin[0].players.find((p) => p.id === B.playerId)!.alive).toBe(false);
    const over = await Promise.all([A, B].map((c) => c.waitPhase('GAME_OVER', undefined, 3000)));
    for (const s of over) {
      expect(s.gameOver!.winnerId).toBe(A.playerId);
      expect(s.gameOver!.final!.reason).toBe('push');
    }
  });

  it('reconnect mid-duel restores phase, remaining time, counts and positions; the clock never stops', async () => {
    const cs = track(await makeRoom(url, 2, { gridSize: 5 }));
    const [A, B] = cs;
    await toShowdown(cs);
    await Promise.all(cs.map((c) => c.waitPhase('FINAL_DUEL', undefined, 3000)));
    const endsAt = A.state.phaseEndsAt;
    for (let i = 1; i <= 4; i++) {
      await push(B, i);
      await sleep(90);
    }
    await sleep(SHOWDOWN.windowMs + 50);
    const before: PublicRoomState = A.state;
    expect(before.brawls[0].duel!.presses).toEqual([0, 4]);
    const r = await A.reconnect();
    expect(r.ok).toBe(true);
    const s = await A.waitFor((x) => x.phase === 'FINAL_DUEL' && x.brawls.length > 0);
    expect(s.phaseEndsAt).toBe(endsAt);
    expect(s.brawls[0].duel!.presses).toEqual([0, 4]);
    expect(s.brawls[0].duel!.offset).toBeCloseTo(-4 / SHOWDOWN.leadToWin, 6);
    expect(s.players.find((p) => p.id === A.playerId)!.position).toEqual(before.players.find((p) => p.id === A.playerId)!.position);
    // The reconnected duellist can keep pressing (seq only has to rise per player).
    expect((await push(A, 1)).ok).toBe(true);
  });

  it('time-out with equal valid presses is a draw for every client', async () => {
    const cs = track(await makeRoom(url, 2, { gridSize: 5 }));
    const [A, B] = cs;
    await toShowdown(cs);
    await Promise.all(cs.map((c) => c.waitPhase('FINAL_DUEL', undefined, 3000)));
    for (let i = 1; i <= 8; i++) {
      await Promise.all([push(A, i), push(B, i)]);
      await sleep(160);
    }
    const fin = await Promise.all(cs.map((c) => c.waitPhase('FINAL_RESULT', undefined, DUEL + 2000)));
    for (const s of fin) {
      expect(s.brawls[0].duel!.presses).toEqual([8, 8]);
      expect(s.brawls[0].result).toEqual({ winnerId: null, reason: 'draw' });
    }
    const over = await A.waitPhase('GAME_OVER', undefined, 3000);
    expect(over.gameOver!.draw).toBe(true);
    expect(over.gameOver!.winnerId).toBeNull();
  });
});
