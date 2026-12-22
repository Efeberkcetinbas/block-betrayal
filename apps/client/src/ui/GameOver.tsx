import { useEffect, useState } from 'react';
import { C2S, wonMatch } from '@bb/shared';
import { ModeResults } from './modes/ModeResults';
import { useMT } from './modes/modeText';
import { TEAM_COLORS } from '../three/modeVisuals';
import { useT } from '../i18n';
import { serverNow, useGame } from '../store/game';
import { EmoteButton } from './royale/EmoteButton';
import { Btn } from './common';
import { MatchRewards } from './royale/MatchRewards';
import { Highlights } from './royale/Highlights';
import { usePT } from './royale/progressText';

const fmt = (ms: number) => {
  const sec = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

export function GameOver() {
  const t = useT();
  const pt = usePT();
  const mt = useMT();
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const request = useGame((s) => s.request);
  const go = room.gameOver;
  const host = room.hostId === playerId;
  // After a local Skip the results can open before the server's ceremony window ends: the rematch (and emotes)
  // wait for it, so an early rematch never cuts another player's ceremony.
  const ceremonyEnd = go?.ceremony && room.phaseEndsAt ? room.phaseEndsAt - room.phaseDuration + go.ceremony.ms : 0;
  const [, force] = useState(0);
  const waitMs = Math.max(0, ceremonyEnd - serverNow());
  useEffect(() => {
    if (waitMs <= 0) return;
    const id = setTimeout(() => force((x) => x + 1), Math.min(250, waitMs + 10));
    return () => clearTimeout(id);
  });
  // Quick rematch: the host can press Enter (R) on the results screen.
  useEffect(() => {
    if (!host) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === 'r' || e.key === 'R') && !(e.target instanceof HTMLInputElement) && serverNow() >= ceremonyEnd) void request(C2S.playAgain, {});
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [host, request, ceremonyEnd]);
  if (!go) return null;
  const winner = room.players.find((p) => p.id === go.winnerId) ?? go.rankings.find((r) => r.playerId === go.winnerId);
  const isHost = room.hostId === playerId;
  // P15: "won" follows the mode (my team, my side, the series).
  const iWon = !!playerId && wonMatch(go, playerId);
  const tourRunning = !!room.tournament && !room.tournament.done;
  const heroTitle = go.teams?.winner ? mt.teamWins(mt.teamName[go.teams.winner]) : go.infection ? (go.infection.winner === 'survivors' ? mt.survivorsWin : mt.infectedWin) : go.draw ? t.draw : t.winnerBanner;

  return (
    <div className="gameover" data-testid="game-over">
      <div className="panel">
        <div className={`go-hero${go.draw ? ' draw' : ''}`} data-testid="go-hero">
          <div className="go-tag">{go.draw ? '🤝' : '🏆'}</div>
          <h1 className="go-title" style={go.teams?.winner ? { color: TEAM_COLORS[go.teams.winner] } : undefined}>
            {heroTitle}
          </h1>
          {!go.draw && (
            <div className="go-name" style={{ color: winner && 'color' in winner ? winner.color : undefined }}>
              {iWon ? t.youWin : winner?.name.replace(/^BOT /, '')}
            </div>
          )}
        </div>
        <div className="sub">
          {go.draw ? t.drawSub : `${t.winner}: ${winner?.name ?? '—'}`} · {t.roundsPlayed}: {go.rounds} · {t.matchTime}: {fmt(go.durationMs)}
        </div>
        {go.final && (
          <div className="sub go-final" data-testid="go-final">
            ⚔ {t.finalShowdown}: {t.duelReason[go.final.reason]} ·{' '}
            {Object.entries(go.final.presses)
              .map(([id, n]) => `${room.players.find((p) => p.id === id)?.name ?? '—'} ${n}`)
              .join(' – ')}
          </div>
        )}
        <ModeResults room={room} go={go} me={playerId} />
        <Highlights />
        <MatchRewards />
        <div className="go-grid">
          <div>
            <h3>{t.ranking}</h3>
            {go.rankings.map((r) => (
              <div key={r.playerId} className={`rank-row${r.place === 1 && !go.draw ? ' first' : ''}`} data-testid="rank-row">
                <span className="place">{r.place}</span>
                <span className="chip" style={{ width: 14, height: 14, borderRadius: 4, background: r.color, display: 'inline-block' }} />
                <span>
                  {r.name}
                  {r.playerId === playerId && <span style={{ color: 'var(--muted)' }}> ({t.you})</span>}
                </span>
                <span className="sm">
                  {r.eliminatedRound ? `${r.eliminatedRound}. ${t.eliminatedIn}` : `${r.roundsSurvived} ${t.survivedRounds}`}
                </span>
              </div>
            ))}
          </div>
          <div>
            <h3>{t.destroyerHistory}</h3>
            <div className="hist">
              {go.destroyerHistory.map((h) => {
                const p = room.players.find((x) => x.id === h.playerId) ?? go.rankings.find((x) => x.playerId === h.playerId);
                return (
                  <div key={`${h.round}-${h.playerId}`} className="rank-row">
                    <span className="place">{h.round}</span>
                    <span className="chip" style={{ width: 14, height: 14, borderRadius: 4, background: p?.color ?? '#888', display: 'inline-block' }} />
                    <span>💀 {h.name}</span>
                    <span className="sm">
                      {t.attacks[h.attackType]} · 🎯 {h.targets.map((c) => `(${c[0] + 1},${c[1] + 1})`).join(' ')} {h.autoTarget ? `· ${t.autoTarget}` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="span2">
            <h3>{t.matchStats}</h3>
            <table className="stats" data-testid="match-stats">
              <thead>
                <tr>
                  <th />
                  <th>{t.colSurvived}</th>
                  <th>{t.colElims}</th>
                  <th>{t.colDestroyer}</th>
                  <th>{t.colBlocks}</th>
                  <th>{t.colSelf}</th>
                  <th>{t.colClose}</th>
                </tr>
              </thead>
              <tbody>
                {go.rankings.map((r) => (
                  <tr key={r.playerId} className={r.playerId === playerId ? 'me' : ''}>
                    <td>
                      <span className="chip" style={{ width: 10, height: 10, borderRadius: 3, background: r.color, display: 'inline-block', marginRight: 6 }} />
                      {r.name.replace(/^BOT /, '')}
                    </td>
                    <td>{r.stats.roundsSurvived}</td>
                    <td>{r.stats.eliminationsCaused}</td>
                    <td>{r.stats.timesDestroyer}</td>
                    <td>{r.stats.blocksDestroyed}</td>
                    <td>{r.stats.selfHits}</td>
                    <td>{r.stats.closeCalls ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="actions go-actions" style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18, flexWrap: 'wrap' }}>
          {isHost ? (
            <>
              {waitMs <= 0 && <EmoteButton />}
              <Btn variant="orange" size="big" disabled={waitMs > 0} onClick={() => request(C2S.playAgain, {})} data-testid="play-again">
                ↻ {waitMs > 0 ? pt.ceremony.rematchIn(Math.ceil(waitMs / 1000)) : tourRunning ? mt.nextMatch : pt.rematch}
              </Btn>
              {/* A running tournament goes on by itself (the server refuses the lobby until it is over). */}
              {!tourRunning && (
                <Btn variant="blue" disabled={waitMs > 0} onClick={() => request(C2S.toLobby, {})} data-testid="to-lobby">
                  {t.returnLobby}
                </Btn>
              )}
            </>
          ) : (
            <span className="hint">{t.hostDecides}</span>
          )}
          <Btn variant="ghost" onClick={() => useGame.getState().leave()}>
            {t.leave}
          </Btn>
        </div>
      </div>
    </div>
  );
}
