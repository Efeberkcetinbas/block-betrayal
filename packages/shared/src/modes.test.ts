import { describe, expect, it } from "vitest";
import {
  GameEngine,
  DEFAULT_SETTINGS,
  roomSettingsFor,
  validateNewRoom,
} from "./engine/GameEngine";
import {
  MODES,
  MODE_IDS,
  TOURNAMENT_MODES,
  chaosDestroyers,
  modeOf,
} from "./modes";
import { settingsPatchSchema } from "./schemas";
import { VirtualClock, seededRng } from "./sim";
import {
  addMatch,
  matchPoints,
  rankStandings,
  tournamentSchedule,
  type TournamentScore,
} from "./tournament";
import {
  MODIFIER_IDS,
  CONFLICTS,
  edgeFallingFor,
  modifierMove,
  modifierPool,
  type ModifierContext,
} from "./modifiers";
import { POWERS, POWER_IDS, modsAt } from "./powers";
import { Brawl } from "./showdown";
import { GameBalanceConfig } from "./balance";

const engine = (settings = {}) => {
  const clock = new VirtualClock();
  const e = new GameEngine({
    code: "MODE1",
    settings,
    scheduler: clock,
    rng: seededRng(1),
    output: { toAll: () => {}, toPlayer: () => {}, toPlayerMove: () => {} },
  });
  return { e, clock };
};

describe("P15.1 Game Mode registry", () => {
  it("defines all nine modes with TR/EN texts, player limits and settings", () => {
    expect(MODE_IDS).toEqual([
      "classic",
      "chaos",
      "brawl_royale",
      "team",
      "speed",
      "powerup",
      "madness",
      "tournament",
      "infection",
    ]);
    for (const id of MODE_IDS) {
      const m = MODES[id];
      expect(m.id).toBe(id);
      expect(m.minPlayers).toBeGreaterThanOrEqual(2);
      expect(m.maxPlayers).toBeLessThanOrEqual(10);
      expect(m.minPlayers).toBeLessThanOrEqual(m.maxPlayers);
      for (const lang of ["tr", "en"] as const) {
        expect(m.text[lang].name.length).toBeGreaterThan(2);
        expect(m.text[lang].rules.length).toBeGreaterThanOrEqual(3);
      }
      expect(m.rewards.mul).toBeGreaterThan(0);
    }
    expect(MODES.chaos.minPlayers).toBe(5);
    expect(MODES.infection.minPlayers).toBe(3);
    expect(MODES.team.teams).toBe(true);
    // Tournaments only mix modes with comparable individual placements.
    expect(TOURNAMENT_MODES).not.toContain("team");
    expect(TOURNAMENT_MODES).not.toContain("infection");
    expect(TOURNAMENT_MODES).not.toContain("tournament");
  });

  it("old room configs (no mode) are Classic; Chaos destroyer table comes from the central config", () => {
    expect(modeOf(undefined).id).toBe("classic");
    expect(modeOf("nonsense").id).toBe("classic");
    expect(roomSettingsFor({}).mode).toBe("classic");
    expect(DEFAULT_SETTINGS.mode).toBe("classic");
    expect([2, 3, 4, 5, 6, 7, 8, 9, 10].map(chaosDestroyers)).toEqual([
      1, 1, 1, 2, 2, 2, 3, 3, 3,
    ]);
  });

  it("the server refuses unknown and unfinished modes; only the host changes the mode, only in the lobby", () => {
    expect(settingsPatchSchema.safeParse({ mode: "hacked" }).success).toBe(
      false,
    );
    expect(
      settingsPatchSchema.safeParse({ mode: "chaos", extra: 1 }).success,
    ).toBe(false);
    expect(settingsPatchSchema.safeParse({ teamSize: 6 }).success).toBe(false);
    expect(
      settingsPatchSchema.safeParse({ tournamentModes: ["team"] }).success,
    ).toBe(false);
    expect(
      settingsPatchSchema.safeParse({ tournamentModes: ["classic", "classic"] })
        .success,
    ).toBe(false);
    for (const id of MODE_IDS)
      expect(validateNewRoom({ mode: id })).toBe(
        MODES[id].ready ? null : "MODE_UNAVAILABLE",
      );
    const { e } = engine();
    e.addMember("h", "Host");
    e.addMember("g", "Guest");
    expect(e.updateSettings("g", { mode: "classic" })).toBe("NOT_HOST");
    for (const id of MODE_IDS)
      if (!MODES[id].ready)
        expect(e.updateSettings("h", { mode: id })).toBe("MODE_UNAVAILABLE");
    e.startMatch("h");
    expect(e.updateSettings("h", { mode: "classic" })).toBe("WRONG_PHASE");
  });
});

describe("P15.10 tournament scoring", () => {
  const score = (id: string): TournamentScore => ({
    playerId: id,
    name: id,
    color: "#fff",
    points: 0,
    places: [],
    matches: 0,
    left: false,
  });
  it("15/12/10/8/6/5/4/3/2/1; shared places get the average (no points created or lost)", () => {
    const p = matchPoints(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((place) => ({
        playerId: `p${place}`,
        place,
      })),
    );
    expect([...p.values()]).toEqual(GameBalanceConfig.modes.tournament.points);
    const tie = matchPoints([
      { playerId: "a", place: 1 },
      { playerId: "b", place: 2 },
      { playerId: "c", place: 2 },
      { playerId: "d", place: 4 },
    ]);
    expect(tie.get("b")).toBe(11);
    expect(tie.get("c")).toBe(11);
    expect(tie.get("d")).toBe(8);
    const total = [...tie.values()].reduce((a, b) => a + b, 0);
    expect(total).toBe(15 + 12 + 10 + 8);
  });
  it("ties: points → wins → 2nd places → … → co-champions", () => {
    const scores = new Map(["a", "b", "c"].map((id) => [id, score(id)]));
    addMatch(scores, [
      { playerId: "a", place: 1 },
      { playerId: "b", place: 2 },
      { playerId: "c", place: 3 },
    ]);
    addMatch(scores, [
      { playerId: "b", place: 1 },
      { playerId: "a", place: 2 },
      { playerId: "c", place: 3 },
    ]);
    let st = rankStandings(scores.values());
    expect(st.map((s) => [s.playerId, s.points, s.rank])).toEqual([
      ["a", 27, 1],
      ["b", 27, 1],
      ["c", 20, 3],
    ]);
    // Same points, more wins first.
    const s2 = new Map(["x", "y"].map((id) => [id, score(id)]));
    s2.get("x")!.points = 24;
    s2.get("x")!.places = [0, 2];
    s2.get("y")!.points = 24;
    s2.get("y")!.places = [1, 0, 1];
    st = rankStandings(s2.values());
    expect(st.map((s) => [s.playerId, s.rank])).toEqual([
      ["y", 1],
      ["x", 2],
    ]);
  });
  it("schedules: chosen modes in turn; random tournaments pick from the chosen modes", () => {
    expect(tournamentSchedule(5, ["classic", "speed"], seededRng(1))).toEqual([
      "classic",
      "speed",
      "classic",
      "speed",
      "classic",
    ]);
    const r = tournamentSchedule(
      "random",
      ["classic", "chaos", "speed"],
      seededRng(2),
    );
    expect(r.length).toBe(GameBalanceConfig.modes.tournament.randomLength);
    for (const m of r) expect(["classic", "chaos", "speed"]).toContain(m);
  });
});

describe("P15.9 Random Madness modifier pool", () => {
  const ctx = (o: Partial<ModifierContext> = {}): ModifierContext => ({
    alive: 6,
    previous: null,
    edgeFalling: true,
    allowEdgeOverride: false,
    canShrink: true,
    suddenDeath: false,
    mixedAttacks: true,
    ...o,
  });
  it("never the previous rule; never the same one twice in a row", () => {
    for (const m of MODIFIER_IDS)
      expect(modifierPool(ctx({ previous: m }))).not.toContain(m);
  });
  it("Edge Falling OFF chosen by the host: EDGE DANGER only with the explicit Madness override", () => {
    expect(modifierPool(ctx({ edgeFalling: false }))).not.toContain(
      "edge_danger",
    );
    expect(
      modifierPool(ctx({ edgeFalling: false, allowEdgeOverride: true })),
    ).toContain("edge_danger");
    expect(modifierPool(ctx({ edgeFalling: true }))).not.toContain(
      "edge_danger",
    );
    expect(edgeFallingFor(false, "edge_danger")).toBe(true);
    expect(edgeFallingFor(true, "edge_protection")).toBe(false);
    expect(edgeFallingFor(true, null)).toBe(true);
  });
  it("rules that need players / space / normal rounds are filtered; conflicting pairs are declared", () => {
    expect(modifierPool(ctx({ alive: 3 }))).not.toContain("double_destroyer");
    expect(modifierPool(ctx({ canShrink: false }))).not.toContain(
      "early_shrink",
    );
    expect(modifierPool(ctx({ suddenDeath: true }))).not.toContain(
      "short_timer",
    );
    expect(modifierPool(ctx({ mixedAttacks: false }))).not.toContain(
      "single_strike",
    );
    for (const [a, b] of CONFLICTS) expect(a).not.toBe(b);
    expect(modifierMove("fast_feet").speedMul).toBe(
      GameBalanceConfig.modes.madness.fastFeetMul,
    );
    expect(modifierMove(null)).toEqual({ speedMul: 1 });
  });
});

describe("P15.8 powers are deterministic windows of movement inputs", () => {
  it("modifiers apply only inside [fromSeq, fromSeq + ticks); Energy Boost only on its first input", () => {
    for (const id of POWER_IDS)
      expect(POWERS[id].name.tr && POWERS[id].name.en).toBeTruthy();
    const t = { id: "turbo_sprint" as const, fromSeq: 10 };
    expect(modsAt(t, 9)).toBeNull();
    expect(modsAt(t, 10)).toEqual(POWERS.turbo_sprint.mods);
    expect(modsAt(t, 10 + POWERS.turbo_sprint.ticks - 1)).not.toBeNull();
    expect(modsAt(t, 10 + POWERS.turbo_sprint.ticks)).toBeNull();
    const e = { id: "energy_boost" as const, fromSeq: 5 };
    expect(modsAt(e, 5)).not.toBeNull();
    expect(modsAt(e, 6)).toBeNull();
    expect(modsAt({ id: "repair_token", fromSeq: 1 }, 1)).toBeNull();
  });
});

describe("P15.6 team brawl model", () => {
  const rng = seededRng(3);
  it("ends at once when only one team is left on the block; teammates never duel each other", () => {
    const team = (id: string) =>
      (id.startsWith("r") ? "red" : "blue") as "red" | "blue";
    const b = new Brawl("t1", [3, 3], ["r1", "r2"], {
      final: false,
      rng,
      teamOf: team,
    });
    b.start(0);
    expect(b.result).toEqual({ winnerId: null, reason: "team" });
    expect(b.winnerTeam).toBe("red");
    const m = new Brawl("t2", [3, 3], ["r1", "r2", "b1"], {
      final: false,
      rng,
      teamOf: team,
      durationMs: 10_000,
    });
    m.start(0);
    // Blue presses nothing → pushed off by the group → red keeps the block, nobody else falls.
    let seq = 0;
    for (let t = 0; t < 10_000 && !m.result; t += 200) {
      m.press("r1", ++seq, t);
      m.press("r2", ++seq, t);
      m.press("r1", ++seq, t + 50);
      m.press("r2", ++seq, t + 50);
      m.tick(t + 200);
    }
    expect(m.winnerTeam).toBe("red");
    expect(m.eliminations.map((e) => e.id)).toEqual(["b1"]);
    expect(m.duel).toBeNull();
  });
});
