/** P15 results: team / infection / series / tournament sections (all from the server's game-over data). */
import { useEffect, useState } from "react";
import { MODES, type GameOverData, type PublicRoomState } from "@bb/shared";
import { serverNow } from "../../store/game";
import { useSettings } from "../../store/settings";
import { TEAM_COLORS, INFECTED_COLOR } from "../../three/modeVisuals";
import { useMT } from "./modeText";

const nameOf = (
  room: PublicRoomState,
  go: GameOverData,
  id: string | null | undefined,
) =>
  (
    room.players.find((p) => p.id === id)?.name ??
    go.rankings.find((r) => r.playerId === id)?.name ??
    "—"
  ).replace(/^BOT /, "");

export function ModeResults({
  room,
  go,
  me,
}: {
  room: PublicRoomState;
  go: GameOverData;
  me: string | null;
}) {
  const mt = useMT();
  const lang = useSettings((s) => s.lang);
  const [, force] = useState(0);
  const nextAt =
    room.tournament && !room.tournament.done ? room.tournament.nextAt : null;
  useEffect(() => {
    if (!nextAt) return;
    const id = setInterval(() => force((x) => x + 1), 500);
    return () => clearInterval(id);
  }, [nextAt]);
  const blocks: React.ReactNode[] = [];
  if (go.mode && go.mode !== "classic") {
    const def = MODES[go.mode];
    blocks.push(
      <div
        key="mode"
        className="mr-mode"
        style={{ "--mc": def.color } as React.CSSProperties}
      >
        {def.icon} {def.text[lang].name}
      </div>,
    );
  }
  if (go.teams) {
    const tm = go.teams;
    blocks.push(
      <div key="teams" className="mr-teams" data-testid="result-teams">
        {(["red", "blue"] as const).map((t) => (
          <div
            key={t}
            className={`mr-team ${t}${tm.winner === t ? " won" : ""}`}
            style={{ "--tc": TEAM_COLORS[t] } as React.CSSProperties}
          >
            <b>
              {tm.winner === t ? "🏆 " : ""}
              {t === "red" ? mt.red : mt.blue}
            </b>
            <span>
              {mt.elims}: {tm.stats[t].eliminations} · {mt.alive}:{" "}
              {tm.stats[t].survivors} · {mt.friendly}: {tm.stats[t].teamKills}
            </span>
            <small>
              {tm.members[t]
                .map((id) => `${nameOf(room, go, id)}${id === me ? " ★" : ""}`)
                .join(", ")}
            </small>
          </div>
        ))}
        {tm.mvp && (
          <div className="mr-mvp">
            ⭐ {mt.mvp}: {nameOf(room, go, tm.mvp)}
          </div>
        )}
      </div>,
    );
  }
  if (go.infection) {
    const inf = go.infection;
    blocks.push(
      <div key="inf" className="mr-inf" data-testid="result-infection">
        <b
          style={{
            color: inf.winner === "infected" ? INFECTED_COLOR : "#ffd23f",
          }}
        >
          {inf.winner === "infected" ? mt.infectedWin : mt.survivorsWin}
        </b>
        <span>
          🧍 {mt.survivors}:{" "}
          {inf.survivors.map((id) => nameOf(room, go, id)).join(", ") || "—"}
        </span>
        <span>
          🧟 {mt.infected}:{" "}
          {inf.converts
            .map(
              (c) =>
                `${nameOf(room, go, c.id)}${c.how === "start" ? " (0)" : ` (${c.round})`}`,
            )
            .join(", ")}
        </span>
      </div>,
    );
  }
  if (go.series && go.series.of > 1) {
    blocks.push(
      <div key="series" className="mr-series" data-testid="result-series">
        {go.series.bouts.map((b, i) => (
          <span key={i} className="mr-bout">
            {mt.bout(i + 1, go.series!.of)}:{" "}
            {b.winnerId ? nameOf(room, go, b.winnerId) : "—"}
          </span>
        ))}
      </div>,
    );
  }
  if (go.tournament) {
    const tr = go.tournament;
    const left = nextAt
      ? Math.max(0, Math.ceil((nextAt - serverNow()) / 1000))
      : 0;
    blocks.push(
      <div key="tour" className="mr-tour" data-testid="result-tournament">
        <h3>
          🏆 {mt.tournament} · {mt.matchOf(tr.index + 1, tr.total)} ·{" "}
          {mt.standings}
        </h3>
        <table className="stats">
          <tbody>
            {tr.standings.map((s) => (
              <tr key={s.playerId} className={s.playerId === me ? "me" : ""}>
                <td>#{s.rank}</td>
                <td>
                  <span
                    className="chip"
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 3,
                      background: s.color,
                      display: "inline-block",
                      marginRight: 6,
                    }}
                  />
                  {s.name.replace(/^BOT /, "")}
                  {s.left ? " (↩)" : ""}
                </td>
                <td>
                  <b>{s.points}</b> {mt.pts}
                </td>
                <td className="sm">
                  {tr.points[s.playerId] ? `+${tr.points[s.playerId]}` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!tr.final && nextAt && (
          <div className="hint" data-testid="next-match-in">
            {mt.nextMatchIn(left)}
          </div>
        )}
      </div>,
    );
  }
  if (!blocks.length) return null;
  return <div className="mode-results">{blocks}</div>;
}
