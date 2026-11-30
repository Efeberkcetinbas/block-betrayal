import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, DIRS, cellKey, isWalkable, manhattan, reachable, walkableCells, type Cell } from '@bb/shared';
import { lock, makeRoom, pathTo, startServer, TestClient, toPlanning } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

let server: GameServer;
let url: string;
const all: TestClient[] = [];
const room = async (n: number, settings: Record<string, unknown> = {}) => {
  const cs = await makeRoom(url, n, { gridSize: 5, ...settings });
  all.push(...cs);
  return cs;
};
const board = (c: TestClient) => ({ size: c.state.gridSize, holes: new Set(c.state.holes) });
const neighbor = (c: TestClient, from: Cell): Cell =>
  DIRS.map(([dx, dy]) => [from[0] + dx, from[1] + dy] as Cell).find((n) => isWalkable(n, board(c)))!;
/** A cell both players can reach within 4 moves. */
const meetingCell = (a: TestClient, b: TestClient): Cell => {
  const ra = reachable(a.me.position!, board(a), 4);
  const rb = reachable(b.me.position!, board(b), 4);
  const k = [...ra.keys()].find((key) => rb.has(key))!;
  const [x, y] = k.split(',').map(Number);
  return [x, y];
};

beforeAll(async () => {
  ({ server, url } = await startServer());
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

describe('round rules (server-authoritative)', () => {
  it('picks exactly one destroyer every round', async () => {
    const cs = await room(4, { gridSize: 6 });
    for (let round = 1; round <= 3; round++) {
      const { destroyers } = await toPlanning(cs.filter((c) => c.me.alive || round === 1), round);
      expect(destroyers).toHaveLength(1);
      expect(server.rooms.get(cs[0].code)!._secretDestroyer()).toBe(destroyers[0].playerId);
      // Everyone stays; the destroyer aims at a cell nobody stands on, so all survive.
      // Target the free block farthest from everyone (robust even when holes isolate players).
      const positions = cs.map((c) => c.me.position!);
      const occupied = new Set(positions.map(cellKey));
      const free = walkableCells(board(cs[0]))
        .filter((c) => !occupied.has(cellKey(c)))
        .sort((a, b) => Math.min(...positions.map((p) => manhattan(p, b))) - Math.min(...positions.map((p) => manhattan(p, a))))[0];
      const [x, y] = free;
      for (const c of cs) await lock(c, [], c === destroyers[0] ? [[x, y]] : undefined);
      await Promise.all(cs.map((c) => c.waitPhase('ROUND_RESULT', round)));
    }
  });

  it('rejects targets from a normal player, too many moves, invalid paths and wrong rounds', async () => {
    const cs = await room(3);
    const { destroyer } = await toPlanning(cs);
    const runner = cs.find((c) => c !== destroyer)!;
    const pos = runner.me.position!;
    const free = neighbor(runner, pos);
    expect(await runner.emit(C2S.setPlan, { round: 1, path: [], targets: [free] })).toEqual({ ok: false, error: 'NOT_DESTROYER' });
    // 5 moves (back and forth) exceeds the 4-move limit.
    const back: Cell[] = [free, pos, free, pos, free];
    expect(await runner.emit(C2S.setPlan, { round: 1, path: back })).toEqual({ ok: false, error: 'TOO_MANY_MOVES' });
    // Teleport / diagonal / out of bounds.
    const far: Cell = [(pos[0] + 2) % 5, pos[1]];
    expect(await runner.emit(C2S.setPlan, { round: 1, path: [far] })).toEqual({ ok: false, error: 'INVALID_PATH' });
    const diag: Cell = [pos[0] === 0 ? 1 : pos[0] - 1, pos[1] === 0 ? 1 : pos[1] - 1];
    expect(await runner.emit(C2S.setPlan, { round: 1, path: [diag] })).toEqual({ ok: false, error: 'INVALID_PATH' });
    expect(await runner.emit(C2S.setPlan, { round: 1, path: [[9, 9]] })).toEqual({ ok: false, error: 'INVALID_PATH' });
    expect(await runner.emit(C2S.setPlan, { round: 2, path: [] })).toEqual({ ok: false, error: 'WRONG_ROUND' });
    expect(await runner.emit(C2S.setPlan, { round: 1, path: 'up' })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    // Destroyer: too many targets / invalid target.
    const dPos = destroyer.me.position!;
    const t1 = neighbor(destroyer, dPos);
    expect(await destroyer.emit(C2S.setPlan, { round: 1, path: [], targets: [t1, dPos] })).toEqual({ ok: false, error: 'TOO_MANY_TARGETS' });
    expect(await destroyer.emit(C2S.setPlan, { round: 1, path: [], targets: [[7, 7]] })).toEqual({ ok: false, error: 'INVALID_TARGET' });
    expect(await destroyer.emit(C2S.setPlan, { round: 1, path: [], targets: [t1] })).toEqual({ ok: true, data: null });
  });

  it('a locked plan cannot be changed; duplicate identical locks are idempotent', async () => {
    const cs = await room(3, { planningSeconds: 30 });
    const { destroyer } = await toPlanning(cs);
    const runner = cs.find((c) => c !== destroyer)!;
    const step = neighbor(runner, runner.me.position!);
    expect((await lock(runner, [step])).ok).toBe(true);
    expect(await lock(runner, [step])).toEqual({ ok: true, data: null });
    expect(await lock(runner, [])).toEqual({ ok: false, error: 'PLAN_LOCKED' });
    expect(await runner.emit(C2S.setPlan, { round: 1, path: [] })).toEqual({ ok: false, error: 'PLAN_LOCKED' });
    const priv = await runner.waitPrivate((p) => p.locked);
    expect(priv.path).toEqual([step]);
  });

  it('shows the same countdown deadline to every client and starts early when everyone is ready', async () => {
    const cs = await room(4, { planningSeconds: 30, gridSize: 6 });
    await toPlanning(cs);
    const deadlines = cs.map((c) => c.state.phaseEndsAt);
    expect(new Set(deadlines).size).toBe(1);
    expect(deadlines[0]! - cs[0].state.serverNow).toBeGreaterThan(25_000);
    const t0 = Date.now();
    await Promise.all(cs.map((c) => lock(c, [])));
    await Promise.all(cs.map((c) => c.waitPhase('LOCKED', 1)));
    expect(Date.now() - t0).toBeLessThan(3000);
    const lockedDeadlines = cs.map((c) => c.state.phaseEndsAt);
    expect(new Set(lockedDeadlines).size).toBe(1);
  });

  it('eliminates players on the target block; passing over it is safe; destroyed blocks never return', async () => {
    const cs = await room(3, { gridSize: 6 });
    const { destroyer } = await toPlanning(cs);
    const [victim, passer] = cs.filter((c) => c !== destroyer);
    const target = victim.me.position!;
    // Passer walks over the target if reachable and ends elsewhere.
    const b = board(passer);
    const toTarget = reachable(passer.me.position!, b, 3).has(cellKey(target)) ? pathTo(passer, target, 3) : null;
    let passerPath: Cell[] = [];
    if (toTarget) {
      const after = DIRS.map(([dx, dy]) => [target[0] + dx, target[1] + dy] as Cell).find(
        (n) => isWalkable(n, b) && cellKey(n) !== cellKey(destroyer.me.position!),
      )!;
      passerPath = [...toTarget, after];
    }
    await lock(victim, []);
    await lock(passer, passerPath);
    // Destroyer moves away from the target if standing on it.
    await lock(destroyer, [], [target]);
    const res = await victim.waitPhase('ROUND_RESULT', 1);
    expect(res.destruction!.targets).toEqual([target]);
    expect(res.destruction!.eliminated).toContain(victim.playerId);
    expect(res.destruction!.eliminated).not.toContain(passer.playerId);
    expect(res.holes).toContain(cellKey(target));
    expect(res.players.find((p) => p.id === victim.playerId)!.alive).toBe(false);
    if (res.aliveCount >= 2) {
      const next = await passer.waitPhase('PLANNING', 2);
      expect(next.holes).toContain(cellKey(target));
      // Cannot walk through or target a destroyed block.
      const adj = DIRS.map(([dx, dy]) => [target[0] + dx, target[1] + dy] as Cell).find((n) =>
        cs.some((c) => c.me.alive && cellKey(c.me.position!) === cellKey(n)),
      );
      if (adj) {
        const walker = cs.find((c) => c.me.alive && cellKey(c.me.position!) === cellKey(adj))!;
        expect(await walker.emit(C2S.setPlan, { round: 2, path: [target] })).toEqual({ ok: false, error: 'INVALID_PATH' });
      }
      const { destroyer: d2 } = await toPlanning(cs.filter((c) => c.me.alive), 2);
      expect(await d2.emit(C2S.setPlan, { round: 2, path: [], targets: [target] })).toEqual({ ok: false, error: 'INVALID_TARGET' });
    }
  });

  it('the destroyer falls when standing on their own target, and several players can fall on one block', async () => {
    const cs = await room(3, { gridSize: 5 });
    const { destroyer } = await toPlanning(cs);
    const [r1, r2] = cs.filter((c) => c !== destroyer);
    // Destroyer and r1 meet; r2 stays. Destroyer targets the meeting cell.
    const meet = meetingCell(destroyer, r1);
    await lock(r1, pathTo(r1, meet));
    await lock(r2, []);
    await lock(destroyer, pathTo(destroyer, meet), [meet]);
    const res = await r2.waitPhase('ROUND_RESULT', 1);
    expect(res.destruction!.eliminated.sort()).toEqual([destroyer.playerId, r1.playerId].sort());
    // Only one player left -> match ends with r2 as the winner.
    const over = await r2.waitPhase('GAME_OVER');
    expect(over.gameOver!.winnerId).toBe(r2.playerId);
    expect(over.gameOver!.draw).toBe(false);
    expect(over.gameOver!.destroyerHistory[0].playerId).toBe(destroyer.playerId);
    expect(over.gameOver!.rankings[0].playerId).toBe(r2.playerId);
  });

  it('declares a draw when everybody falls in the same round', async () => {
    const cs = await room(2, { gridSize: 5 });
    const { destroyer } = await toPlanning(cs);
    const runner = cs.find((c) => c !== destroyer)!;
    const meet = meetingCell(destroyer, runner);
    await lock(runner, pathTo(runner, meet));
    await lock(destroyer, pathTo(destroyer, meet), [meet]);
    const over = await runner.waitPhase('GAME_OVER');
    expect(over.gameOver!.draw).toBe(true);
    expect(over.gameOver!.winnerId).toBeNull();
    expect(over.aliveCount).toBe(0);
  });

  it('when time runs out: last server-side plan is used, no plan = stay, missing target = random valid target', async () => {
    const cs = await room(3, { gridSize: 5 });
    server.rooms.get(cs[0].code)!.settings.planningSeconds = 1; // test-only shortcut (schema minimum is 5)
    const { destroyer } = await toPlanning(cs);
    const [mover, idle] = cs.filter((c) => c !== destroyer);
    const startIdle = idle.me.position!;
    const step = neighbor(mover, mover.me.position!);
    expect((await mover.emit(C2S.setPlan, { round: 1, path: [step] })).ok).toBe(true); // not locked
    const rev = await idle.waitPhase('REVEAL', 1, 5000);
    expect(rev.reveal!.paths[mover.playerId]).toEqual([mover.states.find((s) => s.phase === 'PLANNING')!.players.find((p) => p.id === mover.playerId)!.position, step]);
    expect(rev.reveal!.paths[idle.playerId]).toEqual([startIdle]);
    const des = await idle.waitPhase('DESTRUCTION', 1);
    expect(des.destruction!.targets).toHaveLength(1);
  });

  it('starts a new match with Play Again and can return to the lobby', async () => {
    const cs = await room(2, { gridSize: 5 });
    const { destroyer } = await toPlanning(cs);
    const runner = cs.find((c) => c !== destroyer)!;
    await lock(runner, []);
    await lock(destroyer, [], [runner.me.position!]);
    await runner.waitPhase('GAME_OVER');
    const host = cs[0];
    const other = cs[1];
    expect(await other.emit(C2S.playAgain, {})).toEqual({ ok: false, error: 'NOT_HOST' });
    expect((await host.emit(C2S.playAgain, {})).ok).toBe(true);
    const s = await other.waitPhase('COUNTDOWN');
    expect(s.holes).not.toContain(cellKey(runner.states.find((x) => x.destruction)!.destruction!.targets[0]));
    expect(s.players.every((p) => p.alive && p.inMatch)).toBe(true);
    expect(s.matchId).toBe(2);
    await other.waitPhase('PLANNING', 1);
  });
});
