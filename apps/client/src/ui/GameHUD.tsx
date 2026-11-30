import { useEffect, useRef, useState } from 'react';
import { finalCell } from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { screenToGridDir } from '../game/planning';
import { viewState } from '../three/coords';
import { audio } from '../audio/AudioManager';
import { Btn, usePhaseRemaining } from './common';
import { PlayerRow } from './Lobby';
import { SettingsModal } from './Modals';
import { Overlays } from './Overlays';
import { GameOver } from './GameOver';

type Key = 'up' | 'down' | 'left' | 'right';
const KEYMAP: Record<string, Key> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
};

const move = (k: Key) => useGame.getState().move(screenToGridDir(k, viewState.forward));

function useKeyboard() {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || e.repeat) return;
      const g = useGame.getState();
      if (KEYMAP[e.code]) {
        e.preventDefault();
        move(KEYMAP[e.code]);
      } else if (e.code === 'Backspace' || e.code === 'KeyZ') {
        e.preventDefault();
        g.undo();
      } else if (e.code === 'KeyC') g.clearPlan();
      else if (e.code === 'KeyT') g.setTargetMode(!g.targetMode);
      else if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        void g.lockPlan();
      } else if (e.code === 'KeyQ') viewState.rotateRequest -= 1;
      else if (e.code === 'KeyE') viewState.rotateRequest += 1;
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
}

function Timer() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const { remaining, total } = usePhaseRemaining();
  const secs = Math.ceil(remaining / 1000);
  const planning = room.phase === 'PLANNING';
  const last = useRef(secs);
  useEffect(() => {
    if (planning && secs !== last.current && secs <= 3 && secs > 0) audio.play('tick');
    last.current = secs;
  }, [secs, planning]);
  return (
    <div className="hud-top">
      <div className="round-pill panel">
        <span className="r">
          {t.round} {Math.max(1, room.round)}
        </span>
        <span className={`timer${planning && secs <= 3 ? ' urgent' : ''}`} data-testid="timer">
          {planning || room.phase === 'COUNTDOWN' ? secs : '—'}
        </span>
        <span className="ph" data-testid="phase">
          {t.phase[room.phase]}
          {planning && ` · ${room.readyCount}/${room.aliveCount} ${t.readyCount}`}
        </span>
        {planning && total > 0 && (
          <div className="timebar">
            <i style={{ width: `${(remaining / total) * 100}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}

function PlanControls() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const priv = useGame((s) => s.priv);
  const draftPath = useGame((s) => s.draftPath);
  const draftTargets = useGame((s) => s.draftTargets);
  const targetMode = useGame((s) => s.targetMode);
  const g = useGame.getState();
  const locked = !!priv?.locked;
  const canEdit = room.phase === 'PLANNING' && !locked;
  const path = locked ? priv!.path : draftPath;
  const max = room.settings.maxMoves;
  const isDestroyer = priv?.role === 'destroyer';
  return (
    <>
      {isDestroyer && room.phase !== 'ROLE_ASSIGNMENT' && (
        <div className="destroyer-strip" data-testid="destroyer-strip">
          💀 {t.youAreDestroyer} · {(locked ? priv!.targets : draftTargets).length}/{priv!.maxTargets} {t.targetsChosen}
          {targetMode && canEdit ? ` · ${t.pickTarget}` : ''}
        </div>
      )}
      {!isDestroyer && locked && <div className="status-strip">✓ {t.waitingOthers}</div>}
      <div className="hud-bottom panel" data-testid="plan-controls">
        <div className="moves">
          <span className="lbl">{t.movesLeft}</span>
          <div className="pips" data-testid="pips">
            {Array.from({ length: max }, (_, i) => (
              <i key={i} className={i < path.length ? 'used' : ''} />
            ))}
          </div>
        </div>
        <Btn variant="ghost" size="small" disabled={!canEdit} onClick={() => g.undo()} data-testid="btn-undo">
          ↶ {t.undo}
        </Btn>
        <Btn variant="ghost" size="small" disabled={!canEdit} onClick={() => g.clearPlan()} data-testid="btn-clear">
          ✕ {t.clear}
        </Btn>
        {isDestroyer && (
          <Btn
            variant={targetMode ? 'target-on' : 'ghost'}
            size="small"
            disabled={!canEdit}
            onClick={() => g.setTargetMode(!targetMode)}
            data-testid="btn-target"
            title="T"
          >
            🎯 {targetMode ? t.moveMode : t.targetMode}
          </Btn>
        )}
        <Btn
          variant="green"
          className={`ready-btn${locked ? ' locked' : ''}`}
          disabled={!canEdit}
          onClick={() => g.lockPlan()}
          data-testid="btn-ready"
        >
          {locked ? `✓ ${t.locked}` : t.ready}
        </Btn>
      </div>
    </>
  );
}

function DPad() {
  const t = useT();
  const press = (k: Key) => (e: React.PointerEvent) => {
    e.preventDefault();
    move(k);
  };
  return (
    <div className="dpad auto" aria-label="d-pad" data-testid="dpad">
      <button className="u" onPointerDown={press('up')} aria-label="up">▲</button>
      <button className="l" onPointerDown={press('left')} aria-label="left">◀</button>
      <button className="r" onPointerDown={press('right')} aria-label="right">▶</button>
      <button className="d" onPointerDown={press('down')} aria-label="down">▼</button>
      <span style={{ display: 'none' }}>{t.movesLeft}</span>
    </div>
  );
}

export function GameHUD() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const status = useGame((s) => s.status);
  const mode = useGame((s) => s.mode);
  const priv = useGame((s) => s.priv);
  const draftPath = useGame((s) => s.draftPath);
  const [settings, setSettings] = useState(false);
  useKeyboard();
  const me = room.players.find((p) => p.id === playerId);
  const participating = !!me && me.inMatch && me.alive;
  const planPhase = ['ROLE_ASSIGNMENT', 'PLANNING', 'LOCKED'].includes(room.phase);
  const total = room.players.filter((p) => p.inMatch).length;
  const connClass = mode === 'practice' ? '' : status === 'connected' ? '' : status === 'reconnecting' || status === 'connecting' ? 'warn' : 'bad';
  const start = me?.position;
  const canMove = participating && room.phase === 'PLANNING' && !priv?.locked && !!start;

  return (
    <div className="ui" data-testid="game-hud">
      <Timer />
      <div className="hud-tl">
        <div className="alive-pill panel" data-testid="alive-count">
          👤 <b>{room.aliveCount}</b>/{total} {t.alive}
        </div>
      </div>
      <div className="hud-tr">
        <div className={`conn panel ${connClass}`} title={t.connected}>
          <i />
          <span>{mode === 'practice' ? t.offline : status === 'connected' ? t.connected : t.reconnecting}</span>
        </div>
        <Btn variant="ghost" size="small" className="icon" onClick={() => setSettings(true)} aria-label={t.settings}>
          ⚙️
        </Btn>
        <Btn variant="ghost" size="small" className="icon" onClick={() => useGame.getState().leave()} aria-label={t.leave} data-testid="game-leave">
          🚪
        </Btn>
      </div>
      <div className="hud-left panel">
        <h3>
          {t.players} <span style={{ color: 'var(--green)' }}>{room.aliveCount}</span>
        </h3>
        <div className="plist">
          {room.players.map((p) => (
            <PlayerRow key={p.id} p={p} me={p.id === playerId}>
              {!p.inMatch && <span className="badge spec">👁</span>}
              {p.inMatch && !p.alive && <span className="badge dc">💀</span>}
            </PlayerRow>
          ))}
        </div>
      </div>
      <div className="cam-btns">
        <Btn variant="ghost" size="small" className="icon" onClick={() => (viewState.rotateRequest -= 1)} aria-label={t.rotateCam}>
          ⟲
        </Btn>
        <Btn variant="ghost" size="small" className="icon" onClick={() => (viewState.rotateRequest += 1)} aria-label={t.rotateCam}>
          ⟳
        </Btn>
      </div>
      {participating && planPhase && <PlanControls />}
      {canMove && <DPad />}
      {canMove && start && <span data-testid="route-end" style={{ display: 'none' }}>{finalCell(start, draftPath).join(',')}</span>}
      <Overlays />
      {room.phase === 'GAME_OVER' && <GameOver />}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
    </div>
  );
}
