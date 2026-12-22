/**
 * P15.2 Game mode selection (PLAY). Cards for every mode of the registry; unfinished modes are shown as
 * "coming soon" and can't be started. Durations are only shown when the bot simulator measured them.
 */
import { useState } from "react";
import {
  GameBalanceConfig,
  MAP_IDS,
  MODES,
  MODE_ESTIMATES,
  MODE_IDS,
  WORLDS,
  sanitizeName,
  type MapChoice,
  type ModeId,
  type RoomSettings,
} from "@bb/shared";
import { useGame } from "../../store/game";
import { useSettings } from "../../store/settings";
import { useUi } from "../../store/ui";
import { useT } from "../../i18n";
import { Btn, Seg } from "../common";
import { JoinModal } from "../Modals";
import { useMT } from "./modeText";

const mmss = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function ModeSelect() {
  const t = useT();
  const mt = useMT();
  const lang = useSettings((s) => s.lang);
  const name = useSettings((s) => s.name);
  const busy = useGame((s) => s.busy);
  const [sel, setSel] = useState<ModeId>("classic");
  const [joining, setJoining] = useState(false);
  const def = MODES[sel];
  const txt = def.text[lang];
  const [teamSize, setTeamSize] = useState(3);
  const [bots, setBots] = useState(5);
  const [map, setMap] = useState<MapChoice>("random");
  const est = MODE_ESTIMATES[sel];
  const minBots = Math.max(1, def.minPlayers - 1);
  const maxBots = def.maxPlayers - 1;
  const practiceBots = def.teams
    ? 2 * teamSize - 1
    : Math.max(minBots, Math.min(maxBots, bots));

  const guard = (fn: () => void) => () => {
    if (!sanitizeName(name)) {
      useGame.getState().toast(t.enterName, "error");
      useUi.getState().go("home");
      return;
    }
    fn();
  };
  // Classic sends no mode field at all (exactly what older servers expect).
  const modeSettings = (): Partial<RoomSettings> =>
    sel === "classic" ? {} : { mode: sel, ...(def.teams ? { teamSize } : {}) };

  return (
    <div className="modes-screen" data-testid="mode-select">
      <header className="modes-head">
        <Btn
          variant="ghost"
          size="small"
          onClick={() => useUi.getState().go("home")}
          data-testid="modes-back"
        >
          ← {mt.back}
        </Btn>
        <h2>{mt.title}</h2>
      </header>
      <div className="modes-body">
        <div className="mode-grid" role="listbox" aria-label={mt.title}>
          {MODE_IDS.map((id) => {
            const m = MODES[id];
            const e = MODE_ESTIMATES[id];
            return (
              <button
                key={id}
                role="option"
                aria-selected={sel === id}
                className={`mode-card${sel === id ? " on" : ""}${m.ready ? "" : " soon"}`}
                style={{ "--mc": m.color } as React.CSSProperties}
                onClick={() => setSel(id)}
                data-testid={`mode-${id}`}
              >
                <span className="mode-icon" aria-hidden>
                  {m.icon}
                </span>
                <span className="mode-txt">
                  <b>{m.text[lang].name}</b>
                  <small>{m.text[lang].short}</small>
                  <span className="mode-meta">
                    👥 {mt.players(m.minPlayers, m.maxPlayers)}
                    {e ? ` · ⏱ ${mmss(e.median)}` : ""}
                  </span>
                </span>
                {!m.ready && <span className="mode-soon">{mt.comingSoon}</span>}
              </button>
            );
          })}
        </div>
        <section
          className="mode-detail panel"
          style={{ "--mc": def.color } as React.CSSProperties}
          data-testid="mode-detail"
        >
          <div className="mode-detail-top">
            <span className="mode-icon big" aria-hidden>
              {def.icon}
            </span>
            <div>
              <h3>{txt.name}</h3>
              <p className="mode-short">{txt.short}</p>
            </div>
          </div>
          <dl className="mode-facts">
            <dt>{mt.kind}</dt>
            <dd>{txt.kind}</dd>
            <dt>👥</dt>
            <dd>{mt.players(def.minPlayers, def.maxPlayers)}</dd>
            <dt>⚔</dt>
            <dd>{def.teams ? mt.teamsReq : mt.noTeams}</dd>
            <dt>⏱ {mt.duration}</dt>
            <dd data-testid="mode-duration">
              {est
                ? mt.durationBots(mmss(est.lo), mmss(est.hi), est.matches)
                : mt.durationUnknown}
            </dd>
            <dt>🤖</dt>
            <dd>{def.practice ? mt.practiceYes : mt.practiceNo}</dd>
          </dl>
          <h4>{mt.rules}</h4>
          <ul className="mode-rules">
            {txt.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {!def.ready ? (
            <p className="hint">{mt.notReadyHint}</p>
          ) : (
            <>
              {def.teams && (
                <div className="setting-row">
                  <span>{mt.teamSize}</span>
                  <div className="ctl">
                    <Seg
                      value={teamSize}
                      options={GameBalanceConfig.modes.team.sizes.map((n) => ({
                        value: n,
                        label: `${n}v${n}`,
                      }))}
                      onChange={setTeamSize}
                      testId="mode-team-size"
                    />
                  </div>
                </div>
              )}
              <div className="mode-actions">
                <Btn
                  variant="orange"
                  size="big"
                  disabled={busy}
                  onClick={guard(() =>
                    useGame
                      .getState()
                      .createRoom({ isPrivate: true, ...modeSettings() }),
                  )}
                  data-testid="mode-create"
                >
                  {mt.create}
                </Btn>
                <Btn
                  variant="blue"
                  disabled={busy}
                  onClick={guard(() => setJoining(true))}
                  data-testid="mode-join"
                >
                  {mt.join}
                </Btn>
              </div>
              <p className="hint">{mt.inviteHint}</p>
              {def.practice && (
                <div className="mode-practice">
                  {!def.teams && (
                    <div className="setting-row">
                      <span>
                        {mt.bots}: <b>{practiceBots}</b>
                      </span>
                      <div className="ctl">
                        <input
                          className="slider"
                          type="range"
                          min={minBots}
                          max={maxBots}
                          value={practiceBots}
                          onChange={(e) => setBots(Number(e.target.value))}
                          data-testid="mode-bots"
                        />
                      </div>
                    </div>
                  )}
                  <div className="setting-row">
                    <span>{t.map}</span>
                    <div className="ctl">
                      <select
                        className="select"
                        value={map}
                        onChange={(e) => setMap(e.target.value as MapChoice)}
                      >
                        <option value="random">🎲 {t.randomMap}</option>
                        {MAP_IDS.map((id) => (
                          <option key={id} value={id}>
                            {WORLDS[id].name[lang]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <Btn
                    variant="green"
                    onClick={guard(() =>
                      useGame
                        .getState()
                        .startPractice(practiceBots, {
                          map,
                          gridSize: "auto",
                          ...modeSettings(),
                        }),
                    )}
                    data-testid="mode-practice"
                  >
                    🤖 {mt.practice}
                  </Btn>
                </div>
              )}
            </>
          )}
        </section>
      </div>
      {joining && <JoinModal onClose={() => setJoining(false)} />}
    </div>
  );
}
