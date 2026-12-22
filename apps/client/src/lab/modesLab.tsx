/**
 * POLISH LAB — P15.20 game modes (dev / test builds only; never in production: LAB_ENABLED). Runs REAL local matches of
 * every mode on the real engine (like practice), optionally fast-forwarded, and pokes the LOCAL engine for scenarios
 * (give me a power, force the next Madness rule). Nothing here talks to a server.
 */
import { useState } from 'react';
import { GameBalanceConfig, MODES, MODE_IDS, MODIFIER_IDS, POWER_IDS, realScheduler, type ModeId, type ModifierId, type PowerId, type RoomSettings, type Scheduler, type TimerHandle } from '@bb/shared';
import { useGame } from '../store/game';
import { LocalTransport } from '../net/localTransport';

/** A scheduler whose clock runs `k` times faster (timers fire k× sooner). Lab only. */
function scaledScheduler(k: number): Scheduler {
  if (k === 1) return realScheduler;
  const t0 = Date.now();
  return {
    now: () => t0 + (Date.now() - t0) * k,
    setTimeout: (fn, ms) => setTimeout(fn, ms / k) as unknown as TimerHandle,
    clearTimeout: (h) => clearTimeout(h as unknown as ReturnType<typeof setTimeout>),
  };
}

const engineOf = () => {
  const t = useGame.getState().transport;
  return t instanceof LocalTransport ? t.engine : null;
};

/** Ready-made scenarios (all real engine matches with bots). */
const SCENARIOS: { id: string; label: string; mode: ModeId; players: number; scale: number; extra?: Partial<RoomSettings> }[] = [
  { id: 'chaos10', label: 'Chaos 10 · 3 attacks + kill effects', mode: 'chaos', players: 10, scale: 1, extra: { attackMode: 'mixed' } },
  { id: 'team55', label: 'Team 5v5 → team victory', mode: 'team', players: 10, scale: 6, extra: { teamSize: 5 } },
  { id: 'team22', label: 'Team 2v2', mode: 'team', players: 4, scale: 3, extra: { teamSize: 2 } },
  { id: 'brawl10', label: 'Brawl Royale 10', mode: 'brawl_royale', players: 10, scale: 1 },
  { id: 'brawlbo3', label: 'Brawl Royale best of 3 (4)', mode: 'brawl_royale', players: 4, scale: 3, extra: { series: 3 } },
  { id: 'speed10', label: 'Speed 10', mode: 'speed', players: 10, scale: 1 },
  { id: 'power6', label: 'Power-Up 6', mode: 'powerup', players: 6, scale: 1 },
  { id: 'madness6', label: 'Random Madness 6', mode: 'madness', players: 6, scale: 1, extra: { attackMode: 'mixed' } },
  { id: 'tour', label: 'Tournament · 3 × Brawl Royale → podium', mode: 'tournament', players: 4, scale: 6, extra: { tournamentLength: 3, tournamentModes: ['brawl_royale'] } },
  { id: 'tour10', label: 'Tournament · 10 matches (fast)', mode: 'tournament', players: 3, scale: 6, extra: { tournamentLength: 10, tournamentModes: ['brawl_royale', 'speed'] } },
  { id: 'inf8', label: 'Infection 8 · conversions + respawns', mode: 'infection', players: 8, scale: 3 },
];

export function ModesLabPanel() {
  const [mode, setMode] = useState<ModeId>('chaos');
  const [players, setPlayers] = useState(8);
  const [scale, setScale] = useState(1);
  const [teamSize, setTeamSize] = useState(3);
  const [mod, setMod] = useState<ModifierId>('fast_feet');
  const [, force] = useState(0);
  const start = (m: ModeId, n: number, k: number, extra: Partial<RoomSettings> = {}) => {
    const def = MODES[m];
    const bots = def.teams ? 2 * (extra.teamSize ?? teamSize) - 1 : Math.max(def.minPlayers, Math.min(def.maxPlayers, n)) - 1;
    useGame.getState().startPractice(bots, { mode: m, gridSize: 'auto', ...(def.teams ? { teamSize } : {}), ...extra }, scaledScheduler(k));
    setTimeout(() => force((x) => x + 1), 300);
  };
  const e = engineOf();
  const room = useGame((s) => s.room);
  return (
    <>
      <label>Game modes (real local engine)</label>
      <div className="lab-row">
        <select value={mode} onChange={(ev) => setMode(ev.target.value as ModeId)} data-testid="lab-mode">
          {MODE_IDS.map((m) => (
            <option key={m} value={m}>
              {MODES[m].icon} {m}
            </option>
          ))}
        </select>
        <select value={players} onChange={(ev) => setPlayers(Number(ev.target.value))} data-testid="lab-mode-players">
          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <select value={teamSize} onChange={(ev) => setTeamSize(Number(ev.target.value))} title="team size">
          {GameBalanceConfig.modes.team.sizes.map((n) => (
            <option key={n} value={n}>
              {n}v{n}
            </option>
          ))}
        </select>
        <select value={scale} onChange={(ev) => setScale(Number(ev.target.value))} title="fast-forward" data-testid="lab-mode-scale">
          {[1, 3, 6].map((k) => (
            <option key={k} value={k}>
              ×{k}
            </option>
          ))}
        </select>
        <button onClick={() => start(mode, players, scale)} data-testid="lab-mode-start">
          ▶ start
        </button>
      </div>
      <div className="lab-grid small">
        {SCENARIOS.map((s) => (
          <button key={s.id} onClick={() => start(s.mode, s.players, s.scale, s.extra)} data-testid={`lab-scn-${s.id}`}>
            {s.label}
          </button>
        ))}
      </div>
      <label>Scenario tools (local engine)</label>
      <div className="lab-grid small">
        {POWER_IDS.map((p) => (
          <button
            key={p}
            onClick={() => {
              const m = engineOf()?.members.get('local-player');
              if (!m) return;
              m.power = { id: p as PowerId, temporary: false };
              engineOf()!.sendPrivate('local-player');
            }}
            data-testid={`lab-give-${p}`}
          >
            give {p}
          </button>
        ))}
      </div>
      <div className="lab-row">
        <select value={mod} onChange={(ev) => setMod(ev.target.value as ModifierId)} data-testid="lab-modifier">
          {MODIFIER_IDS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <button
          onClick={() => {
            // Replace this round's rule (only while the round shows its rule; the round's movement uses it).
            const eng = engineOf();
            if (!eng?.current || eng.phase !== 'ROLE_ASSIGNMENT') return;
            (eng.current as unknown as { modifier: ModifierId }).modifier = mod;
            eng.broadcast();
          }}
          data-testid="lab-modifier-set"
        >
          set rule (observation)
        </button>
      </div>
      {e && room && (
        <div
          className="hint"
          data-testid="lab-mode-info"
          data-mode={room.matchMode ?? 'classic'}
          data-phase={room.phase}
          data-destroyers={room.roundInfo?.destroyers ?? 0}
          data-tour={room.tournament ? `${room.tournament.index}/${room.tournament.done ? 'done' : 'run'}` : ''}
        >
          {room.matchMode ?? 'classic'} · {room.phase} · round {room.round} · destroyers {room.roundInfo?.destroyers ?? '—'} · rule {room.roundInfo?.modifier ?? '—'} · alive {room.aliveCount}
          {room.tournament ? ` · tournament ${room.tournament.index + 1}/${room.tournament.schedule.length}` : ''}
          {room.series ? ` · bout ${room.series.bout}/${room.series.of}` : ''}
        </div>
      )}
    </>
  );
}
