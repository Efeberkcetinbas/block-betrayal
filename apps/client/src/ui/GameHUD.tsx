import { PowerSlot } from './modes/PowerSlot';
import { ModeStrip } from './modes/ModeHUD';
import { useEffect, useRef, useState } from 'react';
import { MOVE_CONFIG, attackSize, pickPlacement } from '@bb/shared';
import { useT } from '../i18n';
import { serverNow, useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { movement } from '../game/movement';
import { viewState } from '../three/coords';
import { audio } from '../audio/AudioManager';
import { Btn, usePhaseRemaining, useTick } from './common';
import { PlayerRow } from './Lobby';
import { SettingsModal } from './Modals';
import { Overlays } from './Overlays';
import { GameOver } from './GameOver';
import { VictoryCeremony, useCeremonyActive } from './VictoryCeremony';
import { Announcer } from './Announcer';
import { TouchControls } from './TouchControls';
import { ShowdownHUD } from './ShowdownHUD';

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

/** Held keys drive continuous movement; releasing stops it. R rotates the destroyer's attack. */
function useKeyboard() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const dir = KEYMAP[e.code];
      if (dir) {
        e.preventDefault();
        movement.keys.add(dir);
      } else if (e.key === 'Shift') movement.sprintHeld = true;
      else if (!e.repeat && e.code === 'KeyR') useGame.getState().rotateAim();
      // Attack capacity: Q/E already rotate the camera, so Z/X (and −/+) choose fewer/more blocks.
      else if (!e.repeat && (e.code === 'KeyZ' || e.code === 'Minus' || e.code === 'NumpadSubtract')) useGame.getState().changeAimCount(-1);
      else if (!e.repeat && (e.code === 'KeyX' || e.code === 'Equal' || e.code === 'NumpadAdd')) useGame.getState().changeAimCount(1);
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

/** Top-center: big countdown + phase name; last-3-seconds warning. */
function Timer() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const { remaining, total } = usePhaseRemaining();
  const secs = Math.ceil(remaining / 1000);
  const moving = room.phase === 'MOVEMENT';
  const last = useRef(secs);
  useEffect(() => {
    if (moving && secs !== last.current && secs <= 3 && secs > 0) {
      audio.play('final3');
      if (secs === 3) {
        if (!room.suddenDeath && room.aliveCount > 2) audio.setMusicState('finalCountdown');
        audio.heartbeat(true, true);
      }
    }
    last.current = secs;
  }, [secs, moving, room.suddenDeath]);
  const urgent = moving && secs <= 3;
  return (
    <div className="hud-top">
      <div className={`round-pill panel ph-${room.phase.toLowerCase()}${urgent ? ' urgent' : ''}${room.suddenDeath ? ' sd' : ''}`}>
        <span key={urgent ? secs : 'n'} className={`timer${urgent ? ' urgent' : ''}`} data-testid="timer">
          {moving || room.phase === 'COUNTDOWN' || room.phase === 'ROLE_ASSIGNMENT' ? Math.max(secs, 0) : '—'}
        </span>
        <span className="ph" data-testid="phase">
          {t.phase[room.phase]}
        </span>
        {moving && total > 0 && (
          <div className="timebar">
            <i style={{ width: `${Math.max(0, Math.min(1, remaining / total)) * 100}%` }} />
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
  const denied = performance.now() - movement.sprintDeniedAt < 900;
  return (
    <div className={`stamina${denied ? ' denied' : ''}`} data-testid="stamina" data-value={movement.state.stamina.toFixed(2)} title={t.stamina}>
      <span className="lbl">⚡ {denied ? t.noStamina : t.stamina}</span>
      <div className={`bar${movement.state.sprinting ? ' on' : ''}${pct < 25 ? ' low' : ''}${pct < 8 ? ' critical' : ''}`}>
        <i style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Bottom-left: stamina + the basic controls. */
function MoveDock() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  return (
    <div className="hud-bl panel" data-testid="move-controls">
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
  );
}

/** Bottom-center: role info that only THIS player sees (from their private state). */
function RolePanel() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const priv = useGame((s) => s.priv);
  const draftTarget = useGame((s) => s.draftTarget);
  const aimCycle = useGame((s) => s.aimCycle);
  const hover = useGame((s) => s.hoverCell);
  const hoverPoint = useGame((s) => s.hoverPoint);
  const targetSync = useGame((s) => s.targetSync);
  useGame((s) => s.aimCount);
  useTick(200);
  const { remaining } = usePhaseRemaining();
  if (movement.active && movement.state.fallen) return <div className="role-panel panel danger">💀 {t.youFellOff}</div>;
  if (priv?.role === 'destroyer' && priv.round === room.round && priv.attackType) {
    const locked = room.targetLockAt != null && serverNow() >= room.targetLockAt;
    const board = { size: room.gridSize, holes: new Set(room.holes) };
    // How many valid placements cover the pointed (or placed) block — R steps through them.
    const ref = hover ?? draftTarget?.cell ?? null;
    const cap = attackSize(priv.attackType);
    const n = useGame.getState().aimN();
    const pick = ref ? pickPlacement(priv.attackType, ref, hover ? hoverPoint : (draftTarget?.point ?? null), board, aimCycle, n) : null;
    // Selected = what a click would destroy now (hover), else the placed target.
    const selected = pick?.cells.length ?? draftTarget?.cells.length ?? 0;
    const set = !!draftTarget && targetSync !== 'error';
    return (
      <div className="role-panel panel destroyer" data-testid="destroyer-strip">
        <b>💀 {t.youAreDestroyer}</b>
        <span className="attack-chip">
          {t.attacks[priv.attackType]}
          {pick && pick.options > 1 && (
            <em>
              {' '}
              · ↻ {pick.index + 1}/{pick.options}
            </em>
          )}
        </span>
        <span className="capacity" data-testid="attack-capacity" data-cap={cap} data-count={n} data-selected={selected}>
          {t.attackCapacity}: <b>{cap}</b> · {t.selectedBlocks}: <b>{selected}/{cap}</b>
          {cap > 1 && !locked && (
            <span className="cap-btns">
              <button type="button" onClick={() => useGame.getState().changeAimCount(-1)} disabled={n <= 1} title={t.fewerBlocks} data-testid="cap-minus">
                −
              </button>
              <button type="button" onClick={() => useGame.getState().changeAimCount(1)} disabled={n >= cap} title={t.moreBlocks} data-testid="cap-plus">
                +
              </button>
            </span>
          )}
        </span>
        <span className={set ? 'ok' : 'warn'} data-testid="target-status" data-set={String(set)} data-sync={targetSync}>
          {locked ? `🔒 ${t.targetLockedLabel}` : set ? (targetSync === 'pending' ? `… ${t.targetPending}` : `✓ ${t.targetSet}`) : t.targetNotSet}
        </span>
        <span className="hint">{t.targetHelp}</span>
        {attackSize(priv.attackType) > 1 && !locked && (
          <Btn variant="ghost" size="small" onClick={() => useGame.getState().rotateAim()} data-testid="btn-rotate">
            ↻ R
          </Btn>
        )}
      </div>
    );
  }
  return (
    <div className="role-panel panel runner" data-testid="runner-panel">
      <b>🧭 {t.survive}</b>
      <span className="hint">
        {Math.ceil(remaining / 1000)}
        {t.seconds} · {t.surviveSub}
      </span>
    </div>
  );
}

function FpsMeter() {
  useTick(500);
  return (
    <div className="fps panel" data-testid="fps" data-fps={viewState.fps}>
      {viewState.fps} FPS
    </div>
  );
}

/** Spectators & eliminated players: what happened so far (all public, revealed data only). */
function SpectatorPanel() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const name = (id: string) => room.players.find((p) => p.id === id)?.name.replace(/^BOT /, '') ?? '—';
  return (
    <div className="spectator-panel panel" data-testid="spectator-panel">
      <h3>👁 {t.roundHistory}</h3>
      <div className="hist-list">
        {[...room.history]
          .reverse()
          .slice(0, 6)
          .map((h) => (
            <div key={h.round} className="hist-row">
              <span className="r">
                {t.round} {h.round}
              </span>
              <span className="a">
                {t.attacks[h.attackType]}
                {h.effect ? ` · ${t.effects[h.effect]}` : ''}
              </span>
              <span className="e">{[...h.eliminated, ...h.fellDuringMove].map(name).join(', ') || '—'}</span>
              {h.moments?.length > 0 && <span className="m">✨ {h.moments.map((m) => t.moments[m.kind]).join(' · ')}</span>}
            </div>
          ))}
        {!room.history.length && <div className="hint">—</div>}
      </div>
    </div>
  );
}

export function GameHUD() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const status = useGame((s) => s.status);
  const mode = useGame((s) => s.mode);
  const showFps = useSettings((s) => s.showFps);
  const [settings, setSettings] = useState(false);
  useKeyboard();
  const me = room.players.find((p) => p.id === playerId);
  const participating = !!me && me.inMatch && me.alive;
  const spectator = !participating && room.phase !== 'GAME_OVER';
  const total = room.players.filter((p) => p.inMatch).length;
  const connClass = mode === 'practice' ? '' : status === 'connected' ? '' : status === 'reconnecting' || status === 'connecting' ? 'warn' : 'bad';
  const moving = participating && room.phase === 'MOVEMENT';
  const finalPhase = room.phase === 'FINAL_COUNTDOWN' || room.phase === 'FINAL_DUEL' || room.phase === 'FINAL_RESULT';
  // Victory Ceremony: the winner gets the screen (no side panels) until the results open.
  const ceremony = useCeremonyActive();

  return (
    <div className={`ui${ceremony ? ' in-ceremony' : ''}`} data-testid="game-hud">
      {finalPhase ? <ShowdownHUD /> : <Timer />}
      <div className="hud-tl">
        <div className="info-pill panel" data-testid="alive-count">
          <span className="round">
            {t.round} <b>{Math.max(1, room.round)}</b>
          </span>
          <span>
            👤 <b className="alive">{room.aliveCount}</b>/{total}
          </span>
          {room.round > 0 && (
            <span className="attack" data-testid="attack-type" data-type={room.attackType}>
              💥 {t.attacks[room.attackType]}
            </span>
          )}
          {room.suddenDeath && <span className="sd-chip">⚠ {t.suddenDeathTitle}</span>}
        </div>
        <ModeStrip />
      </div>
      <div className="hud-tr">
        {showFps && <FpsMeter />}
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
      <div className={`hud-right panel${room.aliveCount === 2 && room.phase !== 'GAME_OVER' ? ' final-two' : ''}`}>
        <h3>
          {spectator ? t.remaining : t.players} <span style={{ color: 'var(--green)' }}>{room.aliveCount}</span>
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
      {spectator && room.round > 0 && <SpectatorPanel />}
      <div className="cam-btns">
        <Btn variant="ghost" size="small" className="icon" onClick={() => (viewState.rotateRequest -= 1)} aria-label={t.rotateCam}>
          ⟲
        </Btn>
        <Btn variant="ghost" size="small" className="icon" onClick={() => (viewState.rotateRequest += 1)} aria-label={t.rotateCam}>
          ⟳
        </Btn>
        <Btn variant="ghost" size="small" className="icon" onClick={() => (viewState.zoomRequest = 1)} aria-label={t.zoom} data-testid="zoom-in">
          ＋
        </Btn>
        <Btn variant="ghost" size="small" className="icon" onClick={() => (viewState.zoomRequest = -1)} aria-label={t.zoom} data-testid="zoom-out">
          －
        </Btn>
      </div>
      {participating && (room.phase === 'MOVEMENT' || room.phase === 'ROLE_ASSIGNMENT') && <PowerSlot touch={typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches} />}
      {moving && (
        <>
          <MoveDock />
          <RolePanel />
          <TouchControls sprint={room.settings.sprint} />
          <MyPos size={room.gridSize} />
        </>
      )}
      <Overlays />
      <Announcer />
      {moving && <HintBar destroyer={useGame.getState().priv?.role === 'destroyer'} />}
      {room.aliveCount === 2 && room.round > 0 && room.phase !== 'GAME_OVER' && <div className="final-vignette" />}
      {room.phase === 'GAME_OVER' && (ceremony ? <VictoryCeremony /> : <GameOver />)}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
    </div>
  );
}

/** Own predicted position (exposed for automated tests; never anyone else's). */
function MyPos({ size }: { size: number }) {
  useTick(100);
  if (!movement.active) return null;
  const p = movement.state;
  return <span data-testid="my-pos" data-x={p.x.toFixed(3)} data-y={p.y.toFixed(3)} data-size={size} data-fallen={String(p.fallen)} style={{ display: 'none' }} />;
}

let hintRounds = 0;
let hintRoundSeen = '';
/** Contextual control hints for new players (first rounds of a session). Can be turned off. */
function HintBar({ destroyer }: { destroyer: boolean }) {
  const t = useT();
  const hints = useSettings((s) => s.hints);
  const room = useGame((s) => s.room)!;
  const key = `${room.matchId}:${room.round}`;
  if (hintRoundSeen !== key) {
    hintRoundSeen = key;
    hintRounds++;
  }
  if (!hints || hintRounds > 3) return null;
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return (
    <div className="hint-bar" data-testid="hint-bar">
      <span>💡 {destroyer ? (touch ? t.hintDestroyerTouch : t.hintDestroyer) : t.hintRunner}</span>
      <span className="sub">{touch ? t.hintMoveTouch : t.hintMove}</span>
      <button onClick={() => useSettings.getState().set({ hints: false })} data-testid="hint-dismiss">
        {t.hintDismiss}
      </button>
    </div>
  );
}
