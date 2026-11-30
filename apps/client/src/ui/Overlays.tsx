import { useEffect, useRef } from 'react';
import { DEFAULT_TIMINGS } from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { audio } from '../audio/AudioManager';
import { usePhaseRemaining, useTick } from './common';

function LockedCountdown() {
  const t = useT();
  const { remaining } = usePhaseRemaining();
  const slice = DEFAULT_TIMINGS.locked / 4;
  const elapsed = DEFAULT_TIMINGS.locked - remaining;
  const step = Math.min(3, Math.max(0, Math.floor(elapsed / slice)));
  const label = ['3', '2', '1', t.reveal][step];
  const last = useRef(-1);
  useEffect(() => {
    if (step !== last.current) {
      audio.play(step === 3 ? 'go' : 'tick');
      last.current = step;
    }
  }, [step]);
  return (
    <div className="center-overlay">
      <div key={step} className={`big-count${step === 3 ? ' reveal' : ''}`} data-testid="reveal-countdown">
        {label}
      </div>
    </div>
  );
}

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

export function Overlays() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const priv = useGame((s) => s.priv);
  const playerId = useGame((s) => s.playerId);
  const phaseStartLocal = useGame((s) => s.phaseStartLocal);
  useTick(150);
  const me = room.players.find((p) => p.id === playerId);
  const spectator = !me || !me.inMatch || (!me.alive && room.phase !== 'GAME_OVER');
  const fallen = room.destruction?.eliminated ?? [];
  const names = fallen.map((id) => room.players.find((p) => p.id === id)).filter(Boolean);
  const iFell = !!me && fallen.includes(me.id);
  const destructionShown = room.phase === 'DESTRUCTION' && Date.now() - phaseStartLocal > 1300;

  return (
    <>
      {room.phase === 'COUNTDOWN' && <MatchCountdown />}
      {room.phase === 'ROLE_ASSIGNMENT' && (
        <div className="center-overlay">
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
        </div>
      )}
      {room.phase === 'LOCKED' && <LockedCountdown />}
      {(destructionShown || room.phase === 'ELIMINATION' || room.phase === 'ROUND_RESULT') && (
        <div className="center-overlay" style={{ placeItems: 'end center', paddingBottom: '22vh' }}>
          <div className="result-card panel" data-testid="round-result">
            {names.length ? (
              <>
                <h2>💥</h2>
                <div className="fell-list">
                  {names.map((p) => (
                    <span key={p!.id} style={{ borderColor: p!.color }}>
                      {p!.name} {t.fell}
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
