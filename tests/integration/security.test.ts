import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, DIRS, isWalkable, reachable, type Cell, type PrivateState, type PublicRoomState } from '@bb/shared';
import { lock, makeRoom, startServer, TestClient, toPlanning } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

let server: GameServer;
let url: string;
const all: TestClient[] = [];
const PRE_REVEAL = ['LOBBY', 'COUNTDOWN', 'ROLE_ASSIGNMENT', 'PLANNING', 'LOCKED'];
const PRE_DESTRUCTION = [...PRE_REVEAL, 'REVEAL'];

beforeAll(async () => {
  ({ server, url } = await startServer());
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

/** Plans a distinct 2+ step path for a client (so the serialized path is recognisable in payloads). */
function twoStepPath(c: TestClient, used: Set<string>): Cell[] {
  const s = c.state;
  const b = { size: s.gridSize, holes: new Set(s.holes) };
  const from = c.me.position!;
  for (const [dx, dy] of DIRS) {
    const a: Cell = [from[0] + dx, from[1] + dy];
    if (!isWalkable(a, b)) continue;
    for (const [ex, ey] of DIRS) {
      const z: Cell = [a[0] + ex, a[1] + ey];
      const key = JSON.stringify([a, z]);
      if (isWalkable(z, b) && !(z[0] === from[0] && z[1] === from[1]) && !used.has(key)) {
        used.add(key);
        return [a, z];
      }
    }
  }
  throw new Error('no path');
}

describe('multiplayer information security', () => {
  it('never sends the secret role, targets or other players\' plans to unauthorized clients', async () => {
    const cs = await makeRoom(url, 5, { gridSize: 7, planningSeconds: 30 });
    all.push(...cs);
    const spectator = new TestClient(url, 'Spy');
    all.push(spectator);

    const { destroyer } = await toPlanning(cs);
    expect((await spectator.join(cs[0].code)).ok).toBe(true);

    const paths = new Map<string, Cell[]>();
    const used = new Set<string>();
    for (const c of cs) paths.set(c.playerId, twoStepPath(c, used));
    const runners = cs.filter((c) => c !== destroyer);
    const target: Cell = paths.get(runners[0].playerId)![1];
    for (const c of cs) {
      const r = await c.emit(C2S.setPlan, { round: 1, path: paths.get(c.playerId), ...(c === destroyer ? { targets: [target] } : {}) });
      expect(r.ok).toBe(true);
    }
    // Hold the lock a moment so any leak would have time to propagate.
    await new Promise((r) => setTimeout(r, 200));
    for (const c of cs) await lock(c, paths.get(c.playerId), c === destroyer ? [target] : undefined);
    await Promise.all([...cs, spectator].map((c) => c.waitPhase('ROUND_RESULT', 1)));

    for (const c of [...cs, spectator]) {
      const revealAt = c.received.find((m) => m.event === 'room:state' && (m.payload as PublicRoomState).phase === 'REVEAL')!.at;
      const destructionAt = c.received.find((m) => m.event === 'room:state' && (m.payload as PublicRoomState).phase === 'DESTRUCTION')!.at;

      for (const m of c.received) {
        const json = JSON.stringify(m.payload);
        if (m.event === 'player:private') {
          const p = m.payload as PrivateState;
          // Private payloads only ever describe the receiving player.
          expect(p.playerId).toBe(c.playerId);
          if (c !== destroyer) {
            expect(p.role).not.toBe('destroyer');
            expect(p.targets).toEqual([]);
          }
        }
        if (m.event === 'room:state') {
          const s = m.payload as PublicRoomState;
          // Public state never names the destroyer while a match is running.
          expect(json).not.toMatch(/destroyer/i);
          if (PRE_REVEAL.includes(s.phase)) expect(s.reveal).toBeNull();
          if (PRE_DESTRUCTION.includes(s.phase)) expect(s.destruction).toBeNull();
        }
        // Nobody (except the owner) sees a plan before the reveal...
        if (m.at < revealAt) {
          for (const [pid, path] of paths) {
            if (pid === c.playerId) continue;
            expect(json.includes(JSON.stringify(path))).toBe(false);
          }
        }
        // ...and only the destroyer sees the target before destruction.
        if (m.at < destructionAt && c !== destroyer) expect(json).not.toMatch(/"targets":\[\[/);
      }
    }
    // The spectator got no role at all.
    expect(spectator.privates.every((p) => p.role === null && p.path.length === 0)).toBe(true);
    // Every client received the same reveal at the same phase.
    const reveals = cs.map((c) => JSON.stringify(c.states.find((s) => s.phase === 'REVEAL')!.reveal));
    expect(new Set(reveals).size).toBe(1);
  });

  it('eliminated players become spectators without access to secret planning data', async () => {
    const cs = await makeRoom(url, 3, { gridSize: 5 });
    all.push(...cs);
    const { destroyer } = await toPlanning(cs);
    const [victim, other] = cs.filter((c) => c !== destroyer);
    await lock(victim, []);
    await lock(other, []);
    await lock(destroyer, [], [victim.me.position!]);
    await victim.waitPhase('PLANNING', 2);
    const before = victim.received.length;
    await new Promise((r) => setTimeout(r, 150));
    expect(victim.priv.role).toBeNull();
    expect(await victim.emit(C2S.lockPlan, { round: 2, path: [] })).toEqual({ ok: false, error: 'NOT_ALIVE' });
    for (const m of victim.received.slice(before)) {
      if (m.event === 'player:private') expect((m.payload as PrivateState).role).toBeNull();
      if (m.event === 'room:state') expect((m.payload as PublicRoomState).reveal).toBeNull();
    }
  });

  it('ignores client claims about position, death, role or winner', async () => {
    const cs = await makeRoom(url, 2, { gridSize: 5 });
    all.push(...cs);
    await toPlanning(cs);
    const c = cs[0];
    expect(await c.emit(C2S.setPlan, { round: 1, path: [], position: [0, 0] })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c.emit(C2S.setPlan, { round: 1, path: [], role: 'destroyer' })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(c.me.alive).toBe(true);
  });

  it('bots plan from public information only', async () => {
    const { BotManager, botViewFromPublic, cryptoRng } = await import('@bb/shared');
    const cs = await makeRoom(url, 1);
    all.push(...cs);
    for (let i = 0; i < 3; i++) await cs[0].emit(C2S.addBot, {});
    const s = await cs[0].waitFor((st) => st.players.length === 4);
    const bot = s.players.find((p) => p.isBot)!;
    expect(bot.name.startsWith('BOT ')).toBe(true);
    await cs[0].emit(C2S.startMatch, {});
    const planning = await cs[0].waitFor((st) => st.phase === 'PLANNING' && st.readyCount === 3);
    const view = botViewFromPublic(planning, bot.id, 'destroyer')!;
    // The view is a strict subset of the public state: no plans, no roles of others.
    expect(Object.keys(view).sort()).toEqual(['board', 'maxMoves', 'maxTargets', 'others', 'role', 'self', 'selfId']);
    const plan = new BotManager(cryptoRng).plan(view);
    expect(plan.targets.length).toBeLessThanOrEqual(view.maxTargets);
    expect(plan.path.length).toBeLessThanOrEqual(view.maxMoves);
    expect(reachable(view.self, view.board, 4).size).toBeGreaterThan(0);
    // Bots are locked by the server right away; the human decides last.
    expect(planning.aliveCount).toBe(4);
  });

  it('rate limits floods of messages', async () => {
    const { server: s2, url: u2 } = await startServer({ rateLimit: { capacity: 10, refillPerSec: 1 } });
    const c = new TestClient(u2, 'Flood');
    await c.connected();
    const results = await Promise.all(Array.from({ length: 30 }, () => c.emit(C2S.ping, {})));
    expect(results.filter((r) => !r.ok && r.error === 'RATE_LIMITED').length).toBeGreaterThan(10);
    c.close();
    await s2.close();
  });

  it('rejects socket connections from origins that are not allowed (CORS)', async () => {
    const bad = await fetch(`${url}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: 'https://evil.example.com' } });
    expect(bad.status).toBe(403);
    const good = await fetch(`${url}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: 'https://efeberkcetinbas.github.io' } });
    expect(good.status).toBe(200);
    expect(good.headers.get('access-control-allow-origin')).toBe('https://efeberkcetinbas.github.io');
  });
});
