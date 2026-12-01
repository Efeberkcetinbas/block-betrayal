import { useEffect, useRef } from 'react';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { audio } from '../audio/AudioManager';
import { usePhaseRemaining, useTick } from './common';

function MatchCountdown() {
  const t = useT();
  const { remaining } = usePhaseRemaining();
  const n = Math.max(1, Math.ceil(remaining / 1000));
  return (
    <div className="center-overlay">
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontWeight: 900, letterSpacing: '0.2em', color: 'var(--blue)' }}>{t.matchStarting.toUpperCase()}</div>
        <div key={n} className="big-count">
          {n}
        </div>
      </div>
    </div>
  );
}

/** Final seconds of the secret movement phase. */
function FinalSeconds() {
  const { remaining } = usePhaseRemaining();
  const n = Math.ceil(remaining / 1000);
  if (n > 3 || n <= 0) return null;
  return (
    <div className="center-overlay" style={{ placeItems: 'start center', paddingTop: '16vh' }}>
      <div key={n} className="big-count small" data-testid="final-countdown">
        {n}
      </div>
    </div>
  );
}

function RevealFlash() {
  const t = useT();
  const played = useRef(false);
  useEffect(() => {
    if (!played.current) audio.play('go');
    played.current = true;
  }, []);
  return (
    <div className="center-overlay" style={{ placeItems: 'start center', paddingTop: '14vh' }}>
      <div className="big-count reveal" data-testid="reveal-flash">
        {t.reveal}
      </div>
    </div>
  );
}

export function Overlays() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const priv = useGame((s) => s.priv);
  const playerId = useGame((s) => s.playerId);
  const phaseStartLocal = useGame((s) => s.phaseStartLocal);
  useTick(150);
  const me = room.players.find((p) => p.id === playerId);
  const spectator = !me || !me.inMatch || (!me.alive && room.phase !== 'GAME_OVER');
  const fellMoving = room.reveal?.fellDuringMove ?? [];
  const crushed = room.destruction?.eliminated ?? [];
  const fallen = [...fellMoving, ...crushed];
  const nameOf = (id: string) => room.players.find((p) => p.id === id);
  const iFell = !!me && fallen.includes(me.id);
  const destructionShown = room.phase === 'DESTRUCTION' && Date.now() - phaseStartLocal > 1300;

  return (
    <>
      {room.phase === 'COUNTDOWN' && <MatchCountdown />}
      {room.phase === 'ROLE_ASSIGNMENT' && (
        <div className="center-overlay" style={{ placeItems: 'start center', paddingTop: '11vh' }}>
          {priv?.role === 'destroyer' ? (
            <div className="role-banner destroyer" data-testid="role-banner" data-role="destroyer">
              <h1>💀 {t.youAreDestroyer}</h1>
              <p>{t.destroyerSub}</p>
            </div>
          ) : priv?.role === 'runner' ? (
            <div className="role-banner runner" data-testid="role-banner" data-role="runner">
              <h1>🧭 {t.chooseYourPath}</h1>
              <p>{t.runnerSub}</p>
            </div>
          ) : (
            <div className="role-banner spec" data-testid="role-banner" data-role="spectator">
              <h1>👁 {t.spectating}</h1>
              <p>{t.spectatingSub}</p>
            </div>
          )}
          <div className="memo-hint">{t.memorize}</div>
        </div>
      )}
      {room.phase === 'MOVEMENT' && <FinalSeconds />}
      {room.phase === 'REVEAL' && <RevealFlash />}
      {(destructionShown || room.phase === 'ELIMINATION' || room.phase === 'ROUND_RESULT') && (
        <div className="center-overlay" style={{ placeItems: 'end center', paddingBottom: '22vh' }}>
          <div className="result-card panel" data-testid="round-result">
            {fallen.length ? (
              <>
                <h2>💥</h2>
                <div className="fell-list">
                  {crushed.map((id) => (
                    <span key={id} style={{ borderColor: nameOf(id)?.color }}>
                      {nameOf(id)?.name} {t.fell}
                    </span>
                  ))}
                  {fellMoving.map((id) => (
                    <span key={id} style={{ borderColor: nameOf(id)?.color }}>
                      {nameOf(id)?.name} {t.fellOffEdge}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <h2>{t.nobodyFell}</h2>
            )}
            {room.phase === 'ROUND_RESULT' && (
              <div className="hint" style={{ marginTop: 8 }}>
                {room.aliveCount} {t.survivors}
              </div>
            )}
          </div>
        </div>
      )}
      {iFell && (room.phase === 'ELIMINATION' || room.phase === 'ROUND_RESULT') && (
        <div className="you-fell">
          <h1>{t.youFell}</h1>
          <div className="hint">{t.youFellSub}</div>
        </div>
      )}
      {spectator && room.phase !== 'ROLE_ASSIGNMENT' && room.phase !== 'GAME_OVER' && !iFell && (
        <div className="status-strip" data-testid="spectator-strip">
          👁 {t.spectating}
          {me && !me.inMatch ? ` · ${t.spectatingSub}` : ''}
        </div>
      )}
    </>
  );
}
