/** P15.14 Lobby: the room's game mode, its own settings, and the Red / Blue teams. All checks are the server's. */
import {
  C2S,
  GameBalanceConfig,
  MODES,
  MODE_IDS,
  TOURNAMENT_MODES,
  type ModeId,
  type ModeSettingKey,
  type PublicPlayer,
  type PublicRoomState,
  type RoomSettings,
  type TeamId,
} from "@bb/shared";
import { useGame } from "../../store/game";
import { useSettings } from "../../store/settings";
import { Btn, Seg } from "../common";
import { PlayerRow } from "../Lobby";
import { useMT } from "./modeText";

export const modeUses = (room: PublicRoomState, key: ModeSettingKey) =>
  (MODES[room.settings.mode ?? "classic"] ?? MODES.classic).settings.includes(
    key,
  );

/** Why the mode can't start yet (null = it can). Mirrors the server's checks so the button is honest. */
export function startProblem(
  room: PublicRoomState,
  mt: ReturnType<typeof useMT>,
): string | null {
  const m = MODES[room.settings.mode ?? "classic"] ?? MODES.classic;
  const n = room.players.length;
  if (n < m.minPlayers) return mt.needMin(m.minPlayers);
  if (m.teams) {
    const r = room.players.filter((p) => p.team === "red").length;
    const b = room.players.filter((p) => p.team === "blue").length;
    if (r !== b || r < 2 || r + b !== n) return mt.uneven(r, b);
  }
  return null;
}

export function ModePanel({ disabled }: { disabled: boolean }) {
  const mt = useMT();
  const lang = useSettings((s) => s.lang);
  const room = useGame((s) => s.room)!;
  const request = useGame((s) => s.request);
  const s = room.settings;
  const mode = s.mode ?? "classic";
  const def = MODES[mode] ?? MODES.classic;
  const update = (patch: Partial<RoomSettings>) =>
    request(C2S.updateSettings, { settings: patch });
  return (
    <div
      className="lobby-mode"
      style={{ "--mc": def.color } as React.CSSProperties}
      data-testid="lobby-mode"
    >
      <div className="lobby-mode-top">
        <span className="mode-icon" aria-hidden>
          {def.icon}
        </span>
        <div className="lm-text">
          <small>{mt.modeLbl}</small>
          <b data-testid="lobby-mode-name">{def.text[lang].name}</b>
          <span>{def.text[lang].short}</span>
        </div>
        {!disabled && (
          <select
            className="select"
            value={mode}
            onChange={(e) => update({ mode: e.target.value as ModeId })}
            aria-label={mt.changeMode}
            data-testid="set-mode"
          >
            {MODE_IDS.map((id) => (
              <option key={id} value={id} disabled={!MODES[id].ready}>
                {MODES[id].icon} {MODES[id].text[lang].name}
                {MODES[id].ready ? "" : ` (${mt.comingSoon})`}
              </option>
            ))}
          </select>
        )}
      </div>
      <ul className="lm-rules">
        {def.text[lang].rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {def.settings.includes("teamSize") && (
        <div className="setting-row">
          <span>{mt.teamSize}</span>
          <div className="ctl">
            <Seg
              disabled={disabled}
              value={s.teamSize}
              options={GameBalanceConfig.modes.team.sizes.map((n) => ({
                value: n,
                label: `${n}v${n}`,
              }))}
              onChange={(teamSize) => update({ teamSize })}
              testId="set-team-size"
            />
          </div>
        </div>
      )}
      {def.settings.includes("series") && (
        <div className="setting-row">
          <span>{mt.series}</span>
          <div className="ctl">
            <Seg
              disabled={disabled}
              value={s.series}
              options={GameBalanceConfig.modes.brawlRoyale.series.map((n) => ({
                value: n,
                label: mt.seriesOpts[n],
              }))}
              onChange={(series) => update({ series })}
              testId="set-series"
            />
          </div>
        </div>
      )}
      {def.settings.includes("boutSeconds") && (
        <div className="setting-row">
          <span>{mt.boutSeconds}</span>
          <div className="ctl">
            <Seg
              disabled={disabled}
              value={s.boutSeconds}
              options={GameBalanceConfig.modes.brawlRoyale.boutSeconds.map(
                (n) => ({ value: n, label: `${n} s` }),
              )}
              onChange={(boutSeconds) => update({ boutSeconds })}
              testId="set-bout"
            />
          </div>
        </div>
      )}
      {def.settings.includes("infectionRounds") && (
        <div className="setting-row">
          <span>{mt.infectionRounds}</span>
          <div className="ctl">
            <Seg
              disabled={disabled}
              value={s.infectionRounds}
              options={GameBalanceConfig.modes.infection.rounds.map((n) => ({
                value: n,
                label: String(n),
              }))}
              onChange={(infectionRounds) => update({ infectionRounds })}
              testId="set-infection-rounds"
            />
          </div>
        </div>
      )}
      {def.settings.includes("madnessEdge") && (
        <div className="setting-row" title={mt.madnessEdgeHint}>
          <span>
            {mt.madnessEdge}
            <div className="row-hint">{mt.madnessEdgeHint}</div>
          </span>
          <div className="ctl">
            <Seg
              disabled={disabled}
              value={s.madnessEdge}
              options={[
                { value: false, label: "✕" },
                { value: true, label: "✓" },
              ]}
              onChange={(madnessEdge) => update({ madnessEdge })}
              testId="set-madness-edge"
            />
          </div>
        </div>
      )}
      {def.settings.includes("tournamentLength") && (
        <div className="setting-row">
          <span>{mt.tournamentLength}</span>
          <div className="ctl">
            <Seg
              disabled={disabled}
              value={s.tournamentLength}
              options={[
                ...GameBalanceConfig.modes.tournament.lengths.map((n) => ({
                  value: n as number | "random",
                  label: String(n),
                })),
                { value: "random" as const, label: mt.randomTournament },
              ]}
              onChange={(tournamentLength) => update({ tournamentLength })}
              testId="set-tournament-length"
            />
          </div>
        </div>
      )}
      {def.settings.includes("tournamentModes") && (
        <div className="setting-row col">
          <span>{mt.tournamentModes}</span>
          <div className="mode-chips" data-testid="set-tournament-modes">
            {TOURNAMENT_MODES.filter((m) => MODES[m].ready).map((m) => {
              const on = s.tournamentModes.includes(m);
              const next = on
                ? s.tournamentModes.filter((x) => x !== m)
                : [...s.tournamentModes, m];
              return (
                <button
                  key={m}
                  className={`chip-btn${on ? " on" : ""}`}
                  disabled={disabled || (on && next.length === 0)}
                  onClick={() =>
                    update({
                      tournamentModes: next.filter((x) => MODES[x].ready),
                    })
                  }
                >
                  {MODES[m].icon} {MODES[m].text[lang].name}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function TeamPanel({ isHost }: { isHost: boolean }) {
  const mt = useMT();
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const request = useGame((s) => s.request);
  const size = room.settings.teamSize;
  const of = (t: TeamId) => room.players.filter((p) => p.team === t);
  const me = room.players.find((p) => p.id === playerId);
  const missing = 2 * size - room.players.length;
  const col = (t: TeamId, list: PublicPlayer[]) => (
    <div className={`team-col ${t}`} data-testid={`team-${t}`}>
      <h4>
        {t === "red" ? mt.red : mt.blue}{" "}
        <small>
          {list.length}/{size}
        </small>
      </h4>
      {list.map((p) => (
        <PlayerRow key={p.id} p={p} me={p.id === playerId} profile>
          {p.isBot && isHost && (
            <button
              className="badge wait"
              style={{ border: 0, cursor: "pointer" }}
              onClick={() => request(C2S.removeBot, { playerId: p.id })}
            >
              ✕
            </button>
          )}
          {!p.isBot && (
            <span className={`badge ${p.lobbyReady ? "ready" : "wait"}`}>
              {p.lobbyReady ? "✓" : "…"}
            </span>
          )}
        </PlayerRow>
      ))}
      {me && me.team !== t && (
        <Btn
          variant="ghost"
          size="small"
          disabled={list.length >= size}
          onClick={() => request(C2S.setTeam, { team: t })}
          data-testid={`join-${t}`}
        >
          → {mt.joinTeam}
        </Btn>
      )}
    </div>
  );
  return (
    <div className="team-panel">
      <div className="team-cols">
        {col("red", of("red"))}
        {col("blue", of("blue"))}
      </div>
      {isHost && (
        <div className="team-actions">
          <Btn
            size="small"
            variant="blue"
            onClick={() => request(C2S.autoTeams, { random: false })}
            data-testid="teams-balance"
          >
            ⚖ {mt.autoBalance}
          </Btn>
          <Btn
            size="small"
            variant="ghost"
            onClick={() => request(C2S.autoTeams, { random: true })}
            data-testid="teams-random"
          >
            🎲 {mt.randomTeams}
          </Btn>
          {missing > 0 && (
            <Btn
              size="small"
              variant="green"
              onClick={async () => {
                for (let i = 0; i < missing; i++) await request(C2S.addBot, {});
              }}
              data-testid="teams-fill"
            >
              🤖 {mt.fillBots} (+{missing})
            </Btn>
          )}
        </div>
      )}
    </div>
  );
}
