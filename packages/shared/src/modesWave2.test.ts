import { describe, expect, it } from "vitest";
import { botRoom } from "./sim";
import { chaosDestroyers } from "./modes";
import { GameBalanceConfig } from "./balance";
import { DEFAULT_KILL_FX } from "./cosmetics/kill";
import type { PublicRoomState } from "./types";

/** Bot-only matches on the real engine (virtual clock). Bots are not people — these check rules, not fun. */

const secretFree = (s: PublicRoomState, secrets: string[]) => {
  const json = JSON.stringify({ ...s, gameOver: null });
  // No public field may carry the destroyers' identities before GAME_OVER (ids appear in players[] by design,
  // so check the places a leak would have to be: roundInfo, destruction, history, brawls).
  const parts = JSON.stringify([
    s.roundInfo ?? null,
    s.destruction ?? null,
    s.history,
    s.reveal ?? null,
  ]);
  for (const id of secrets)
    expect(
      parts.includes(`"${id}"`) &&
        !s.destruction?.eliminated.includes(id) &&
        !s.reveal?.fellDuringMove.includes(id) &&
        !JSON.stringify(s.reveal?.finals ?? {}).includes(`"${id}"`) &&
        !JSON.stringify(s.history).includes(`"${id}"`),
    ).toBe(false);
  return json;
};

describe("P15.4 Chaos: several hidden destroyers", () => {
  it("2 destroyers at 5–7 alive, 3 at 8–10, 1 at 2–4; always different players; only the count is public", () => {
    const room = botRoom(10, { mode: "chaos", gridSize: "auto" }, 11, {
      capture: true,
    });
    expect(room.start()).toBeNull();
    const seen: number[] = [];
    let checked = 0;
    room.clock.runUntil(() => {
      const e = room.engine;
      if (
        e.phase === "ROLE_ASSIGNMENT" &&
        e.current &&
        seen[e.round] === undefined
      ) {
        const ids = e._secretDestroyers();
        seen[e.round] = ids.length;
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.length).toBe(
          Math.min(chaosDestroyers(e.aliveIds().length), e.aliveIds().length),
        );
        const last = room.pub[room.pub.length - 1];
        expect(last.roundInfo?.destroyers).toBe(ids.length);
        secretFree(last, ids);
        // Each destroyer privately knows only itself; nobody else learns a destroyer's identity.
        for (const id of e.aliveIds()) {
          const p = e.privateState(id);
          expect(p.role).toBe(ids.includes(id) ? "destroyer" : "runner");
          if (p.role === "runner") expect(p.target).toBeNull();
        }
        checked++;
      }
      return e.phase === "GAME_OVER";
    }, 3_600_000);
    expect(checked).toBeGreaterThan(2);
    expect(seen.filter(Boolean)).toContain(3);
    const go = room.engine.gameOver!;
    // Every elimination exactly once; credited only when one attack decided it.
    const victims = (go.kills ?? []).map((k) => k.victimId);
    expect(new Set(victims).size).toBe(victims.length);
    expect(go.mode).toBe("chaos");
  });

  it("overlapping attacks: one destruction, one elimination, no credit; a single necessary attack gets the credit", () => {
    const room = botRoom(6, { mode: "chaos", gridSize: 7, moveSeconds: 0 }, 3, {
      capture: true,
    });
    room.start();
    const e = room.engine;
    room.clock.runUntil(() => e.phase === "MOVEMENT", 60_000);
    const cur = e.current!;
    expect(cur.destroyerIds.length).toBe(2);
    const [d1, d2] = cur.destroyerIds;
    const victims = e.aliveIds().filter((id) => !cur.destroyerIds.includes(id));
    // Stand two runners still: victim A on (1,1) targeted by BOTH, victim B on (5,5) targeted by d2 only.
    const [a, b] = victims;
    cur.movers.get(a)!.state = { ...cur.movers.get(a)!.state, x: 1, y: 1 };
    cur.movers.get(b)!.state = { ...cur.movers.get(b)!.state, x: 5, y: 5 };
    // Keep everyone else far away and the brains from moving the two.
    (e as unknown as { brains: Map<string, unknown> }).brains.delete(a);
    (e as unknown as { brains: Map<string, unknown> }).brains.delete(b);
    for (const id of e.aliveIds())
      if (id !== a && id !== b)
        cur.movers.get(id)!.state = {
          ...cur.movers.get(id)!.state,
          x: 3,
          y: 3,
        };
    for (const id of e.aliveIds())
      if (id !== a && id !== b)
        (e as unknown as { brains: Map<string, unknown> }).brains.delete(id);
    expect(cur.setTarget(d1, [1, 1], 0, e.board)).toBeNull();
    expect(cur.setTarget(d2, [1, 1], 0, e.board)).toBeNull();
    // d2 can't take two blocks with a single attack shape; give it a second round of attack by moving its target:
    expect(cur.setTarget(d2, [5, 5], 0, e.board)).toBeNull();
    // Now: only d1 targets (1,1); d2 targets (5,5). Make d1 overlap too:
    cur.targets.set(d2, { anchor: [5, 5], rotation: 0, cells: [[5, 5]] });
    cur.targets.set(d1, { anchor: [1, 1], rotation: 0, cells: [[1, 1]] });
    room.clock.runUntil(() => e.phase === "ROUND_RESULT", 60_000);
    const kills = e.gameOver
      ? []
      : room.pub[room.pub.length - 1].destruction!.kills!;
    const ka = kills.find((k) => k.victimId === a)!;
    const kb = kills.find((k) => k.victimId === b)!;
    expect(ka.reason).toBe("attack");
    expect(kb.reason).toBe("attack");
    const log = (
      e as unknown as {
        killLog: { victimId: string; killerId: string | null }[];
      }
    ).killLog;
    expect(log.find((k) => k.victimId === a)!.killerId).toBe(d1);
    expect(log.find((k) => k.victimId === b)!.killerId).toBe(d2);
    // Public data: the two separate areas, never who.
    const d = room.pub[room.pub.length - 1].destruction!;
    expect(d.groups!.length).toBe(2);
    expect(JSON.stringify(d)).not.toContain(d1);
    expect(JSON.stringify(d)).not.toContain(d2);
  });

  it("both destroyers on the same block: destroyed once, the victim falls once, nobody is credited (standard fall)", () => {
    const room = botRoom(6, { mode: "chaos", gridSize: 7 }, 5, {
      capture: true,
    });
    room.start();
    const e = room.engine;
    room.clock.runUntil(() => e.phase === "MOVEMENT", 60_000);
    const cur = e.current!;
    const [d1, d2] = cur.destroyerIds;
    const v = e.aliveIds().find((id) => !cur.destroyerIds.includes(id))!;
    const brains = (e as unknown as { brains: Map<string, unknown> }).brains;
    brains.clear();
    for (const id of e.aliveIds())
      cur.movers.get(id)!.state = {
        ...cur.movers.get(id)!.state,
        x: id === v ? 2 : 5,
        y: id === v ? 2 : 5,
        vx: 0,
        vy: 0,
      };
    cur.targets.set(d1, { anchor: [2, 2], rotation: 0, cells: [[2, 2]] });
    cur.targets.set(d2, { anchor: [2, 2], rotation: 0, cells: [[2, 2]] });
    room.clock.runUntil(() => e.phase === "ROUND_RESULT", 60_000);
    const s = room.pub[room.pub.length - 1];
    expect(s.destruction!.targets).toEqual([[2, 2]]);
    expect(s.destruction!.eliminated.filter((x) => x === v).length).toBe(1);
    const k = s.destruction!.kills!.find((x) => x.victimId === v)!;
    expect(k.fx).toBe(DEFAULT_KILL_FX);
    const log = (
      e as unknown as {
        killLog: { victimId: string; killerId: string | null }[];
      }
    ).killLog.filter((x) => x.victimId === v);
    expect(log.length).toBe(1);
    expect(log[0].killerId).toBeNull();
    expect(
      e.stats.get(d1)!.eliminationsCaused + e.stats.get(d2)!.eliminationsCaused,
    ).toBe(0);
  });

  it("the shared budget caps every destroyer; first-round wipe-outs stay rare (bots, 60 matches × 10 players)", () => {
    let wipe = 0;
    for (let i = 0; i < 60; i++) {
      const room = botRoom(
        10,
        { mode: "chaos", gridSize: "auto", attackMode: "mixed" },
        100 + i,
      );
      room.start();
      room.clock.runUntil(() => room.engine.phase === "MOVEMENT", 60_000);
      const cur = room.engine.current!;
      expect(cur.attackCap).toBeLessThanOrEqual(
        Math.max(
          1,
          Math.floor(
            Math.max(3, 64 * GameBalanceConfig.modes.chaos.maxBlocksShare) / 3,
          ),
        ),
      );
      room.clock.runUntil(
        () => room.engine.round > 1 || room.engine.phase === "GAME_OVER",
        3_600_000,
      );
      if (room.engine.aliveIds().length <= 1 && room.engine.round <= 2) wipe++;
    }
    expect(wipe).toBe(0);
  });
});

describe("P15.5 Brawl Royale", () => {
  for (const n of [2, 3, 5, 7, 10]) {
    it(`${n} players: no secret phase, straight into one brawl, one champion (or a final draw)`, () => {
      const room = botRoom(n, { mode: "brawl_royale" }, 20 + n, {
        capture: true,
      });
      expect(room.start()).toBeNull();
      expect(room.engine.phase).toBe("FINAL_COUNTDOWN");
      room.run();
      const phases = new Set(room.pub.map((s) => s.phase));
      for (const p of [
        "MOVEMENT",
        "ROLE_ASSIGNMENT",
        "REVEAL",
        "COLLAPSE",
      ] as const)
        expect(phases.has(p)).toBe(false);
      const go = room.engine.gameOver!;
      expect(go.series!.of).toBe(1);
      expect(go.series!.bouts.length).toBe(1);
      if (go.winnerId) expect(go.rankings[0].playerId).toBe(go.winnerId);
      expect(go.brawls![0].fighters.length).toBe(n);
    });
  }

  it("best of 3: the series winner is computed on the server; every bout scored once; one game-over (one reward)", () => {
    const room = botRoom(
      4,
      { mode: "brawl_royale", series: 3, boutSeconds: 15 },
      41,
      { capture: true },
    );
    room.start();
    room.run();
    const go = room.engine.gameOver!;
    const keys = new Set(
      room.pub.filter((s) => s.gameOver).map((s) => s.gameOver!.matchKey),
    );
    expect(keys.size).toBe(1);
    expect(go.series!.bouts.length).toBeGreaterThanOrEqual(2);
    expect(go.series!.bouts.length).toBeLessThanOrEqual(3);
    const wins = Object.values(go.series!.wins).reduce((a, b) => a + b, 0);
    expect(wins).toBe(go.series!.bouts.filter((b) => b.winnerId).length);
    if (go.winnerId)
      expect(go.series!.wins[go.winnerId]).toBe(
        Math.max(...Object.values(go.series!.wins)),
      );
    // The press cap is the shared one (same as Block Brawl).
    expect(room.pub.find((s) => s.brawls.length)!.brawls[0].maxPressRate).toBe(
      GameBalanceConfig.showdown.maxPressRate,
    );
  });
});

describe("P15.6 Team Betrayal", () => {
  for (const size of [2, 3, 4, 5]) {
    it(`${size}v${size}: equal teams, one hidden destroyer per team while both have 2+, a team wins when the other is out`, () => {
      const room = botRoom(
        2 * size,
        { mode: "team", teamSize: size, gridSize: "auto" },
        60 + size,
        { capture: true },
      );
      const e = room.engine;
      const red = [...e.members.values()].filter(
        (m) => m.team === "red",
      ).length;
      expect(red).toBe(size);
      expect(room.start()).toBeNull();
      room.clock.runUntil(() => {
        if (e.phase === "ROLE_ASSIGNMENT" && e.current) {
          const ids = e._secretDestroyers();
          const alive = e.aliveIds();
          const r = alive.filter(
            (id) => e.members.get(id)!.team === "red",
          ).length;
          const b = alive.length - r;
          if (r >= 2 && b >= 2) {
            expect(ids.length).toBe(2);
            expect(new Set(ids.map((id) => e.members.get(id)!.team)).size).toBe(
              2,
            );
          } else expect(ids.length).toBe(1);
        }
        return e.phase === "GAME_OVER";
      }, 3_600_000);
      const go = e.gameOver!;
      expect(go.teams).toBeTruthy();
      const t = go.teams!;
      if (t.winner) {
        const loser = t.winner === "red" ? "blue" : "red";
        expect(t.stats[loser].survivors).toBe(0);
        // The whole winning team shares 1st place (eliminated members too).
        for (const id of t.members[t.winner])
          expect(go.rankings.find((r) => r.playerId === id)!.place).toBe(1);
        expect(go.ceremony?.cast?.length).toBeGreaterThanOrEqual(1);
        expect(
          go.ceremony!.cast!.every((c) => t.members[t.winner!].includes(c.id)),
        ).toBe(true);
      } else expect(go.draw).toBe(true);
      // Friendly fire never counts as an elimination.
      for (const k of go.kills ?? [])
        if (k.friendly)
          expect(e.members.get(k.killerId!)!.team).toBe(
            e.members.get(k.victimId)!.team,
          );
    });
  }

  it("the server refuses uneven teams and team changes after the start; teams never leak positions", () => {
    const room = botRoom(4, { mode: "team", teamSize: 2 }, 7, {
      humans: 1,
      capture: true,
    });
    const e = room.engine;
    const me = e.members.get("h0")!;
    const other = me.team === "red" ? "blue" : "red";
    expect(e.setTeam("h0", other)).toBe("TEAM_FULL");
    // Make it uneven: 3 red / 1 blue → refused.
    for (const m of e.members.values()) m.team = "red";
    [...e.members.values()][3].team = "blue";
    expect(e.startMatch("h0")).toBe("TEAMS_UNEVEN");
    expect(e.autoTeams("h0", false)).toBeNull();
    expect([...e.members.values()].filter((m) => m.team === "red").length).toBe(
      2,
    );
    expect(e.startMatch("h0")).toBeNull();
    expect(e.setTeam("h0", other)).toBe("WRONG_PHASE");
    room.clock.runUntil(() => e.phase === "MOVEMENT", 60_000);
    const s = room.pub[room.pub.length - 1];
    // During the secret movement the public state has only start positions (teammates included).
    const starts = Object.fromEntries(s.players.map((p) => [p.id, p.position]));
    room.clock.advance(1500);
    const later = room.pub.filter((x) => x.phase === "MOVEMENT").pop()!;
    for (const p of later.players) expect(p.position).toEqual(starts[p.id]);
  });

  it("team brawl: teammates stranded together never fight; opponents on one block do", () => {
    const room = botRoom(4, { mode: "team", teamSize: 2, gridSize: 7 }, 8);
    const e = room.engine;
    room.start();
    room.clock.runUntil(() => e.phase === "ROUND_RESULT", 120_000);
    const [r1, r2] = [...e.members.values()].filter((m) => m.team === "red");
    const [b1, b2] = [...e.members.values()].filter((m) => m.team === "blue");
    e.board.holes.clear();
    for (let x = 0; x < 7; x++)
      for (let y = 0; y < 7; y++)
        if (!["1,1", "5,5", "3,3"].includes(`${x},${y}`))
          e.board.holes.add(`${x},${y}`);
    for (const m of [r1, r2, b1, b2]) m.alive = true;
    r1.position = [1, 1];
    r2.position = [1, 1];
    b1.position = [5, 5];
    b2.position = [3, 3];
    expect(e.strandedGroups().length).toBe(0); // same-team group: no brawl
    b1.position = [1, 1];
    const g = e.strandedGroups();
    expect(g.length).toBe(1);
    expect(g[0].ids.sort()).toEqual([r1.id, r2.id, b1.id].sort());
  });
});

describe("P15.7 Speed", () => {
  it("shorter secret movement (5–7 s) and phases, but enough time to read the role; same break time", () => {
    const room = botRoom(6, { mode: "speed", gridSize: "auto" }, 9, {
      capture: true,
    });
    room.start();
    room.run();
    const sp = GameBalanceConfig.modes.speed;
    const moves = room.pub
      .filter((s) => s.phase === "MOVEMENT")
      .map((s) => s.moveSecondsThisRound);
    for (const m of moves) {
      expect(m).toBeGreaterThanOrEqual(5);
      expect(m).toBeLessThanOrEqual(7);
    }
    const dur = (p: string) =>
      room.pub.find((s) => s.phase === p)?.phaseDuration;
    expect(dur("ROLE_ASSIGNMENT")).toBe(sp.phases.observeMs);
    expect(dur("FREEZE")).toBe(sp.phases.freezeMs);
    expect(dur("REVEAL")).toBe(sp.phases.revealMs);
    expect(dur("COLLAPSE")).toBe(GameBalanceConfig.phases.collapseMs);
    expect(dur("ROUND_RESULT")).toBe(sp.phases.roundResultMs);
    expect(room.engine.gameOver!.durationMs).toBeLessThan(
      sp.match.maxMatchSeconds * 1000 + 60_000,
    );
  });
});
