import { useEffect, useRef, useState } from 'react';
import { CEREMONY } from '@bb/shared';
import { audio } from '../audio/AudioManager';
import { CEREMONY_FANFARE, VICTORY_SOUNDS } from '../cosmetics/victorySounds';
import { currentCeremony, skipCeremony, useCeremony } from '../game/ceremony';
import { useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { usePT } from './royale/progressText';
import { useMT } from './modes/modeText';
import { TEAM_COLORS } from '../three/modeVisuals';

/**
 * Victory Ceremony overlay: WINNER banner + name (0.5 s), the winner's victory animation in the 3D scene
 * (1.0 s → clip end), a local Skip button. Leaves the middle of the screen free for the winner.
 * When the ceremony ends (or is skipped here) the results screen opens on this client only.
 */
export function VictoryCeremony() {
  const t = usePT();
  const mt = useMT();
  const room = useGame((s) => s.room)!;
  const [, force] = useState(0);
  const played = useRef<{ key: string; fanfare: boolean; clip: boolean }>({ key: '', fanfare: false, clip: false });
  const c = currentCeremony();
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const cur = currentCeremony();
      if (!cur || !cur.active) {
        // Ended: re-render the HUD once so the results screen opens.
        useCeremony.setState((s) => ({ tick: s.tick + 1 }));
        return;
      }
      if (played.current.key !== cur.key) played.current = { key: cur.key, fanfare: false, clip: false };
      if (!played.current.fanfare && cur.t >= CEREMONY.bannerAtMs) {
        played.current.fanfare = true;
        audio.synth(CEREMONY_FANFARE, 1.2);
        audio.duck(1.2, 0.5);
      }
      if (!played.current.clip && cur.clipT >= 0) {
        played.current.clip = true;
        audio.synth(VICTORY_SOUNDS[cur.victory] ?? VICTORY_SOUNDS['victory.cheer'], 1.3);
      }
      force((x) => (x + 1) % 1e6);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const reduced = useSettings((s) => s.reducedMotion);
  if (!c || !c.active) return null;
  const winner = room.players.find((p) => p.id === c.winnerId);
  const banner = c.t >= CEREMONY.bannerAtMs;
  // P15: the title follows the mode (team, infection side, series, tournament podium); the name is the winner / MVP.
  const go = room.gameOver;
  const champions = go?.tournament?.final ? go.tournament.standings.filter((s) => s.rank === 1) : [];
  const title = go?.teams?.winner
    ? mt.teamWins(mt.teamName[go.teams.winner])
    : go?.infection
      ? go.infection.winner === 'survivors'
        ? mt.survivorsWin
        : mt.infectedWin
      : go?.ceremony?.kind === 'podium'
        ? champions.length > 1
          ? mt.coChampions
          : mt.champion
        : go?.series && go.series.of > 1
          ? mt.seriesWinner
          : t.ceremony.winner;
  const titleColor = go?.teams?.winner ? TEAM_COLORS[go.teams.winner] : undefined;
  const sub = go?.teams?.winner || go?.infection ? `${mt.mvp}: ` : '';
  const shownName = champions.length ? champions.map((s) => s.name.replace(/^BOT /, '')).join(' · ') : (winner?.name.replace(/^BOT /, '') ?? '—');
  return (
    <div className={`ceremony${reduced ? ' still' : ''}`} data-testid="ceremony" data-victory={c.victory} data-t={Math.round(c.t)} data-ms={c.ms}>
      {banner && (
        <div className="ceremony-banner" data-testid="ceremony-banner">
          <div className="ceremony-title" style={titleColor ? { color: titleColor } : undefined} data-testid="ceremony-title">
            {title}
          </div>
          <div className="ceremony-name" style={{ color: winner?.color }}>
            {sub && <small className="ceremony-sub">{sub}</small>}
            {shownName}
          </div>
        </div>
      )}
      <div className="ceremony-bar" aria-hidden>
        <i style={{ width: `${Math.min(100, (100 * c.t) / c.ms)}%` }} />
      </div>
      {c.t >= CEREMONY.skipAfterMs && (
        <button className="btn small ghost ceremony-skip" onClick={skipCeremony} data-testid="ceremony-skip">
          {t.ceremony.skip} ⏭
        </button>
      )}
    </div>
  );
}

/** True while this client shows the ceremony (results / reward banners wait). */
export function useCeremonyActive(): boolean {
  useCeremony((s) => s.tick);
  useCeremony((s) => s.skipped);
  useGame((s) => s.room?.phase);
  useGame((s) => s.room?.matchId);
  const [, force] = useState(0);
  const c = currentCeremony();
  useEffect(() => {
    if (!c?.active) return;
    const id = setTimeout(() => force((x) => x + 1), Math.max(0, c.ms - c.t) + 20);
    return () => clearTimeout(id);
  }, [c?.key, c?.active]); // eslint-disable-line react-hooks/exhaustive-deps
  return !!c?.active;
}
