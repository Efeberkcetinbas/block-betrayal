import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, type MoveSnapshot, type PrivateState, type PublicRoomState, type Vec2 } from '@bb/shared';
import { makeRoom, setMoveSeconds, setTargets, sleep, startServer, TestClient, toMovement } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

let server: GameServer;
let url: string;
const all: TestClient[] = [];
const PRE_REVEAL = ['LOBBY', 'COUNTDOWN', 'ROLE_ASSIGNMENT', 'MOVEMENT', 'FREEZE'];
const PRE_DESTRUCTION = [...PRE_REVEAL, 'REVEAL'];
const numbersOf = (p: Vec2) => [String(p[0]), String(p[1])];

beforeAll(async () => {
  ({ server, url } = await startServer());
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

describe('multiplayer information security', () => {
  it('never sends live positions, the secret role or the target to anyone who must not know them', async () => {
    const cs = await makeRoom(url, 5, { gridSize: 7 });
    all.push(...cs);
    setMoveSeconds(server, cs[0].code, 6);
    const spectator = new TestClient(url, 'Spy');
    all.push(spectator);
    const { destroyer } = await toMovement(cs);
    expect((await spectator.join(cs[0].code)).ok).toBe(true);
    const startPositions = new Map(cs.map((c) => [c.playerId, c.me.position!]));

    // Everyone walks to a unique, odd-looking spot; the destroyer picks a target.
    const spots: Vec2[] = [
      [1.137, 1.271],
      [5.163, 1.349],
      [3.291, 3.417],
      [1.373, 5.229],
      [5.311, 5.187],
    ];
    // A target cell nobody starts on, so its coordinates can only appear in a payload if the target leaks
    // (start positions are integer cell centres and are legitimately public).
    const starts = new Set([...startPositions.values()].map((p) => `${p[0]},${p[1]}`));
    const target = ([[3, 3], [2, 4], [4, 2], [2, 2], [4, 4], [3, 5]] as [number, number][]).find((c) => !starts.has(`${c[0]},${c[1]}`))!;
    await setTargets(destroyer, [target]);
    await Promise.all(cs.map((c, i) => c.walkTo(spots[i])));
    const finals = new Map<string, Vec2>();
    for (const c of cs) {
      const m = await c.settle();
      finals.set(c.playerId, [m.x, m.y]);
    }
    await Promise.all([...cs, spectator].map((c) => c.waitPhase('ROUND_RESULT', 1, 10_000)));

    for (const c of [...cs, spectator]) {
      const revealAt = c.received.find((m) => m.event === 'room:state' && (m.payload as PublicRoomState).phase === 'REVEAL')!.at;
      const destructionAt = c.received.find((m) => m.event === 'room:state' && (m.payload as PublicRoomState).phase === 'DANGER')!.at;
      for (const m of c.received) {
        const json = JSON.stringify(m.payload);
        if (m.event === 'player:private') {
          const p = m.payload as PrivateState;
          expect(p.playerId).toBe(c.playerId); // private payloads only ever describe the receiver
          if (c !== destroyer) {
            expect(p.role).not.toBe('destroyer');
            expect(p.target).toBeNull();
            expect(p.attackType).toBeNull();
          }
        }
        if (m.event === 'player:move') {
          // Only my own position: it must match my own trajectory, never someone else's.
          const snap = m.payload as MoveSnapshot;
          expect(c).not.toBe(spectator);
          const mine = c.moves.some((x) => x.seq === snap.seq && x.x === snap.x && x.y === snap.y);
          expect(mine).toBe(true);
        }
        if (m.event === 'room:state') {
          const s = m.payload as PublicRoomState;
          expect(json).not.toMatch(/destroyer/i);
          if (PRE_REVEAL.includes(s.phase)) {
            expect(s.reveal).toBeNull();
            expect(s.effect).toBeNull(); // even the (harmless) effect id waits for the reveal
          }
          if (s.phase !== 'ROUND_RESULT') expect(s.moments).toEqual([]);
          if (PRE_DESTRUCTION.includes(s.phase)) expect(s.destruction).toBeNull();
          // During the secret phase the public state only ever has the START positions.
          if (s.phase === 'MOVEMENT') for (const p of s.players) if (startPositions.has(p.id)) expect(p.position).toEqual(startPositions.get(p.id));
        }
        if (m.at < revealAt) {
          for (const [pid, pos] of finals) {
            if (pid === c.playerId) continue;
            const [x, y] = numbersOf(pos);
            expect(json.includes(x) && json.includes(y)).toBe(false);
          }
        }
        if (m.at < destructionAt && c !== destroyer) {
          expect(json).not.toMatch(/"targets":\[\[/);
          expect(json).not.toMatch(/"anchor":\[/);
          expect(json).not.toMatch(/"cells":\[\[/);
          expect(json).not.toContain(`[${target[0]},${target[1]}]`);
        }
      }
    }
    expect(spectator.privates.every((p) => p.role === null)).toBe(true);
    expect(spectator.moves).toHaveLength(0);
    // Every client got the same reveal with everyone's true final position.
    const reveals = cs.map((c) => c.states.find((s) => s.phase === 'REVEAL')!.reveal!);
    expect(new Set(reveals.map((r) => JSON.stringify(r))).size).toBe(1);
    for (const [pid, pos] of finals) expect(reveals[0].finals[pid]).toEqual(pos);
  });

  it('eliminated players become spectators: no role, no movement, no live data', async () => {
    const cs = await makeRoom(url, 3, { gridSize: 5 });
    all.push(...cs);
    setMoveSeconds(server, cs[0].code, 2);
    const { destroyer } = await toMovement(cs);
    const victim = cs.find((c) => c !== destroyer)!;
    const p = victim.me.position!;
    await setTargets(destroyer, [[Math.round(p[0]), Math.round(p[1])]]);
    await victim.waitPhase('MOVEMENT', 2, 10_000);
    const before = victim.received.length;
    await sleep(300);
    expect(victim.priv.role).toBeNull();
    expect(await victim.emit(C2S.moveInput, { round: 2, inputs: [victim.input(1, 0)] })).toEqual({ ok: false, error: 'NOT_ALIVE' });
    for (const m of victim.received.slice(before)) {
      expect(m.event).not.toBe('player:move');
      if (m.event === 'player:private') expect((m.payload as PrivateState).role).toBeNull();
      if (m.event === 'room:state') expect((m.payload as PublicRoomState).reveal).toBeNull();
    }
  });

  it('bots act from public information only', async () => {
    const { BotManager, botViewFromPublic, cryptoRng } = await import('@bb/shared');
    const cs = await makeRoom(url, 1);
    all.push(...cs);
    for (let i = 0; i < 3; i++) await cs[0].emit(C2S.addBot, {});
    const s = await cs[0].waitFor((st) => st.players.length === 4);
    const bot = s.players.find((p) => p.isBot)!;
    expect(bot.name.startsWith('BOT ')).toBe(true);
    await cs[0].emit(C2S.startMatch, {});
    const moving = await cs[0].waitPhase('MOVEMENT', 1);
    const view = botViewFromPublic(moving, bot.id, 'destroyer', new Map())!;
    // The view is a strict subset of the public state: start positions, board, public attack type,
    // announced shrink, rules and distances seen in earlier reveals — never live positions.
    expect(Object.keys(view).sort()).toEqual(['attackType', 'board', 'observedMoves', 'others', 'role', 'self', 'selfId', 'shrink', 'speed']);
    for (const o of view.others) expect(moving.players.find((p) => p.id === o.id)!.position).toEqual(o.pos);
    const pick = new BotManager(cryptoRng).pickTarget(view, 'single', 'hard');
    expect(pick).not.toBeNull();
    // Bots really move during the round (server-simulated with the same physics).
    const rev = await cs[0].waitPhase('REVEAL', 1, 20_000);
    const moved = moving.players.filter((p) => p.isBot).some((p) => {
      const f = rev.reveal!.finals[p.id];
      return f && Math.hypot(f[0] - p.position![0], f[1] - p.position![1]) > 0.3;
    });
    expect(moved).toBe(true);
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
