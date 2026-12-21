import { useEffect, useRef } from 'react';
import type { BrawlState, PublicPlayer } from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { audio } from '../audio/AudioManager';
import { isDuellist, myBrawl, pressFeedback, pushOnce } from '../game/showdownInput';
import { useTick } from './common';
import { serverNow } from '../store/game';

/**
 * Block Brawl / Final Showdown HUD (2–10 fighters, one or several parallel brawls):
 * intro + 3-2-1-FIGHT, brawl clock, every fighter with valid presses and how close to the edge they are,
 * next weakest-elimination timer, tie-break / server-draw announcements, the classic duel meter once two
 * are left, SPACE / PUSH prompt (fighters only), result banner(s). Spectators and players waiting elsewhere
 * see everything but cannot press. All numbers come from the public server state; the client decides nothing.
 */
export function ShowdownHUD() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const phaseStartLocal = useGame((s) => s.phaseStartLocal);
  useTick(80);
  const mine = myBrawl();
  const sd: BrawlState | undefined = mine ?? room.brawls[0];
  const fighting = isDuellist();
  const lastSec = useRef(-1);
  const lastShove = useRef(0);
  const lastOut = useRef(0);
  const panicked = useRef(false);
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  // SPACE = one press per physical key press (auto-repeat ignored, holding does nothing).
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      e.preventDefault();
      if (e.repeat) return;
      pushOnce();
    };
    const up = (e: KeyboardEvent) => e.code === 'Space' && e.preventDefault();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      audio.showdownIntensity = 0;
    };
  }, []);

  const now = serverNow();
  const left = sd?.endsAt ? Math.max(0, sd.endsAt - now) : null;
  const secs = left === null ? null : Math.ceil(left / 1000);
  const introLeft = room.phase === 'FINAL_COUNTDOWN' && room.phaseEndsAt ? Math.max(0, room.phaseEndsAt - now) : 0;
  const count = room.phase === 'FINAL_COUNTDOWN' ? Math.ceil(introLeft / 1000) : 0;
  const duel = sd?.stage === 'duel' ? sd.duel : null;
  // "Shove level": duel = |offset|; ring = the most endangered fighter still in.
  const shove = duel ? duel.offset : sd ? Math.max(0, ...sd.fighters.filter((f) => !f.out).map((f) => f.progress)) : 0;
  const danger = duel ? Math.abs(duel.offset) : shove;
  const outs = room.brawls.reduce((n, b) => n + b.fighters.filter((f) => f.out).length, 0);

  // Audio cues: 3-2-1 beeps, rising intensity in the last 10 s, last-3-seconds ticks, shoves, edge panic, falls.
  useEffect(() => {
    const s = room.phase === 'FINAL_COUNTDOWN' ? (count <= 3 ? count : -1) : room.phase === 'FINAL_DUEL' ? (secs ?? -1) : -1;
    if (s !== lastSec.current) {
      if (room.phase === 'FINAL_COUNTDOWN' && s > 0) audio.play('countdown');
      if (room.phase === 'FINAL_DUEL' && s > 0 && s <= 3) audio.play('final3');
      lastSec.current = s;
    }
    audio.showdownIntensity = room.phase === 'FINAL_DUEL' && left !== null ? Math.max(0, Math.min(1, (10_000 - left) / 10_000)) : 0;
  });
  useEffect(() => {
    if (!sd || room.phase !== 'FINAL_DUEL') return;
    if (Math.abs(shove - lastShove.current) > 1e-6) audio.play('shove');
    if (danger > 0.7 && !panicked.current) {
      panicked.current = true;
      audio.play('edgePanic');
    }
    if (danger < 0.5) panicked.current = false;
    lastShove.current = shove;
  }, [shove, danger, room.phase]);
  useEffect(() => {
    if (outs > lastOut.current && room.phase === 'FINAL_DUEL') audio.play('fall');
    lastOut.current = outs;
  }, [outs, room.phase]);

  if (!sd) return null;
  const pl = (id: string): PublicPlayer | undefined => room.players.find((p) => p.id === id);
  const sinceStart = Date.now() - phaseStartLocal;
  const pressedRecently = performance.now() - pressFeedback.at < 110;
  const fightFlash = room.phase === 'FINAL_DUEL' && sinceStart < 900;
  const reduced = useSettings.getState().reducedMotion;
  const n = sd.fighters.length;
  const title = sd.final ? t.finalShowdown : t.blockBrawl;
  const others = room.brawls.filter((b) => b.id !== sd.id);
  const me = room.players.find((p) => p.id === playerId);
  const waiting = !mine && !!me?.alive && me.inMatch;
  const nextElim = sd.stage === 'ring' && sd.nextElimAt && !sd.tiebreak ? Math.max(0, Math.ceil((sd.nextElimAt - now) / 1000)) : null;
  const tb = sd.tiebreak && room.phase === 'FINAL_DUEL' ? sd.tiebreak : null;

  return (
    <div className="showdown-hud" data-testid="showdown" data-phase={room.phase} data-brawl={sd.id} data-final={sd.final ? '1' : '0'} data-fighters={n} data-stage={sd.stage}>
      {room.phase === 'FINAL_COUNTDOWN' && (
        <div className="sd-intro">
          <h1 className={reduced ? '' : 'slam'} data-testid="brawl-title">
            {title}
          </h1>
          {n === 2 ? (
            <p>
              <b style={{ color: pl(sd.fighters[0].id)?.color }}>{pl(sd.fighters[0].id)?.name}</b> <span className="vs">VS</span>{' '}
              <b style={{ color: pl(sd.fighters[1].id)?.color }}>{pl(sd.fighters[1].id)?.name}</b>
            </p>
          ) : (
            <p className="sd-names">
              {sd.fighters.map((f, i) => (
                <span key={f.id}>
                  {i > 0 && <span className="vs">·</span>}
                  <b style={{ color: pl(f.id)?.color }}>{pl(f.id)?.name}</b>
                </span>
              ))}
            </p>
          )}
          <p className="sub">{sd.final ? (n === 2 ? t.finalSub : t.finalSubN(n)) : t.brawlSub}</p>
          {!sd.final && <p className="sub note">{t.brawlLocalNote}</p>}
          {others.length > 0 && <p className="sub">+{others.length} × {t.blockBrawl}</p>}
          {count > 0 && count <= 3 && (
            <div key={count} className="sd-count" data-testid="showdown-count">
              {count}
            </div>
          )}
        </div>
      )}
      {fightFlash && (
        <div className="sd-fight" data-testid="showdown-fight">
          {t.fight}
        </div>
      )}
      {(room.phase === 'FINAL_DUEL' || room.phase === 'FINAL_RESULT') && (
        <div className="sd-panel panel">
          <div className="sd-title">
            ⚔ {title}
            {n > 2 && <span className="sd-n"> · {t.brawlFighters(n)}</span>}
          </div>
          {room.phase === 'FINAL_DUEL' && (
            <div
              className={`sd-timer${secs !== null && secs <= 3 ? ' last3' : secs !== null && secs <= 10 ? ' last10' : ''}`}
              data-testid="showdown-timer"
              key={secs !== null && secs <= 3 ? secs : 'n'}
            >
              {secs ?? '—'}
            </div>
          )}
          {duel ? (
            <DuelRow sd={sd} a={pl(duel.a)} b={pl(duel.b)} me={playerId} pushes={t.pushes} />
          ) : (
            <div className={`br-list${sd.fighters.length >= 7 ? ' many' : ''}`} data-testid="brawl-list">
              {[...sd.fighters]
                .sort((x, y) => (x.out ? 1 : 0) - (y.out ? 1 : 0) || y.presses - x.presses)
                .map((f) => {
                  const p = pl(f.id);
                  return (
                    <div
                      key={f.id}
                      className={`br-row${f.out ? ' out' : ''}${f.id === playerId ? ' me' : ''}${f.progress > 0.6 && !f.out ? ' edge' : ''}${tb?.ids.includes(f.id) ? ' tb' : ''}`}
                      data-testid="brawl-fighter"
                      data-id={f.id}
                      data-out={f.out?.reason ?? ''}
                      data-presses={f.presses}
                    >
                      <span className="nm" style={{ color: p?.color }}>
                        {p?.name ?? '—'}
                      </span>
                      <span className="bar">
                        <i style={{ width: `${Math.min(100, f.progress * 100)}%`, background: p?.color }} />
                      </span>
                      <span className="cnt">{f.out ? t.outReason[f.out.reason] : f.presses}</span>
                    </div>
                  );
                })}
            </div>
          )}
          {nextElim !== null && room.phase === 'FINAL_DUEL' && (
            <div className="br-next" data-testid="brawl-next">
              {t.nextElim} <b>{nextElim}</b>
            </div>
          )}
          {tb && (
            <div className="br-tb" data-testid="brawl-tiebreak">
              {t.tiebreak}
            </div>
          )}
          {room.phase === 'FINAL_DUEL' &&
            (fighting ? (
              !touch && (
                <div className={`sd-prompt${pressedRecently ? ' hit' : ''}`}>
                  <kbd>SPACE</kbd> {t.pushPrompt}
                </div>
              )
            ) : (
              <div className="sd-prompt spec">👁 {waiting ? t.waitingBrawl : sd.final ? t.spectatingDuel : t.spectatingBrawl}</div>
            ))}
          {others.length > 0 && (
            <div className="br-others" data-testid="brawl-others">
              {others.map((b) => {
                const w = b.result?.winnerId ? pl(b.result.winnerId) : null;
                return (
                  <span key={b.id} className="chip" data-brawl={b.id}>
                    ⚔ {b.fighters.filter((f) => !f.out).length}/{b.fighters.length}
                    {w && <b style={{ color: w.color }}> {w.name} ✓</b>}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
      {room.phase === 'FINAL_DUEL' && fighting && touch && (
        <button
          className={`push-btn${pressedRecently ? ' hit' : ''}`}
          data-testid="push-btn"
          onPointerDown={(e) => {
            e.preventDefault();
            pushOnce(); // one touch = one press; holding does nothing
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {t.pushBtn}
        </button>
      )}
      {room.phase === 'FINAL_RESULT' && (
        <div className="sd-result">
          {[sd, ...others].map((b, i) =>
            b.result ? (
              <div key={b.id} className={i ? 'other' : ''} data-testid={i ? 'brawl-result' : 'showdown-result'} data-winner={b.result.winnerId ?? ''} data-reason={b.result.reason}>
                {i === 0 ? (
                  <h1>{b.result.winnerId ? `${pl(b.result.winnerId)?.name ?? '?'} ${t.duelWins}` : t.duelDraw}</h1>
                ) : (
                  <h2>{b.result.winnerId ? `${pl(b.result.winnerId)?.name ?? '?'} ${t.duelWins}` : t.duelDraw}</h2>
                )}
                <p>{t.duelReason[b.result.reason]}</p>
              </div>
            ) : null,
          )}
          {!sd.final && <p className="note">{t.brawlLocalNote}</p>}
        </div>
      )}
    </div>
  );
}

function DuelRow({ sd, a, b, me, pushes }: { sd: BrawlState; a?: PublicPlayer; b?: PublicPlayer; me: string | null; pushes: string }) {
  const d = sd.duel!;
  // Advantage meter: 50 % = even; the marker moves toward the player being pushed.
  const marker = 50 + d.offset * 50;
  return (
    <div className="sd-row">
      <div className={`sd-side${me === d.a ? ' me' : ''}`}>
        <span className="nm" style={{ color: a?.color }}>
          {a?.name ?? '—'}
        </span>
        <span className="cnt" data-testid="presses-a">
          {d.presses[0]}
        </span>
        <span className="lbl">{pushes}</span>
      </div>
      <div className="sd-meter" data-testid="advantage" data-offset={d.offset.toFixed(3)}>
        <i className="half l" style={{ background: a?.color }} />
        <i className="half r" style={{ background: b?.color }} />
        <b className="mark" style={{ left: `${marker}%` }} />
      </div>
      <div className={`sd-side r${me === d.b ? ' me' : ''}`}>
        <span className="nm" style={{ color: b?.color }}>
          {b?.name ?? '—'}
        </span>
        <span className="cnt" data-testid="presses-b">
          {d.presses[1]}
        </span>
        <span className="lbl">{pushes}</span>
      </div>
    </div>
  );
}
