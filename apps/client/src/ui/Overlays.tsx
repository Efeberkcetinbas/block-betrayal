import { useMT } from './modes/modeText';
import { ModeIntro, RoundBanner } from './modes/ModeHUD';
import { useEffect, useRef } from 'react';
import { WORLDS } from '@bb/shared';
import { useT } from '../i18n';
import { useSettings } from '../store/settings';
import { audio } from '../audio/AudioManager';
import { useGame } from '../store/game';
import { usePhaseRemaining, useTick } from './common';

function MatchCountdown() {
  const t = useT();
  const lang = useSettings((s) => s.lang);
  const room = useGame((s) => s.room)!;
  const { remaining } = usePhaseRemaining();
  const n = Math.max(1, Math.ceil(remaining / 1000));
  const last = useRef(0);
  useEffect(() => {
    if (n !== last.current) {
      last.current = n;
      audio.play('countdown');
    }
  }, [n]);
  return (
    <div className="center-overlay">
      <div style={{ textAlign: 'center' }} className="arena-intro">
        <div className="arena-name" data-testid="arena-name">
          {WORLDS[room.mapId].name[lang]}
        </div>
        <div style={{ fontWeight: 900, letterSpacing: '0.2em', color: 'var(--blue)' }}>{t.getReady.toUpperCase()}</div>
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
    <div className="center-overlay" style={{ placeItems: 'start center', paddingTop: 'max(11vh, 66px)' }}>
      <div key={n} className="big-count small" data-testid="final-countdown">
        {n}
      </div>
    </div>
  );
}

function BigWord({ text, cls, testId }: { text: string; cls: string; testId: string }) {
  return (
    <div className="center-overlay" style={{ placeItems: 'start center', paddingTop: 'max(11vh, 66px)' }}>
      <div className={`big-count ${cls}`} data-testid={testId}>
        {text}
      </div>
    </div>
  );
}

function resultTitle(t: ReturnType<typeof useT>, count: number, alive: number, meSurvived: boolean): string {
  if (alive === 2 && count > 0) return t.resFinalTwo;
  if (count === 0) return meSurvived ? t.resYouSurvived : t.resNoOne;
  if (count === 1) return t.resOne;
  if (count === 2) return t.resDouble;
  if (count === 3) return t.resTriple;
  return t.resMass;
}

export function Overlays() {
  const t = useT();
  const mt = useMT();
  const room = useGame((s) => s.room)!;
  const priv = useGame((s) => s.priv);
  const playerId = useGame((s) => s.playerId);
  useTick(150);
  const me = room.players.find((p) => p.id === playerId);
  const spectator = !me || !me.inMatch || (!me.alive && room.phase !== 'GAME_OVER');
  const fellMoving = room.reveal?.fellDuringMove ?? [];
  const crushed = room.destruction?.eliminated ?? [];
  const fallen = [...new Set([...fellMoving, ...crushed])];
  const nameOf = (id: string) => room.players.find((p) => p.id === id);
  const iFell = !!me && fallen.includes(me.id);
  const meSurvived = !!me && me.inMatch && !iFell && me.alive;
  const shrinkSoon = room.shrink.length > 0 && (room.phase === 'ROLE_ASSIGNMENT' || room.phase === 'MOVEMENT');
  // P15: several hidden destroyers this round (the count is public, never who).
  const many = (room.roundInfo?.destroyers ?? 1) > 1 ? room.roundInfo!.destroyers : 0;

  return (
    <>
      {room.phase === 'COUNTDOWN' && <MatchCountdown />}
      <ModeIntro />
      {room.phase === 'ROLE_ASSIGNMENT' && (
        <div className="center-overlay" style={{ placeItems: 'start center', paddingTop: 'max(12vh, 66px)' }}>
          {room.suddenDeath && (
            <div className="sd-banner" data-testid="sd-banner">
              <h1>⚠ {t.suddenDeathTitle}</h1>
              <p>{t.suddenDeathSub}</p>
            </div>
          )}
          {priv?.role === 'destroyer' ? (
            <div className="role-banner destroyer" data-testid="role-banner" data-role="destroyer">
              <h1>💀 {t.youAreDestroyer}</h1>
              <p>
                {priv.attackType && <b>{t.attacks[priv.attackType]} · </b>}
                {many ? mt.destroyerMany(many, priv.attackCap ?? null) : t.destroyerSub}
              </p>
              <RoundBanner />
            </div>
          ) : priv?.role === 'runner' ? (
            <div className="role-banner runner" data-testid="role-banner" data-role="runner">
              <h1>🧭 {t.chooseYourPath}</h1>
              <p>{many ? mt.runnerMany(many) : t.runnerSub}</p>
              <RoundBanner />
            </div>
          ) : (
            <div className="role-banner spec" data-testid="role-banner" data-role="spectator">
              <h1>👁 {t.spectating}</h1>
              <p>{t.spectatingSub}</p>
              <RoundBanner />
            </div>
          )}
          <div className="memo-hint">{t.memorize}</div>
        </div>
      )}
      {shrinkSoon && (
        <div className="status-strip shrink" data-testid="shrink-warning">
          🟧 {t.shrinkWarn}
        </div>
      )}
      {room.phase === 'MOVEMENT' && <FinalSeconds />}
      {room.phase === 'FREEZE' && <BigWord text={`${t.phase.FREEZE.toUpperCase()}!`} cls="freeze" testId="freeze-flash" />}
      {room.phase === 'REVEAL' && <BigWord text={`${t.reveal}`} cls="reveal" testId="reveal-flash" />}
      {room.phase === 'DANGER' && <BigWord text={`⚠ ${t.phase.DANGER.toUpperCase()}`} cls="danger" testId="danger-flash" />}
      {room.phase === 'ROUND_RESULT' && (
        <div className="center-overlay" style={{ placeItems: 'end center', paddingBottom: '22vh' }}>
          <div className="result-card panel" data-testid="round-result" data-count={fallen.length}>
            <h2>{resultTitle(t, fallen.length, room.aliveCount, meSurvived)}</h2>
            {fallen.length > 0 && (
              <div className="fell-list">
                {crushed.map((id) => (
                  <span key={id} style={{ borderColor: nameOf(id)?.color }}>
                    {nameOf(id)?.name} {t.fell}
                  </span>
                ))}
                {fellMoving
                  .filter((id) => !crushed.includes(id))
                  .map((id) => (
                    <span key={id} style={{ borderColor: nameOf(id)?.color }}>
                      {nameOf(id)?.name} {t.fellOffEdge}
                    </span>
                  ))}
              </div>
            )}
            <div className="hint" style={{ marginTop: 8 }}>
              {room.aliveCount} {t.survivors}
            </div>
          </div>
        </div>
      )}
      {iFell && (room.phase === 'COLLAPSE' || room.phase === 'ROUND_RESULT') && (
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
