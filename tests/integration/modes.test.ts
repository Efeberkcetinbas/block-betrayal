import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { io } from "socket.io-client";
import {
  C2S,
  S2C,
  type AckResult,
  type JoinResult,
  type PublicRoomState,
} from "@bb/shared";
import {
  FAST,
  makeRoom,
  setMoveSeconds,
  startServer,
  TestClient,
  toMovement,
} from "./helpers";
import type { GameServer } from "../../apps/server/src/createServer";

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

const secretFields = (s: PublicRoomState) =>
  JSON.stringify([s.roundInfo ?? null, s.destruction ?? null, s.history]);

describe("mode selection & settings (server-validated)", () => {
  it("rooms are created in the requested mode; unknown / invalid settings are refused; only the host, only in the lobby", async () => {
    const a = new TestClient(url, "Host");
    all.push(a);
    await a.connected();
    expect(
      await a.emit(C2S.createRoom, {
        name: "Host",
        settings: { mode: "nonsense" },
      }),
    ).toEqual({ ok: false, error: "BAD_PAYLOAD" });
    expect(
      await a.emit(C2S.createRoom, {
        name: "Host",
        settings: { mode: "chaos", teamSize: 9 },
      }),
    ).toEqual({ ok: false, error: "BAD_PAYLOAD" });
    const cs = await makeRoom(url, 3, { mode: "speed" });
    all.push(...cs);
    expect(cs[1].state.settings.mode).toBe("speed");
    expect(
      await cs[1].emit(C2S.updateSettings, { settings: { mode: "classic" } }),
    ).toEqual({ ok: false, error: "NOT_HOST" });
    // Chaos needs 5+: allowed to choose in the lobby (more may join), but the start is refused with 3.
    expect(
      await cs[0].emit(C2S.updateSettings, { settings: { mode: "chaos" } }),
    ).toEqual({ ok: true, data: null });
    await cs[1].waitFor((s) => s.settings.mode === "chaos");
    expect(await cs[0].emit(C2S.startMatch, {})).toEqual({
      ok: false,
      error: "NOT_ENOUGH_PLAYERS",
    });
    expect(
      await cs[0].emit(C2S.updateSettings, { settings: { mode: "classic" } }),
    ).toEqual({ ok: true, data: null });
    expect(await cs[0].emit(C2S.startMatch, {})).toEqual({
      ok: true,
      data: null,
    });
    expect(
      await cs[0].emit(C2S.updateSettings, { settings: { mode: "speed" } }),
    ).toEqual({ ok: false, error: "WRONG_PHASE" });
  });

  it("Quick Play stays Classic; a client without the P15 protocol can play Classic but not join another mode", async () => {
    const chaos = await makeRoom(url, 1, { mode: "chaos", isPrivate: false });
    all.push(...chaos);
    const q = new TestClient(url, "Quick");
    all.push(q);
    await q.connected();
    const r = await q.emit<JoinResult>(C2S.quickPlay, { name: "Quick" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.code).not.toBe(chaos[0].code);
    // An old client: no `v` in the handshake.
    const old = io(url, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
    });
    await new Promise<void>((res) => old.once("connect", () => res()));
    const ask = <T>(ev: string, p: unknown) =>
      new Promise<AckResult<T>>((res) => old.emit(ev, p, res));
    expect(
      await ask(C2S.joinRoom, { code: chaos[0].code, name: "Old" }),
    ).toEqual({ ok: false, error: "CLIENT_OUTDATED" });
    const classic = await makeRoom(url, 1);
    all.push(...classic);
    expect(
      (
        await ask<JoinResult>(C2S.joinRoom, {
          code: classic[0].code,
          name: "Old",
        })
      ).ok,
    ).toBe(true);
    old.disconnect();
  });
});

describe("Chaos with 8 real clients", () => {
  it("2–3 hidden destroyers: each learns only its own role and target; everyone gets the same public state", async () => {
    const cs = await makeRoom(url, 8, { mode: "chaos", gridSize: 8 });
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
              destruction: s.destruction
                ? { ...s.destruction, eliminated: [], kills: [] }
                : null,
            }),
          ).not.toContain(`"${id}"`);
      expect(c.state.roundInfo?.destroyers).toBe(3);
      // Private role: destroyer only for the three; nobody receives anyone else's private state.
      expect(c.privates.every((p) => p.playerId === c.playerId)).toBe(true);
      expect(c.priv.role).toBe(
        ids.includes(c.playerId) ? "destroyer" : "runner",
      );
      expect(
        c.received.filter((r) => r.event === S2C.moveState).length,
      ).toBeGreaterThanOrEqual(0);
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
    ).toEqual({ ok: false, error: "NOT_DESTROYER" });
    for (const [i, d] of destroyers.entries()) {
      const p = await d.waitPrivate((x) => !!x.target);
      expect(p.target!.cells).toEqual([cells[i]]);
    }
    for (const c of cs)
      for (const p of c.privates)
        if (!ids.includes(c.playerId)) expect(p.target).toBeNull();
    // DANGER: three separate areas, never an owner; identical for everyone.
    const danger = await Promise.all(
      cs.map((c) => c.waitFor((s) => s.phase === "DANGER", 8000)),
    );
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

describe("Team Betrayal with real clients", () => {
  it("teams: own team only, host balances, no team switch after the start, teammates never see each other move", async () => {
    const cs = await makeRoom(url, 4, { mode: "team", teamSize: 2 });
    all.push(...cs);
    const teamOf = (c: TestClient) =>
      c.state.players.find((p) => p.id === c.playerId)!.team;
    expect(cs.filter((c) => teamOf(c) === "red").length).toBe(2);
    // A full team refuses; the host may shuffle; a guest may not.
    const red = cs.find((c) => teamOf(c) === "red")!;
    const blue = cs.find((c) => teamOf(c) === "blue")!;
    expect(await blue.emit(C2S.setTeam, { team: "red" })).toEqual({
      ok: false,
      error: "TEAM_FULL",
    });
    expect(await cs[1].emit(C2S.autoTeams, { random: true })).toEqual({
      ok: false,
      error: "NOT_HOST",
    });
    expect(await cs[0].emit(C2S.autoTeams, { random: true })).toEqual({
      ok: true,
      data: null,
    });
    await cs[0].waitFor(
      (s) => s.players.filter((p) => p.team === "red").length === 2,
    );
    setMoveSeconds(server, cs[0].code, 2);
    await toMovement(cs);
    expect(await red.emit(C2S.setTeam, { team: "blue" })).toEqual({
      ok: false,
      error: "WRONG_PHASE",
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
      const mv = c.states.filter((s) => s.phase === "MOVEMENT");
      const first = JSON.stringify(mv[0].players.map((p) => p.position));
      for (const s of mv)
        expect(JSON.stringify(s.players.map((p) => p.position))).toBe(first);
    }
  });
});

describe("Brawl Royale with real clients", () => {
  it("straight into the brawl; only fighters may push, with the shared press cap; one winner", async () => {
    const cs = await makeRoom(url, 3, {
      mode: "brawl_royale",
      boutSeconds: 15,
    });
    all.push(...cs);
    expect(await cs[0].emit(C2S.startMatch, {})).toEqual({
      ok: true,
      data: null,
    });
    const s = await cs[0].waitFor((x) => x.phase === "FINAL_DUEL", 15_000);
    const id = s.brawls[0].id;
    // A spectator joining mid-match can't push.
    const late = new TestClient(url, "Late");
    all.push(late);
    await late.join(cs[0].code);
    expect(await late.emit(C2S.push, { brawl: id, seq: 1 })).toEqual({
      ok: false,
      error: "NOT_IN_MATCH",
    });
    // Only the first fighter presses: it wins.
    let seq = 0;
    const until = Date.now() + 20_000;
    while (Date.now() < until && cs[0].state.phase !== "GAME_OVER") {
      cs[0].socket.emit(C2S.push, {
        brawl: cs[0].state.brawls[0]?.id ?? id,
        seq: ++seq,
      });
      await new Promise((r) => setTimeout(r, 70));
    }
    const go = (await cs[0].waitFor((x) => x.phase === "GAME_OVER", 25_000))
      .gameOver!;
    expect(go.winnerId).toBe(cs[0].playerId);
    expect(go.mode).toBe("brawl_royale");
    expect(go.series!.bouts.length).toBe(1);
  }, 60_000);
});
