/**
 * P15 in-match mode HUD: a compact mode strip under the round info (never over the board centre) and a short
 * round banner (Chaos destroyer count, Random Madness rule). Everything shown is public room state — the number of
 * destroyers, never who.
 */
import { useEffect, useRef, useState } from 'react';
import { MODES, type PublicRoomState } from '@bb/shared';
import { useGame } from '../../store/game';
import { useSettings } from '../../store/settings';
import { modifierText, useMT } from './modeText';
import { TEAM_COLORS, INFECTED_COLOR } from '../../three/modeVisuals';
import { audio } from '../../audio/AudioManager';

const ROUND_PHASES = ['ROLE_ASSIGNMENT', 'MOVEMENT', 'FREEZE', 'REVEAL', 'DANGER', 'COLLAPSE', 'ROUND_RESULT'];

export function ModeStrip() {
  const mt = useMT();
  const lang = useSettings((s) => s.lang);
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const mode = room.matchMode;
  // Infection: a public conversion (published at the round result) gets its own sting.
  const infectedNow = room.infection ? room.players.filter((p) => p.inMatch && p.infected).length : 0;
  const seen = useRef({ match: -1, n: 0 });
  useEffect(() => {
    if (!room.infection) return;
    const prev = seen.current;
    if (prev.match === room.matchId && infectedNow > prev.n) audio.modeCue('infect');
    seen.current = { match: room.matchId, n: infectedNow };
  }, [infectedNow, room.matchId, room.infection]);
  if (!mode || (mode === 'classic' && !room.tournament)) return null;
  const def = MODES[mode];
  const me = room.players.find((p) => p.id === playerId);
  const chips: React.ReactNode[] = [];
  const ri = room.roundInfo;
  if (ri && ri.destroyers > 1 && ROUND_PHASES.includes(room.phase))
    chips.push(
      <span key="d" className="ms-chip danger" data-testid="hud-destroyers">
        👥 {mt.destroyers(ri.destroyers)}
      </span>,
    );
  if (ri?.modifier && ROUND_PHASES.includes(room.phase)) {
    const m = modifierText(ri.modifier, lang);
    chips.push(
      <span key="m" className="ms-chip mod" title={m.sub} data-testid="hud-modifier">
        {m.icon} {m.title}
      </span>,
    );
  }
  if (def.teams) {
    for (const t of ['red', 'blue'] as const) {
      const all = room.players.filter((p) => p.inMatch && p.team === t);
      const alive = all.filter((p) => p.alive).length;
      chips.push(
        <span
          key={t}
          className={`ms-chip team ${t}${me?.team === t ? ' mine' : ''}`}
          style={{ '--tc': TEAM_COLORS[t] } as React.CSSProperties}
          data-testid={`hud-team-${t}`}
        >
          {mt.teamName[t]} {alive}/{all.length}
        </span>,
      );
    }
  }
  if (room.series && room.series.of > 1) {
    chips.push(
      <span key="s" className="ms-chip" data-testid="hud-series">
        🥊 {mt.bout(room.series.bout, room.series.of)} · {mt.firstTo(room.series.needed)}
        {me ? ` · ${room.series.wins[me.id] ?? 0}` : ''}
      </span>,
    );
  }
  if (room.tournament) {
    const tr = room.tournament;
    const mine = tr.standings.find((s) => s.playerId === playerId);
    chips.push(
      <span key="t" className="ms-chip gold" data-testid="hud-tournament">
        🏆 {mt.matchOf(tr.index + 1, tr.schedule.length)}
        {mine ? ` · #${mine.rank} · ${mine.points} ${mt.pts}` : ''}
      </span>,
    );
  }
  if (room.infection) {
    const inMatch = room.players.filter((p) => p.inMatch);
    const inf = inMatch.filter((p) => p.infected).length;
    chips.push(
      <span key="i" className="ms-chip infection" style={{ '--tc': INFECTED_COLOR } as React.CSSProperties} data-testid="hud-infection">
        🧟 {inf} · 🧍 {inMatch.length - inf} · {mt.roundLimit(Math.max(1, room.round), room.infection.limit)}
      </span>,
    );
    if (me?.inMatch)
      chips.push(
        <span key="me" className={`ms-chip ${me.infected ? 'infection' : ''}`}>
          {me.infected ? `🧟 ${mt.youInfected}` : `🧍 ${mt.youSurvivor}`}
        </span>,
      );
  }
  return (
    <div className="mode-strip" style={{ '--mc': def.color } as React.CSSProperties} data-testid="mode-strip" data-mode={mode}>
      <span className="ms-mode">
        {def.icon} {def.text[lang].name}
      </span>
      {chips}
    </div>
  );
}

/** A short banner at the start of a round: Chaos destroyer count, Random Madness' rule, the infection goal. */
export function RoundBanner() {
  const mt = useMT();
  const lang = useSettings((s) => s.lang);
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const reduced = useSettings((s) => s.reducedMotion);
  const [shownKey, setShownKey] = useState('');
  const key = `${room.matchId}:${room.round}`;
  const ri = room.roundInfo;
  // (The number of destroyers is already in the role card's text; this adds the round's rule / goal.)
  const active = room.phase === 'ROLE_ASSIGNMENT' && !!ri && (!!ri.modifier || !!room.infection);
  useEffect(() => {
    if (active && shownKey !== key) {
      setShownKey(key);
      if (ri?.modifier) audio.modeCue('modifier');
    }
  }, [active, key, shownKey, ri?.modifier]);
  if (!active || !ri) return null;
  const mod = ri.modifier ? modifierText(ri.modifier, lang) : null;
  const me = room.players.find((p) => p.id === playerId);
  return (
    <div className={`round-banner${reduced ? ' still' : ''}`} data-testid="round-banner" role="status">
      {mod && (
        <div className="rb-line mod">
          {mod.icon} {mod.title} <small>{mod.sub}</small>
        </div>
      )}
      {room.infection && me?.inMatch && <div className="rb-line small">{me.infected ? mt.infectedGoal : mt.survivorGoal}</div>}
    </div>
  );
}

/** Public mode summary for the spectator list / tests. */
export const modeSummary = (room: PublicRoomState) => ({
  mode: room.matchMode ?? 'classic',
  destroyers: room.roundInfo?.destroyers ?? 1,
  modifier: room.roundInfo?.modifier ?? null,
});

/** P15.15 start notice: the mode (and the tournament match) during the match countdown — above the 3-2-1. */
export function ModeIntro() {
  const mt = useMT();
  const lang = useSettings((s) => s.lang);
  const room = useGame((s) => s.room)!;
  const mode = room.matchMode;
  const show =
    (room.phase === 'COUNTDOWN' || (room.phase === 'FINAL_COUNTDOWN' && mode === 'brawl_royale' && room.round <= 1)) &&
    !!mode &&
    (mode !== 'classic' || !!room.tournament);
  const introKey = show ? `${room.matchId}:${mode}` : '';
  useEffect(() => {
    if (introKey) audio.modeCue('intro', mode ?? undefined);
  }, [introKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!show || !mode) return null;
  const def = MODES[mode];
  const tr = room.tournament;
  return (
    <div className="mode-intro" style={{ '--mc': def.color } as React.CSSProperties} data-testid="mode-intro">
      {tr && (
        <div className="mi-tour">
          🏆 {mt.tournament} · {mt.matchOf(tr.index + 1, tr.schedule.length)}
        </div>
      )}
      <div className="mi-name">
        {def.icon} {def.text[lang].name}
      </div>
      <div className="mi-kind">{def.text[lang].short}</div>
    </div>
  );
}
