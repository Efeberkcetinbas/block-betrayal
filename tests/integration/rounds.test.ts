import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ATTACK_TYPES, C2S, MOVE_CONFIG, ROTATIONS, TICK_MS, cellKey, resolveAttack, validPlacements, walkableCells, type Cell, type Vec2 } from '@bb/shared';
import { cellOf, makeRoom, setMoveSeconds, setTarget, setTargets, sleep, startServer, TestClient, toMovement } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

let server: GameServer;
let url: string;
const all: TestClient[] = [];
const room = async (n: number, settings: Record<string, unknown> = {}, moveSeconds = 3) => {
  const cs = await makeRoom(url, n, { gridSize: 6, ...settings });
  all.push(...cs);
  setMoveSeconds(server, cs[0].code, moveSeconds);
  return cs;
};
const SPEED = MOVE_CONFIG.speeds.normal;
const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** A free block far from everybody. */
const farFreeCell = (cs: TestClient[]): Cell => {
  const s = cs[0].state;
  const positions = cs.map((c) => c.me.position!);
  const occupied = new Set(positions.map((p) => cellKey(cellOf(p))));
  return walkableCells({ size: s.gridSize, holes: new Set(s.holes) })
    .filter((c) => !occupied.has(cellKey(c)))
    .sort((a, b) => Math.min(...positions.map((p) => dist(p, b))) - Math.min(...positions.map((p) => dist(p, a))))[0];
};

beforeAll(async () => {
  ({ server, url } = await startServer());
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

describe('free real-time movement (server-authoritative)', () => {
  it('moves continuously while a key is held, stops when released, with no step limit', async () => {
    const cs = await room(2, { gridSize: 8 }, 12);
    await toMovement(cs);
    const c = cs[0];
    // Walk a long loop (12+ blocks): far more than the old 4-step limit.
    const xs = [2, 5, 5, 2, 2];
    const ys = [2, 2, 5, 5, 2];
    for (let i = 0; i < xs.length; i++) await c.walkTo([xs[i], ys[i]], { timeout: 6000 });
    const snap = await c.settle();
    expect(snap.fallen).toBe(false);
    expect(dist([snap.x, snap.y], [2, 2])).toBeLessThan(0.1);
    // Server snapshots move smoothly: never more than one tick's distance per input applied (no teleports).
    for (let i = 1; i < c.moves.length; i++) {
      const a = c.moves[i - 1];
      const b = c.moves[i];
      const maxStep = SPEED * MOVE_CONFIG.sprintMultiplier * (TICK_MS / 1000) * Math.max(1, b.seq - a.seq) + 1e-6;
      expect(dist([a.x, a.y], [b.x, b.y])).toBeLessThanOrEqual(maxStep);
    }
    expect(c.moves.length).toBeGreaterThan(20);
  });

  it('diagonal movement is never faster than straight movement', async () => {
    const cs = await room(2, { gridSize: 8 }, 6);
    await toMovement(cs);
    const [a, b] = cs;
    await Promise.all([a.walkTo([2, 3]), b.walkTo([2, 1])]);
    const a0 = await a.settle();
    const b0 = await b.settle();
    await Promise.all([a.hold(1, 0, 16), b.hold(1, 1, 16)]); // straight vs. both axes pressed
    const a1 = await a.settle();
    const b1 = await b.settle();
    const straight = dist([a0.x, a0.y], [a1.x, a1.y]);
    const diagonal = dist([b0.x, b0.y], [b1.x, b1.y]);
    expect(straight).toBeGreaterThan(1);
    // Positions are quantized to 1e-4 on the wire, hence the tiny tolerance.
    expect(diagonal).toBeLessThanOrEqual(straight + 5e-4);
    expect(Math.abs(b1.x - b0.x - (b1.y - b0.y))).toBeLessThan(1e-3); // truly diagonal
  });

  it('sprint is 1.5× faster, drains stamina in 3 s, then falls back to walking; it can be disabled', async () => {
    const cs = await room(2, { gridSize: 8 }, 9);
    await toMovement(cs);
    const c = cs[0];
    await c.walkTo([0.5, 0.5]);
    const s0 = await c.settle();
    expect(s0.stamina).toBeCloseTo(MOVE_CONFIG.staminaMax, 1);
    await c.hold(1, 0, 20, true); // 1 s sprint
    const s1 = await c.settle();
    expect(s1.stamina).toBeLessThan(MOVE_CONFIG.staminaMax - 0.9);
    expect(Math.hypot(s1.vx, s1.vy)).toBeCloseTo(SPEED * MOVE_CONFIG.sprintMultiplier, 1);
    // Keep holding sprint for > 3 s in total: the bar runs dry (exact curve is unit-tested).
    await c.hold(0, 1, 24, true);
    await c.hold(0, -1, 30, true);
    const s2 = await c.settle();
    expect(s2.stamina).toBeLessThan(0.2);
    expect(s2.fallen).toBe(false);

    const cs2 = await room(2, { gridSize: 8, sprint: false }, 5);
    await toMovement(cs2);
    const d = cs2[0];
    await d.walkTo([1, 3.5]);
    await d.hold(1, 0, 12, true);
    const n = await d.settle();
    expect(Math.hypot(n.vx, n.vy)).toBeLessThanOrEqual(SPEED + 0.01);
    expect(n.stamina).toBeCloseTo(MOVE_CONFIG.staminaMax, 1);
  });

  it('walking off the platform makes you fall; nobody else learns it before the reveal', async () => {
    const cs = await room(3, { gridSize: 5 }, 3);
    await toMovement(cs);
    const [jumper, other] = cs;
    const p = jumper.me.position!;
    await jumper.hold(p[0] <= 2 ? -1 : 1, 0, 40);
    await sleep(150);
    expect(jumper.lastMove.fallen).toBe(true);
    expect(await jumper.emit(C2S.moveInput, { round: 1, inputs: [jumper.input(1, 0)] })).toEqual({ ok: false, error: 'NOT_ALIVE' });
    const reveal = await other.waitPhase('REVEAL', 1);
    expect(reveal.reveal!.fellDuringMove).toContain(jumper.playerId);
    for (const s of other.states.filter((st) => st.phase === 'MOVEMENT')) {
      expect(s.players.find((pl) => pl.id === jumper.playerId)!.alive).toBe(true);
      expect(s.reveal).toBeNull();
    }
    const elim = await other.waitPhase('ROUND_RESULT', 1);
    expect(elim.players.find((pl) => pl.id === jumper.playerId)!.alive).toBe(false);
  });

  it('locks movement when time is up and reveals everyone at their true final position', async () => {
    const cs = await room(3, { gridSize: 6 }, 3);
    await toMovement(cs);
    const targets: Vec2[] = [
      [1.3, 1.6],
      [4.2, 2.7],
      [2.6, 4.4],
    ];
    await Promise.all(cs.map((c, i) => c.walkTo(targets[i])));
    const finals = await Promise.all(cs.map((c) => c.settle()));
    const rev = await cs[0].waitPhase('REVEAL', 1, 8000);
    cs.forEach((c, i) => {
      expect(rev.reveal!.finals[c.playerId]).toEqual([finals[i].x, finals[i].y]);
      expect(rev.players.find((pl) => pl.id === c.playerId)!.position).toEqual([finals[i].x, finals[i].y]);
    });
    expect((await cs[1].emit(C2S.moveInput, { round: 1, inputs: [cs[1].input(1, 0)] })).ok).toBe(false);
    const reveals = cs.map((c) => JSON.stringify(c.states.find((s) => s.phase === 'REVEAL')!.reveal));
    expect(new Set(reveals).size).toBe(1);
  });

  it('target rules: only the destroyer may target, can move it until time is up, invalid placements are refused', async () => {
    const cs = await room(3, { gridSize: 6 }, 3);
    const { destroyer } = await toMovement(cs);
    const runner = cs.find((c) => c !== destroyer)!;
    expect(runner.priv.target).toBeNull();
    expect(destroyer.priv.attackType).toBe('single');
    expect(await setTarget(runner, [1, 1])).toEqual({ ok: false, error: 'NOT_DESTROYER' });
    expect(await setTarget(destroyer, [17, 1])).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await setTarget(destroyer, [16, 1])).toEqual({ ok: false, error: 'INVALID_TARGET' }); // anchor may overhang, but no block there
    expect(await setTarget(destroyer, [1, 1], 7)).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await destroyer.emit(C2S.setTargets, { round: 1, targets: [[1, 1]] })).toEqual({ ok: false, error: 'BAD_PAYLOAD' }); // old API
    expect(await setTarget(destroyer, [5, 7])).toEqual({ ok: false, error: 'INVALID_TARGET' });
    expect(await setTarget(destroyer, [1, 1])).toEqual({ ok: true, data: null });
    const final = farFreeCell(cs);
    expect(await setTarget(destroyer, final)).toEqual({ ok: true, data: null }); // clicking again moves it
    const p = await destroyer.waitPrivate((pr) => !!pr.target && cellKey(pr.target.anchor) === cellKey(final));
    expect(p.target!.cells).toEqual([final]);
    const d = await runner.waitPhase('DANGER', 1, 8000);
    expect(d.destruction!.targets).toEqual([final]);
    expect(await setTarget(destroyer, [1, 1])).toEqual({ ok: false, error: 'WRONG_PHASE' });
  });

  it('mixed attack shapes: the type is public before moving, placement + rotation are secret and resolve on the server', async () => {
    const cs = await room(3, { gridSize: 7, attackMode: 'mixed' }, 3);
    expect((await cs[0].emit(C2S.startMatch, {})).ok).toBe(true);
    for (let round = 1; round <= 4; round++) {
      const obs = await cs[0].waitPhase('ROLE_ASSIGNMENT', round, 10_000);
      const type = obs.attackType;
      expect(ATTACK_TYPES).toContain(type);
      const { destroyer } = await toMovement(cs, round, false);
      expect(destroyer.priv.attackType).toBe(type); // public type == private type
      const board = { size: destroyer.state.gridSize, holes: new Set(destroyer.state.holes) };
      // Place far from everyone, using the last rotation the shape supports.
      const rotation = ROTATIONS[type] - 1;
      const positions = cs.map((c) => c.me.position!);
      const spot = validPlacements(type, board)
        .filter((pl) => pl.rotation === rotation)
        .sort((a, b) => Math.min(...positions.map((p) => Math.min(...b.cells.map((c) => dist(p, c))))) - Math.min(...positions.map((p) => Math.min(...a.cells.map((c) => dist(p, c))))))[0];
      expect(await setTarget(destroyer, spot.anchor, rotation)).toEqual({ ok: true, data: null });
      const d = await cs[0].waitPhase('DANGER', round, 8000);
      const expected = resolveAttack(type, spot.anchor, rotation, board);
      expect(expected.ok).toBe(true);
      if (expected.ok) expect(d.destruction!.targets.map(cellKey).sort()).toEqual(expected.cells.map(cellKey).sort());
      const res = await cs[0].waitPhase('ROUND_RESULT', round, 8000);
      if (res.aliveCount < 2) break;
    }
  });

  it('target lock: in the last seconds the destroyer can no longer move the attack', async () => {
    const cs = await room(3, { gridSize: 6, targetLock: true }, 4);
    const { destroyer } = await toMovement(cs);
    expect(destroyer.state.targetLockAt).toBeGreaterThan(Date.now() - 5000);
    expect(await setTarget(destroyer, [1, 1])).toEqual({ ok: true, data: null });
    await sleep(Math.max(0, destroyer.state.targetLockAt! - Date.now()) + 120);
    expect(await setTarget(destroyer, [2, 2])).toEqual({ ok: false, error: 'TARGET_LOCKED' });
    const d = await cs[0].waitPhase('DANGER', 1, 8000);
    expect(d.destruction!.targets).toEqual([[1, 1]]);
  });

  it('everyone standing on the target falls (destroyer too, several at once); crossing it is safe', async () => {
    const cs = await room(3, { gridSize: 6 }, 4);
    const { destroyer } = await toMovement(cs);
    const [r1, r2] = cs.filter((c) => c !== destroyer);
    const T: Cell = [2, 2];
    await setTargets(destroyer, [T]);
    await Promise.all([
      r1.walkTo([2.2, 1.8]),
      destroyer.walkTo([1.8, 2.2]),
      (async () => {
        await r2.walkTo([2, 2]);
        await r2.walkTo([3.5, 2]);
      })(),
    ]);
    const res = await r2.waitPhase('ROUND_RESULT', 1, 10_000);
    expect(res.destruction!.targets).toEqual([T]);
    expect(res.destruction!.eliminated.sort()).toEqual([destroyer.playerId, r1.playerId].sort());
    expect(res.holes).toContain('2,2');
    const over = await r2.waitPhase('GAME_OVER');
    expect(over.gameOver!.winnerId).toBe(r2.playerId);
    expect(over.gameOver!.destroyerHistory[0].playerId).toBe(destroyer.playerId);
    expect(over.gameOver!.rankings[0].playerId).toBe(r2.playerId);
    // Match-end statistics arrive over the network with the game-over state.
    const stat = (id: string) => over.gameOver!.rankings.find((r) => r.playerId === id)!.stats;
    expect(stat(destroyer.playerId)).toMatchObject({ timesDestroyer: 1, selfHits: 1, eliminationsCaused: 1, blocksDestroyed: 1 });
    expect(stat(r2.playerId).roundsSurvived).toBe(1);
    expect(over.gameOver!.durationMs).toBeGreaterThan(0);
  });

  it('a footprint still touching the neighbouring block keeps you up; holes are permanent and make you fall', async () => {
    const cs = await room(3, { gridSize: 6 }, 3);
    const { destroyer } = await toMovement(cs);
    const [r1, r2] = cs.filter((c) => c !== destroyer);
    await setTargets(destroyer, [[3, 3]]);
    // r1 stands right at the edge of block (2,3), next to the target (3,3): still supported.
    await Promise.all([r1.walkTo([2.45, 3]), r2.walkTo([4.5, 0.6]), destroyer.walkTo([0.6, 0.6])]);
    const res = await r1.waitPhase('ROUND_RESULT', 1, 8000);
    expect(res.destruction!.eliminated).toEqual([]);
    expect(res.players.find((pl) => pl.id === r1.playerId)!.alive).toBe(true);
    await toMovement(cs, 2);
    expect(r1.state.holes).toContain('3,3');
    await r1.hold(1, 0, 16);
    await sleep(150);
    expect(r1.lastMove.fallen).toBe(true);
    expect(r1.lastMove.x).toBeGreaterThan(2.5);
  });

  it('declares a draw when everybody falls in the same round', async () => {
    const cs = await room(2, { gridSize: 5 }, 3);
    const { destroyer } = await toMovement(cs);
    const runner = cs.find((c) => c !== destroyer)!;
    await setTargets(destroyer, [[2, 2]]);
    await Promise.all([runner.walkTo([2, 2]), destroyer.walkTo([2.1, 2.1])]);
    const over = await runner.waitPhase('GAME_OVER', undefined, 10_000);
    expect(over.gameOver!.draw).toBe(true);
    expect(over.gameOver!.winnerId).toBeNull();
  });

  it('picks exactly one destroyer every round, and a random target when none was chosen', async () => {
    const cs = await room(4, { gridSize: 7 }, 1);
    for (let round = 1; round <= 3; round++) {
      const { destroyers } = await toMovement(cs, round);
      expect(destroyers).toHaveLength(1);
      expect(server.rooms.get(cs[0].code)!._secretDestroyer()).toBe(destroyers[0].playerId);
      if (round < 3) await setTargets(destroyers[0], [farFreeCell(cs)]);
      const d = await cs[0].waitPhase('DANGER', round, 8000);
      expect(d.destruction!.targets).toHaveLength(1);
      await Promise.all(cs.map((c) => c.waitPhase('ROUND_RESULT', round)));
    }
    expect(server.rooms.get(cs[0].code)!.destroyerHistory[2].autoTarget).toBe(true);
  });

  it('starts a new match with Play Again', async () => {
    const cs = await room(2, { gridSize: 5 }, 2);
    const { destroyer } = await toMovement(cs);
    const runner = cs.find((c) => c !== destroyer)!;
    await setTargets(destroyer, [cellOf(runner.me.position!)]);
    const over = await runner.waitPhase('GAME_OVER', undefined, 8000);
    expect(await cs[1].emit(C2S.playAgain, {})).toEqual({ ok: false, error: 'NOT_HOST' });
    // The winner's victory ceremony is protected: an instant rematch can't cut it for the others.
    expect(await cs[0].emit(C2S.playAgain, {})).toEqual({ ok: false, error: 'CEREMONY_RUNNING' });
    await sleep(over.gameOver!.ceremony!.ms + 100);
    expect((await cs[0].emit(C2S.playAgain, {})).ok).toBe(true);
    const s = await cs[1].waitPhase('COUNTDOWN');
    expect(s.holes).toEqual([]);
    expect(s.players.every((p) => p.alive && p.inMatch)).toBe(true);
    expect(s.matchId).toBe(2);
    await cs[1].waitPhase('MOVEMENT', 1);
  });
});

describe('anti-cheat', () => {
  it('ignores input floods (speed hack): movement never runs ahead of real time', async () => {
    const cs = await room(2, { gridSize: 8 }, 5);
    await toMovement(cs);
    const c = cs[0];
    await sleep(100);
    const t0 = Date.now();
    const p0 = c.me.position!;
    const dir = p0[0] < 4 ? 1 : -1;
    for (let i = 0; i < 10; i++) c.socket.emit(C2S.moveInput, { round: 1, inputs: Array.from({ length: 12 }, () => c.input(dir, 0)) });
    await sleep(200);
    const snap = c.lastMove;
    const elapsed = Date.now() - t0 + 300;
    const maxTicks = Math.floor(elapsed / TICK_MS) + MOVE_CONFIG.inputBurst;
    expect(Math.abs(snap.x - p0[0])).toBeLessThanOrEqual((maxTicks * SPEED * TICK_MS) / 1000 + 1e-6);
    expect(snap.seq).toBeLessThan(60); // most of the 120 flooded inputs were dropped
  });

  it('rejects positions, out-of-range inputs and unknown fields; duplicate sequence numbers are ignored', async () => {
    const cs = await room(2, { gridSize: 6 }, 4);
    await toMovement(cs);
    const c = cs[0];
    expect(await c.emit(C2S.moveInput, { round: 1, inputs: [{ s: 1, x: 5, y: 0, r: false }] })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c.emit(C2S.moveInput, { round: 1, inputs: [{ s: 1, x: 0, y: 0, r: false }], position: [0, 0] })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c.emit(C2S.moveInput, { round: 1, inputs: [{ s: 1, x: 0, y: 0, r: false, px: 3 }] })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c.emit(C2S.moveInput, { round: 2, inputs: [{ s: 1, x: 1, y: 0, r: false }] })).toEqual({ ok: false, error: 'WRONG_ROUND' });
    expect(await c.emit(C2S.moveInput, { round: 1, inputs: Array.from({ length: 13 }, (_, i) => ({ s: i + 1, x: 0, y: 0, r: false })) })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    await sleep(200);
    const dir = c.me.position![0] < 3 ? 1 : -1;
    const batch = [{ s: 50, x: dir, y: 0, r: false }];
    expect((await c.emit(C2S.moveInput, { round: 1, inputs: batch })).ok).toBe(true);
    await sleep(100);
    const once = c.lastMove;
    expect(once.seq).toBe(50);
    expect((await c.emit(C2S.moveInput, { round: 1, inputs: batch })).ok).toBe(true); // replayed duplicate
    await sleep(100);
    expect(c.lastMove.x).toBe(once.x);
    expect(c.lastMove.seq).toBe(50);
  });
});
