import { C2S } from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { Btn } from './common';

export function GameOver() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const request = useGame((s) => s.request);
  const go = room.gameOver;
  if (!go) return null;
  const winner = room.players.find((p) => p.id === go.winnerId) ?? go.rankings.find((r) => r.playerId === go.winnerId);
  const isHost = room.hostId === playerId;
  const iWon = go.winnerId === playerId;

  return (
    <div className="gameover" data-testid="game-over">
      <div className="panel">
        <h1>{go.draw ? t.draw : iWon ? t.youWin : `🏆 ${winner?.name ?? ''}`}</h1>
        <div className="sub">
          {go.draw ? t.drawSub : `${t.winner}: ${winner?.name ?? '—'}`} · {t.roundsPlayed}: {go.rounds}
        </div>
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
                  <div key={h.round} className="rank-row">
                    <span className="place">{h.round}</span>
                    <span className="chip" style={{ width: 14, height: 14, borderRadius: 4, background: p?.color ?? '#888', display: 'inline-block' }} />
                    <span>💀 {h.name}</span>
                    <span className="sm">
                      🎯 {h.targets.map((c) => `(${c[0] + 1},${c[1] + 1})`).join(' ')} {h.autoTarget ? `· ${t.autoTarget}` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="actions" style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18, flexWrap: 'wrap' }}>
          {isHost ? (
            <>
              <Btn variant="orange" size="big" onClick={() => request(C2S.playAgain, {})} data-testid="play-again">
                ↻ {t.playAgain}
              </Btn>
              <Btn variant="blue" onClick={() => request(C2S.toLobby, {})} data-testid="to-lobby">
                {t.returnLobby}
              </Btn>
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
