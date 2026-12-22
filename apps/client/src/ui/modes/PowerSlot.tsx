/**
 * P15.8 Power-Up HUD: my power (icon, name, uses, running time), key F on PC and a POWER button on phones (left
 * side, above SPRINT — the joystick stays on the right). Every use is checked by the server; nobody else is told
 * during the secret movement (no sound for others, no particles on other screens).
 */
import { useEffect, useState } from 'react';
import { C2S, POWERS, TICK_MS, layoutHoles, supportingCell, WORLDS, type Cell } from '@bb/shared';
import { movement } from '../../game/movement';
import { useGame } from '../../store/game';
import { useSettings } from '../../store/settings';
import { audio } from '../../audio/AudioManager';
import { getT } from '../../i18n';
import { getMT, powerText, useMT } from './modeText';

/** Repair Token: aiming at a destroyed block (ROLE_ASSIGNMENT). Read by the board's click handler. */
export const repairAim = { on: false, cells: [] as Cell[] };

/** Destroyed blocks next to me that a Repair Token may rebuild (the server decides; shrink is never offered). */
export function repairCandidates(): Cell[] {
  const { room, playerId } = useGame.getState();
  const me = room?.players.find((p) => p.id === playerId);
  if (!room || !me?.position) return [];
  const board = { size: room.gridSize, holes: new Set(room.holes) };
  const own = supportingCell(me.position[0], me.position[1], board);
  if (!own) return [];
  const layout = layoutHoles(WORLDS[room.mapId].layout, room.gridSize);
  const out: Cell[] = [];
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) {
      const c: Cell = [own[0] + dx, own[1] + dy];
      const k = `${c[0]},${c[1]}`;
      if ((dx || dy) && board.holes.has(k) && !layout.has(k) && !shrinkSeen.has(`${room.matchId}:${k}`)) out.push(c);
    }
  return out;
}
/** Blocks removed by sudden-death shrink this match (never repairable) — collected from public destruction data. */
const shrinkSeen = new Set<string>();
useGame.subscribe((s) => {
  const r = s.room;
  if (r?.destruction?.shrink?.length) for (const c of r.destruction.shrink) shrinkSeen.add(`${r.matchId}:${c[0]},${c[1]}`);
});

/** Use my power now (server-validated). Movement powers start at an input a few ticks ahead. */
export async function activatePower(cell?: Cell) {
  const g = useGame.getState();
  const room = g.room;
  const p = g.priv?.power;
  if (!room || !p || p.active) return;
  const def = POWERS[p.id];
  if (def.phase === 'ROLE_ASSIGNMENT') {
    if (room.phase !== 'ROLE_ASSIGNMENT') return audio.play('deny');
    if (!cell) {
      repairAim.on = !repairAim.on;
      repairAim.cells = repairAim.on ? repairCandidates() : [];
      if (repairAim.on && !repairAim.cells.length) {
        repairAim.on = false;
        audio.play('deny');
        g.toast(getMT().repairNone, 'info');
      }
      return;
    }
    repairAim.on = false;
    const r = await g.request(C2S.usePower, { round: room.round, cell: [cell[0], cell[1]] });
    if (!r.ok) {
      audio.play('deny');
      g.toast(getT().errors[r.error] ?? getT().errors.INVALID_POWER, 'error');
    } else audio.modeCue('power');
    return;
  }
  if (room.phase !== 'MOVEMENT' || !movement.active) return audio.play('deny');
  // Two inputs ahead: the request always reaches the server before that input does (same socket, in order).
  const fromSeq = movement.nextSeq + 2;
  movement.power = { id: p.id, fromSeq };
  audio.modeCue('power');
  const r = await g.request(C2S.usePower, { round: room.round, seq: fromSeq });
  if (!r.ok) {
    if (movement.power?.fromSeq === fromSeq) movement.power = null;
    audio.play('deny');
    g.toast(getT().errors[r.error] ?? getT().errors.INVALID_POWER, 'error');
  }
}

/** Key F (no clash with WASD, Shift, Space, R, Z/X, Q/E, +/-). */
export function usePowerKey() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'f' || e.key === 'F') && !e.repeat && !(e.target instanceof HTMLInputElement)) void activatePower();
      if (e.key === 'Escape') repairAim.on = false;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function PowerSlot({ touch }: { touch: boolean }) {
  const mt = useMT();
  const lang = useSettings((s) => s.lang);
  const priv = useGame((s) => s.priv);
  const phase = useGame((s) => s.room?.phase);
  const [, force] = useState(0);
  usePowerKey();
  const p = priv?.power;
  useEffect(() => {
    if (!p?.active && !repairAim.on) return;
    const id = setInterval(() => force((x) => x + 1), 100);
    return () => clearInterval(id);
  }, [p?.active, p?.id]);
  if (!p) return null;
  const txt = powerText(p.id, lang);
  const def = POWERS[p.id];
  const local = movement.power && movement.power.id === p.id ? movement.power : null;
  const activeFrom = p.active?.fromSeq ?? local?.fromSeq ?? null;
  const left = activeFrom !== null ? Math.max(0, activeFrom + def.ticks - movement.nextSeq) : 0;
  const running = activeFrom !== null && left > 0;
  const usable = !p.active && !local && (def.phase === 'MOVEMENT' ? phase === 'MOVEMENT' : phase === 'ROLE_ASSIGNMENT');
  return (
    <div className={`power-slot${running ? ' on' : ''}${usable ? ' ready' : ''}${touch ? ' touch' : ''}`} data-testid="power-slot" data-power={p.id}>
      <button
        className="power-btn"
        disabled={!usable && !repairAim.on}
        onPointerDown={(e) => (e.preventDefault(), void activatePower())}
        aria-label={`${mt.power}: ${txt.name}`}
        data-testid="power-btn"
      >
        <span className="pw-icon">{txt.icon}</span>
        <span className="pw-key">{touch ? mt.power : mt.powerKey}</span>
      </button>
      <div className="pw-info">
        <b>{txt.name}</b>
        <small>
          {running ? `${mt.powerActive} · ${((left * TICK_MS) / 1000).toFixed(1)} s` : p.active ? mt.powerActive : usable ? `${mt.powerReady} · 1×` : txt.desc}
          {p.temporary ? ` · ${mt.powerTemp}` : ''}
        </small>
        {repairAim.on && <small className="pw-aim">{mt.repairHint}</small>}
      </div>
    </div>
  );
}
