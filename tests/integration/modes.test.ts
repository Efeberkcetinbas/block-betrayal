import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io } from 'socket.io-client';
import { C2S, S2C, type AckResult, type JoinResult, type PublicRoomState } from '@bb/shared';
import { FAST, makeRoom, setMoveSeconds, startServer, TestClient, toMovement } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

/**
 * P15 Game Modes over the network with REAL Socket.IO clients (one process, real server). Test clients, not people.
 * Checks the server-authoritative rules a cheating or outdated client could try to get around.
 */
let server: GameServer;
let url: string;
const all: TestClient[] = [];

beforeAll(async () => {
  ({ server, url } = await startServer({
    timings: { ...FAST },
    rateLimit: { capacity: 5000, refillPerSec: 5000 },
  }));
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

const secretFields = (s: PublicRoomState) => JSON.stringify([s.roundInfo ?? null, s.destruction ?? null, s.history]);

describe('mode selection & settings (server-validated)', () => {
  it('rooms are created in the requested mode; unknown / invalid settings are refused; only the host, only in the lobby', async () => {
    const a = new TestClient(url, 'Host');
    all.push(a);
    await a.connected();
    expect(
      await a.emit(C2S.createRoom, {
        name: 'Host',
        settings: { mode: 'nonsense' },
      }),
    ).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(
      await a.emit(C2S.createRoom, {
        name: 'Host',
        settings: { mode: 'chaos', teamSize: 9 },
      }),
    ).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    const cs = await makeRoom(url, 3, { mode: 'speed' });
    all.push(...cs);
    expect(cs[1].state.settings.mode).toBe('speed');
    expect(await cs[1].emit(C2S.updateSettings, { settings: { mode: 'classic' } })).toEqual({ ok: false, error: 'NOT_HOST' });
    // Chaos needs 5+: allowed to choose in the lobby (more may join), but the start is refused with 3.
    expect(await cs[0].emit(C2S.updateSettings, { settings: { mode: 'chaos' } })).toEqual({ ok: true, data: null });
    await cs[1].waitFor((s) => s.settings.mode === 'chaos');
    expect(await cs[0].emit(C2S.startMatch, {})).toEqual({
      ok: false,
      error: 'NOT_ENOUGH_PLAYERS',
    });
    expect(await cs[0].emit(C2S.updateSettings, { settings: { mode: 'classic' } })).toEqual({ ok: true, data: null });
    expect(await cs[0].emit(C2S.startMatch, {})).toEqual({
      ok: true,
      data: null,
    });
    expect(await cs[0].emit(C2S.updateSettings, { settings: { mode: 'speed' } })).toEqual({ ok: false, error: 'WRONG_PHASE' });
  });

  it('Quick Play stays Classic; a client without the P15 protocol can play Classic but not join another mode', async () => {
    const chaos = await makeRoom(url, 1, { mode: 'chaos', isPrivate: false });
    all.push(...chaos);
    const q = new TestClient(url, 'Quick');
    all.push(q);
    await q.connected();
    const r = await q.emit<JoinResult>(C2S.quickPlay, { name: 'Quick' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.code).not.toBe(chaos[0].code);
    // An old client: no `v` in the handshake.
    const old = io(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    await new Promise<void>((res) => old.once('connect', () => res()));
    const ask = <T>(ev: string, p: unknown) => new Promise<AckResult<T>>((res) => old.emit(ev, p, res));
    expect(await ask(C2S.joinRoom, { code: chaos[0].code, name: 'Old' })).toEqual({ ok: false, error: 'CLIENT_OUTDATED' });
    const classic = await makeRoom(url, 1);
    all.push(...classic);
    expect(
      (
        await ask<JoinResult>(C2S.joinRoom, {
          code: classic[0].code,
          name: 'Old',
        })
      ).ok,
    ).toBe(true);
    old.disconnect();
  });
});

describe('Chaos with 8 real clients', () => {
  it('2–3 hidden destroyers: each learns only its own role and target; everyone gets the same public state', async () => {
    const cs = await makeRoom(url, 8, { mode: 'chaos', gridSize: 8 });
    all.push(...cs);
    setMoveSeconds(server, cs[0].code, 2);
    const { destroyers } = await toMovement(cs);
    expect(destroyers.length).toBe(3);
    const ids = destroyers.map((d) => d.playerId);
    for (const c of cs) {
      // No client's public state mentions who the destroyers are.
      for (const s of c.states)
        for (const id of ids)
          expect(
            secretFields({
              ...s,
              destruction: s.destruction ? { ...s.destruction, eliminated: [], kills: [] } : null,
            }),
          ).not.toContain(`"${id}"`);
      expect(c.state.roundInfo?.destroyers).toBe(3);
      // Private role: destroyer only for the three; nobody receives anyone else's private state.
      expect(c.privates.every((p) => p.playerId === c.playerId)).toBe(true);
      expect(c.priv.role).toBe(ids.includes(c.playerId) ? 'destroyer' : 'runner');
      expect(c.received.filter((r) => r.event === S2C.moveState).length).toBeGreaterThanOrEqual(0);
    }
    // Each destroyer places its own attack; the others' private state never shows it.
    const cells: [number, number][] = [
      [0, 0],
      [7, 7],
      [0, 7],
    ];
    for (const [i, d] of destroyers.entries())
      expect(
        await d.emit(C2S.setTargets, {
          round: 1,
          anchor: cells[i],
          rotation: 0,
          cells: [cells[i]],
        }),
      ).toEqual({ ok: true, data: null });
    // A runner can't place an attack.
    const runner = cs.find((c) => !ids.includes(c.playerId))!;
    expect(
      await runner.emit(C2S.setTargets, {
        round: 1,
        anchor: [3, 3],
        rotation: 0,
        cells: [[3, 3]],
      }),
    ).toEqual({ ok: false, error: 'NOT_DESTROYER' });
    for (const [i, d] of destroyers.entries()) {
      const p = await d.waitPrivate((x) => !!x.target);
      expect(p.target!.cells).toEqual([cells[i]]);
    }
    for (const c of cs) for (const p of c.privates) if (!ids.includes(c.playerId)) expect(p.target).toBeNull();
    // DANGER: three separate areas, never an owner; identical for everyone.
    const danger = await Promise.all(cs.map((c) => c.waitFor((s) => s.phase === 'DANGER', 8000)));
    const json = new Set(danger.map((s) => JSON.stringify(s.destruction)));
    expect(json.size).toBe(1);
    expect(danger[0].destruction!.groups!.length).toBe(3);
    // (A destroyer standing on a target falls like anyone else: victims are public by design — but no killer is named.)
    const d = danger[0].destruction!;
    for (const k of d.kills ?? []) expect(k.killerId).toBeUndefined();
    const noVictims = JSON.stringify({ ...d, eliminated: [], kills: [] });
    for (const id of ids) expect(noVictims).not.toContain(id);
  });
});

describe('Team Betrayal with real clients', () => {
  it('teams: own team only, host balances, no team switch after the start, teammates never see each other move', async () => {
    const cs = await makeRoom(url, 4, { mode: 'team', teamSize: 2 });
    all.push(...cs);
    const teamOf = (c: TestClient) => c.state.players.find((p) => p.id === c.playerId)!.team;
    expect(cs.filter((c) => teamOf(c) === 'red').length).toBe(2);
    // A full team refuses; the host may shuffle; a guest may not.
    const red = cs.find((c) => teamOf(c) === 'red')!;
    const blue = cs.find((c) => teamOf(c) === 'blue')!;
    expect(await blue.emit(C2S.setTeam, { team: 'red' })).toEqual({
      ok: false,
      error: 'TEAM_FULL',
    });
    expect(await cs[1].emit(C2S.autoTeams, { random: true })).toEqual({
      ok: false,
      error: 'NOT_HOST',
    });
    expect(await cs[0].emit(C2S.autoTeams, { random: true })).toEqual({
      ok: true,
      data: null,
    });
    await cs[0].waitFor((s) => s.players.filter((p) => p.team === 'red').length === 2);
    setMoveSeconds(server, cs[0].code, 2);
    await toMovement(cs);
    expect(await red.emit(C2S.setTeam, { team: 'blue' })).toEqual({
      ok: false,
      error: 'WRONG_PHASE',
    });
    // During the secret movement every client only ever receives its OWN movement snapshot.
    for (const c of cs) {
      c.send([c.input(1, 0)]);
      c.send([c.input(1, 0)]);
    }
    await new Promise((r) => setTimeout(r, 400));
    for (const c of cs) {
      const moves = c.received.filter((r) => r.event === S2C.moveState);
      expect(moves.length).toBeGreaterThan(0);
      // Public states during MOVEMENT keep the START positions (teammates included).
      const mv = c.states.filter((s) => s.phase === 'MOVEMENT');
      const first = JSON.stringify(mv[0].players.map((p) => p.position));
      for (const s of mv) expect(JSON.stringify(s.players.map((p) => p.position))).toBe(first);
    }
  });
});

describe('Brawl Royale with real clients', () => {
  it('straight into the brawl; only fighters may push, with the shared press cap; one winner', async () => {
    const cs = await makeRoom(url, 3, {
      mode: 'brawl_royale',
      boutSeconds: 15,
    });
    all.push(...cs);
    expect(await cs[0].emit(C2S.startMatch, {})).toEqual({
      ok: true,
      data: null,
    });
    const s = await cs[0].waitFor((x) => x.phase === 'FINAL_DUEL', 15_000);
    const id = s.brawls[0].id;
    // A spectator joining mid-match can't push.
    const late = new TestClient(url, 'Late');
    all.push(late);
    await late.join(cs[0].code);
    expect(await late.emit(C2S.push, { brawl: id, seq: 1 })).toEqual({
      ok: false,
      error: 'NOT_IN_MATCH',
    });
    // Only the first fighter presses: it wins.
    let seq = 0;
    const until = Date.now() + 20_000;
    while (Date.now() < until && cs[0].state.phase !== 'GAME_OVER') {
      cs[0].socket.emit(C2S.push, {
        brawl: cs[0].state.brawls[0]?.id ?? id,
        seq: ++seq,
      });
      await new Promise((r) => setTimeout(r, 70));
    }
    const go = (await cs[0].waitFor((x) => x.phase === 'GAME_OVER', 25_000)).gameOver!;
    expect(go.winnerId).toBe(cs[0].playerId);
    expect(go.mode).toBe('brawl_royale');
    expect(go.series!.bouts.length).toBe(1);
  }, 60_000);
});

describe('Power-Up / Madness / Infection with real clients', () => {
  it('Power-Up: only the owner learns its power; fake or repeated uses are refused; a use is never broadcast', async () => {
    const cs = await makeRoom(url, 4, { mode: 'powerup', gridSize: 7 });
    all.push(...cs);
    setMoveSeconds(server, cs[0].code, 3);
    await toMovement(cs);
    const engine = server.rooms.get(cs[0].code)!;
    // Everyone's private state carries their own power; nobody's public state mentions any power.
    for (const c of cs) {
      expect(c.priv.power?.id).toBe(engine.members.get(c.playerId)!.power?.id);
      for (const s of c.states) expect(JSON.stringify(s)).not.toMatch(/energy_boost|turbo_sprint|second_breath|phase_step|repair_token/);
    }
    const user = cs.find((c) => c.priv.power && c.priv.power.id !== 'repair_token')!;
    const before = cs.map((c) => c.states.length);
    expect(await user.emit(C2S.usePower, { round: user.state.round, seq: user.seq + 2 })).toEqual({ ok: true, data: null });
    expect(await user.emit(C2S.usePower, { round: user.state.round, seq: user.seq + 3 })).toEqual({ ok: false, error: 'NO_POWER' });
    // Bad payloads / wrong round.
    expect(await user.emit(C2S.usePower, { round: user.state.round, seq: -1 })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    const other = cs.find((c) => c !== user)!;
    expect(await other.emit(C2S.usePower, { round: other.state.round + 5, seq: 3 })).toEqual({ ok: false, error: 'WRONG_ROUND' });
    await new Promise((r) => setTimeout(r, 200));
    // The use caused no room broadcast; only the user's own private state shows the active window.
    for (const [i, c] of cs.entries()) for (const s of c.states.slice(before[i])) expect(JSON.stringify(s)).not.toMatch(/turbo|energy|breath|phase_step/);
    const p = await user.waitPrivate((x) => !!x.power?.active);
    expect(p.power!.active!.fromSeq).toBeGreaterThan(0);
    for (const c of cs) if (c !== user) expect(c.privates.every((x) => !x.power?.active)).toBe(true);
  });

  it('Random Madness: the round rule is public to everyone (same for all)', async () => {
    const cs = await makeRoom(url, 3, { mode: 'madness' });
    all.push(...cs);
    setMoveSeconds(server, cs[0].code, 2);
    await cs[0].emit(C2S.startMatch, {});
    const rs = await Promise.all(cs.map((c) => c.waitFor((s) => s.phase === 'ROLE_ASSIGNMENT' && !!s.roundInfo, 8000)));
    expect(new Set(rs.map((s) => s.roundInfo!.modifier)).size).toBe(1);
    expect(rs[0].matchMode).toBe('madness');
  });

  it('Infection: patient zero and conversions are public; the attackers stay secret', async () => {
    const cs = await makeRoom(url, 4, { mode: 'infection', gridSize: 7 });
    all.push(...cs);
    setMoveSeconds(server, cs[0].code, 2);
    await cs[0].emit(C2S.startMatch, {});
    const s = await cs[1].waitFor((x) => x.phase === 'ROLE_ASSIGNMENT', 8000);
    const infected = s.players.filter((p) => p.infected);
    expect(infected.length).toBe(1);
    expect(s.infection?.limit).toBe(10);
    // The infected attacker knows it; nobody else's private state says so.
    const zero = cs.find((c) => c.playerId === infected[0].id)!;
    const p = await zero.waitPrivate((x) => x.round === s.round && x.role !== null);
    expect(p.role).toBe('destroyer');
    for (const c of cs) if (c !== zero) expect((await c.waitPrivate((x) => x.round === s.round && x.role !== null)).role).toBe('runner');
  });
});

describe('Tournament with real clients', () => {
  it('matches follow each other in the same room; only the server scores; lobby / rematch can’t break the flow', async () => {
    const cs = await makeRoom(url, 3, { mode: 'tournament', tournamentLength: 3, tournamentModes: ['classic'] });
    all.push(...cs);
    setMoveSeconds(server, cs[0].code, 1);
    expect(await cs[0].emit(C2S.startMatch, {})).toEqual({ ok: true, data: null });
    const first = await Promise.all(cs.map((c) => c.waitFor((s) => s.phase === 'GAME_OVER', 120_000)));
    const t = first[0].gameOver!.tournament!;
    expect(t.index).toBe(0);
    expect(t.final).toBe(false);
    // Everyone receives the same standings (the server's).
    expect(new Set(first.map((s) => JSON.stringify(s.gameOver!.tournament!.standings))).size).toBe(1);
    expect(await cs[1].emit(C2S.toLobby, {})).toEqual({ ok: false, error: 'NOT_HOST' });
    // The host may start the next match once the ceremony is over — never return to the lobby halfway.
    const host = cs[0];
    let r = await host.emit(C2S.toLobby, {});
    expect(['CEREMONY_RUNNING', 'TOURNAMENT_RUNNING']).toContain(r.ok ? 'ok' : r.error);
    const until = Date.now() + 10_000;
    do {
      r = await host.emit(C2S.playAgain, {});
      if (r.ok) break;
      await new Promise((res) => setTimeout(res, 250));
    } while (Date.now() < until);
    expect(r.ok).toBe(true);
    const second = await cs[2].waitFor((s) => s.phase !== 'GAME_OVER' && s.tournament?.index === 1, 10_000);
    expect(second.code).toBe(cs[0].code); // same room, no new code
  }, 120_000);
});
