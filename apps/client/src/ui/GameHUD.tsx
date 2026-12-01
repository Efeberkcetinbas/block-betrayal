import { useEffect, useRef, useState } from 'react';
import { MOVE_CONFIG } from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { movement } from '../game/movement';
import { viewState } from '../three/coords';
import { audio } from '../audio/AudioManager';
import { Btn, usePhaseRemaining, useTick } from './common';
import { PlayerRow } from './Lobby';
import { SettingsModal } from './Modals';
import { Overlays } from './Overlays';
import { GameOver } from './GameOver';

type Dir = 'up' | 'down' | 'left' | 'right';
const KEYMAP: Record<string, Dir> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
};

/** Held keys drive continuous movement; releasing stops it. */
function useKeyboard() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const dir = KEYMAP[e.code];
      if (dir) {
        e.preventDefault();
        movement.keys.add(dir);
      } else if (e.key === 'Shift') movement.sprintHeld = true;
      else if (!e.repeat && e.code === 'KeyQ') viewState.rotateRequest -= 1;
      else if (!e.repeat && e.code === 'KeyE') viewState.rotateRequest += 1;
    };
    const up = (e: KeyboardEvent) => {
      const dir = KEYMAP[e.code];
      if (dir) movement.keys.delete(dir);
      else if (e.key === 'Shift') movement.sprintHeld = false;
    };
    const blur = () => movement.releaseAll();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      movement.releaseAll();
    };
  }, []);
}

function Timer() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const { remaining, total } = usePhaseRemaining();
  const secs = Math.ceil(remaining / 1000);
  const moving = room.phase === 'MOVEMENT';
  const last = useRef(secs);
  useEffect(() => {
    if (moving && secs !== last.current && secs <= 3 && secs > 0) audio.play('tick');
    last.current = secs;
  }, [secs, moving]);
  return (
    <div className="hud-top">
      <div className="round-pill panel">
        <span className="r">
          {t.round} {Math.max(1, room.round)}
        </span>
        <span className={`timer${moving && secs <= 3 ? ' urgent' : ''}`} data-testid="timer">
          {moving || room.phase === 'COUNTDOWN' ? secs : '—'}
        </span>
        <span className="ph" data-testid="phase">
          {t.phase[room.phase]}
        </span>
        {moving && total > 0 && (
          <div className="timebar">
            <i style={{ width: `${(remaining / total) * 100}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}

function StaminaBar() {
  const t = useT();
  useTick(80);
  const pct = (movement.state.stamina / MOVE_CONFIG.staminaMax) * 100;
  return (
    <div className="stamina" data-testid="stamina" data-value={movement.state.stamina.toFixed(2)} title={t.stamina}>
      <span className="lbl">⚡ {t.stamina}</span>
      <div className={`bar${movement.state.sprinting ? ' on' : ''}${pct < 25 ? ' low' : ''}`}>
        <i style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Virtual joystick for touch screens (also works with a mouse). */
function Joystick() {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const pointer = useRef<number | null>(null);
  const update = (e: React.PointerEvent) => {
    const el = base.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const radius = r.width / 2;
    let dx = (e.clientX - (r.left + radius)) / radius;
    let dy = (e.clientY - (r.top + radius)) / radius;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    // Small dead zone so a resting thumb does not drift.
    const k = len < 0.15 ? 0 : 1;
    movement.joystick = { x: dx * k, y: dy * k };
    setKnob({ x: dx, y: dy });
  };
  const end = () => {
    pointer.current = null;
    movement.joystick = { x: 0, y: 0 };
    setKnob({ x: 0, y: 0 });
  };
  return (
    <div
      ref={base}
      className="joystick"
      data-testid="joystick"
      onPointerDown={(e) => {
        e.preventDefault();
        pointer.current = e.pointerId;
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          /* synthetic / already released pointer */
        }
        update(e);
      }}
      onPointerMove={(e) => pointer.current === e.pointerId && update(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div className="knob" style={{ transform: `translate(${knob.x * 34}px, ${knob.y * 34}px)` }} />
    </div>
  );
}

function SprintButton() {
  const t = useT();
  return (
    <button
      className="sprint-btn"
      data-testid="sprint-btn"
      onPointerDown={(e) => {
        e.preventDefault();
        movement.sprintHeld = true;
      }}
      onPointerUp={() => (movement.sprintHeld = false)}
      onPointerCancel={() => (movement.sprintHeld = false)}
      onPointerLeave={() => (movement.sprintHeld = false)}
    >
      ⚡<span>{t.sprint}</span>
    </button>
  );
}

function MoveControls() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const priv = useGame((s) => s.priv);
  const draftTargets = useGame((s) => s.draftTargets);
  useTick(150);
  const isDestroyer = priv?.role === 'destroyer';
  const fallen = movement.active && movement.state.fallen;
  const pos = movement.active ? movement.state : null;
  return (
    <>
      {isDestroyer && (
        <div className="destroyer-strip" data-testid="destroyer-strip">
          💀 {t.youAreDestroyer} · {draftTargets.length}/{priv!.maxTargets} {t.targetsChosen} · {t.clickToTarget}
        </div>
      )}
      {fallen && <div className="status-strip danger">💀 {t.youFellOff}</div>}
      <div className="hud-bottom panel" data-testid="move-controls">
        {room.settings.sprint && <StaminaBar />}
        <div className="hint-keys">
          <span className="desk">
            <kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd> {t.move}
            {room.settings.sprint && (
              <>
                {' · '}
                <kbd>Shift</kbd> {t.sprint}
              </>
            )}
          </span>
          <span className="touch">{t.joystickHint}</span>
        </div>
      </div>
      <div className="touch-controls">
        <Joystick />
        {room.settings.sprint && <SprintButton />}
      </div>
      {pos && (
        <span data-testid="my-pos" data-x={pos.x.toFixed(3)} data-y={pos.y.toFixed(3)} data-size={room.gridSize} data-fallen={String(pos.fallen)} style={{ display: 'none' }} />
      )}
    </>
  );
}

export function GameHUD() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const status = useGame((s) => s.status);
  const mode = useGame((s) => s.mode);
  const [settings, setSettings] = useState(false);
  useKeyboard();
  const me = room.players.find((p) => p.id === playerId);
  const participating = !!me && me.inMatch && me.alive;
  const total = room.players.filter((p) => p.inMatch).length;
  const connClass = mode === 'practice' ? '' : status === 'connected' ? '' : status === 'reconnecting' || status === 'connecting' ? 'warn' : 'bad';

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
      {participating && room.phase === 'MOVEMENT' && <MoveControls />}
      <Overlays />
      {room.phase === 'GAME_OVER' && <GameOver />}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
    </div>
  );
}
