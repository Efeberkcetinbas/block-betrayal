import { useEffect, useRef } from 'react';
import { MOVE_CONFIG, attackSize } from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { movement } from '../game/movement';
import { useTick } from './common';
import { joystickVector } from '../game/joystick';

/**
 * Mobile Controls 2.0
 *  - Floating joystick in the bottom-RIGHT touch zone: the base appears where the thumb lands, so a
 *    large area is usable while only a small ghost is drawn at rest. Pointer capture keeps control when
 *    the finger leaves the zone; release / cancel / blur / rotation / tab switch stop movement at once.
 *  - Sprint in the bottom-LEFT (other thumb), with a stamina ring and clear active/empty states.
 *  - Destroyer: the rotate button sits on the left too; blocks are tapped directly on the board.
 * The joystick writes straight into the movement controller (no React state on the hot path), so a
 * low frame rate never delays input.
 */

/** Resets every touch-driven input (called on cancel, blur, orientation change, hidden tab). */
export function resetTouchInput() {
  movement.joystick = { x: 0, y: 0 };
  movement.sprintHeld = false;
}

export function useTouchSafety() {
  useEffect(() => {
    const reset = () => resetTouchInput();
    const vis = () => document.visibilityState !== 'visible' && reset();
    window.addEventListener('blur', reset);
    window.addEventListener('orientationchange', reset);
    window.addEventListener('resize', reset);
    document.addEventListener('visibilitychange', vis);
    // No long-press menu / text selection / pinch on the game surface.
    const noMenu = (e: Event) => e.preventDefault();
    document.addEventListener('contextmenu', noMenu);
    return () => {
      window.removeEventListener('blur', reset);
      window.removeEventListener('orientationchange', reset);
      window.removeEventListener('resize', reset);
      document.removeEventListener('visibilitychange', vis);
      document.removeEventListener('contextmenu', noMenu);
      reset();
    };
  }, []);
}

export function Joystick() {
  const zone = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const active = useRef<{ id: number; cx: number; cy: number } | null>(null);
  const sensitivity = useSettings((s) => s.joySensitivity);

  const place = (x: number, y: number, kx = 0, ky = 0, on = false) => {
    const z = zone.current;
    if (!z || !base.current || !knob.current) return;
    const r = z.getBoundingClientRect();
    base.current.style.transform = `translate(${x - r.left}px, ${y - r.top}px)`;
    knob.current.style.transform = `translate(${kx}px, ${ky}px)`;
    base.current.classList.toggle('on', on);
  };
  const rest = () => {
    const z = zone.current;
    if (!z) return;
    const r = z.getBoundingClientRect();
    place(r.right - 84, r.bottom - 84);
  };
  useEffect(() => {
    rest();
    window.addEventListener('resize', rest);
    return () => window.removeEventListener('resize', rest);
  }, []);

  const update = (e: React.PointerEvent) => {
    const a = active.current;
    if (!a || a.id !== e.pointerId) return;
    const v = joystickVector(e.clientX - a.cx, e.clientY - a.cy, sensitivity);
    movement.joystick = { x: v.x, y: v.y };
    place(a.cx, a.cy, v.knobX * 40, v.knobY * 40, true);
  };
  const end = (e?: React.PointerEvent) => {
    if (e && active.current && active.current.id !== e.pointerId) return;
    active.current = null;
    movement.joystick = { x: 0, y: 0 };
    rest();
  };

  return (
    <div
      ref={zone}
      className="joy-zone"
      data-testid="joystick"
      onPointerDown={(e) => {
        if (active.current) return; // a second finger in the zone is ignored
        e.preventDefault();
        active.current = { id: e.pointerId, cx: e.clientX, cy: e.clientY };
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          /* synthetic / already released pointer */
        }
        place(e.clientX, e.clientY, 0, 0, true);
        update(e);
      }}
      onPointerMove={update}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <div ref={base} className="joy-base">
        <div ref={knob} className="knob" />
      </div>
    </div>
  );
}

export function SprintButton() {
  const t = useT();
  useTick(100);
  const st = movement.state;
  const empty = st.stamina < 0.05 || performance.now() - movement.sprintDeniedAt < 700;
  const pct = Math.round((st.stamina / MOVE_CONFIG.staminaMax) * 100);
  const off = () => (movement.sprintHeld = false);
  return (
    <button
      className={`sprint-btn${st.sprinting ? ' on' : ''}${empty ? ' empty' : ''}`}
      data-testid="sprint-btn"
      data-sprinting={String(st.sprinting)}
      style={{ ['--stamina' as string]: `${pct}%` }}
      onPointerDown={(e) => {
        e.preventDefault();
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        movement.sprintHeld = true;
      }}
      onPointerUp={off}
      onPointerCancel={off}
      onLostPointerCapture={off}
    >
      ⚡<span>{empty ? t.noStamina : t.sprint}</span>
    </button>
  );
}

/** Left-hand destroyer buttons (multi-block attacks only): rotate ↻ and fewer / more blocks (− / +). */
export function TouchRotate() {
  const priv = useGame((s) => s.priv);
  const room = useGame((s) => s.room);
  useGame((s) => s.aimCount);
  if (!room || priv?.role !== 'destroyer' || priv.round !== room.round || !priv.attackType || attackSize(priv.attackType) < 2) return null;
  const cap = attackSize(priv.attackType);
  const n = useGame.getState().aimN();
  const tap = (fn: () => void) => (e: React.PointerEvent) => {
    e.preventDefault();
    fn();
  };
  return (
    <div className="touch-aim">
      <button className="touch-rotate" data-testid="touch-rotate" onPointerDown={tap(() => useGame.getState().rotateAim())}>
        ↻
      </button>
      <div className="touch-cap">
        <button data-testid="touch-cap-minus" disabled={n <= 1} onPointerDown={tap(() => useGame.getState().changeAimCount(-1))}>
          −
        </button>
        <span data-testid="touch-cap-count">
          {n}/{cap}
        </span>
        <button data-testid="touch-cap-plus" disabled={n >= cap} onPointerDown={tap(() => useGame.getState().changeAimCount(1))}>
          +
        </button>
      </div>
    </div>
  );
}

export function TouchControls({ sprint }: { sprint: boolean }) {
  useTouchSafety();
  return (
    <div className="touch-controls" data-testid="touch-controls">
      <Joystick />
      {sprint && <SprintButton />}
      <TouchRotate />
    </div>
  );
}
