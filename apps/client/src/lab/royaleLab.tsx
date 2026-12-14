import { useEffect, useRef, useState } from 'react';
import { CATALOG, DEFAULT_LOADOUT, DEFAULT_TIMINGS, equip, loadoutIds, randomLoadout, xpToNext, type Loadout, type PublicRoomState } from '@bb/shared';
import { data } from '../data';
import { useGame } from '../store/game';
import { useProfile } from '../store/profile';
import { perfCounters } from '../three/perf';
import { personalFx } from '../three/effects/personal/runtime';
import { PERSONAL_FX_IDS } from '../three/effects/personal/registry';

/**
 * Party Royale tools of the dev-only Polish Lab (never in production builds): demo economy cheats,
 * cosmetics on the dummies, all 80 personal elimination effects one by one, multi-player eliminations,
 * Block Brawl with cosmetics, emotes. Everything is local; nothing talks to the server.
 */
export type LookMode = 'default' | 'random' | 'effect' | 'mixed';
export const labLook = { mode: 'random' as LookMode, fx: PERSONAL_FX_IDS[0], seed: 1, run: 1, lastVictims: 0 };

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 4294967296) * n);
  };
}
/** The look of lab player `i` ('me' = index 0 wears my saved loadout). */
export function lookForLab(i: number): string[] {
  if (i === 0) return loadoutIds(useProfile.getState().loadout);
  const base: Loadout = labLook.mode === 'default' ? { ...DEFAULT_LOADOUT } : randomLoadout(rng(labLook.seed * 31 + i));
  if (labLook.mode === 'effect') return loadoutIds(equip(base, 'elimFx', labLook.fx));
  if (labLook.mode === 'mixed') {
    const k = (PERSONAL_FX_IDS.indexOf(labLook.fx) + i - 1 + PERSONAL_FX_IDS.length) % PERSONAL_FX_IDS.length;
    return loadoutIds(equip(base, 'elimFx', PERSONAL_FX_IDS[k]));
  }
  return loadoutIds(base);
}

const timers: ReturnType<typeof setTimeout>[] = [];
let cycleStop = false;
export function stopRoyaleLab() {
  timers.splice(0).forEach(clearTimeout);
  cycleStop = true;
}
function publish(room: PublicRoomState, phase: PublicRoomState['phase'], duration: number, patch: Partial<PublicRoomState> = {}) {
  const now = Date.now();
  const next = { ...room, ...patch, phase, phaseDuration: duration, phaseEndsAt: duration ? now + duration : null, serverNow: now };
  useGame.setState({ room: next, phaseStartLocal: now, clockOffset: 0 });
  return next;
}

/** `victims` dummies stand on a row of blocks that break; each falls with its own personal effect. */
export function runMultiElimination(make: () => PublicRoomState, victims: number, done?: () => void): number {
  stopRoyaleLab();
  cycleStop = false;
  let room = make();
  const n = Math.min(victims, room.players.length - 1);
  const cells: [number, number][] = Array.from({ length: n }, (_, k) => [1 + (k % 6), 3 + Math.floor(k / 6)]);
  const ids = room.players.slice(1, n + 1).map((p) => p.id);
  labLook.lastVictims = n;
  room = {
    ...room,
    matchId: ++labLook.run, // new elimination keys → effects replay every run
    players: room.players.map((p, i) =>
      i === 0 ? { ...p, position: [6.5, 6.5] as [number, number] } : i <= n ? { ...p, position: [cells[i - 1][0] + 0.5, cells[i - 1][1] + 0.5] as [number, number] } : { ...p, position: [6.5, 0.8] as [number, number] },
    ),
  };
  const T = DEFAULT_TIMINGS;
  room = publish(room, 'REVEAL', 400, { reveal: { round: 1, finals: {}, fellDuringMove: [] }, effect: { id: 'classic', seed: 7 } });
  let at = 400;
  const step = (fn: () => void, wait: number) => {
    timers.push(setTimeout(fn, at));
    at += wait;
  };
  step(() => (room = publish(room, 'DANGER', T.danger, { destruction: { round: 1, targets: cells, shrink: [], eliminated: ids } })), T.danger);
  step(() => (room = publish(room, 'COLLAPSE', T.collapse, { holes: cells.map((c) => `${c[0]},${c[1]}`) })), T.collapse);
  step(
    () =>
      (room = publish(room, 'ROUND_RESULT', T.roundResult, {
        players: room.players.map((p) => (ids.includes(p.id) ? { ...p, alive: false, eliminatedRound: 1 } : p)),
        aliveCount: room.aliveCount - ids.length,
      })),
    T.roundResult,
  );
  step(() => {
    publish(make(), 'ROLE_ASSIGNMENT', 0);
    done?.();
  }, 0);
  return at;
}

interface CycleRow {
  id: string;
  victims: number;
  played: number;
  classic: number;
  maxParticles: number;
  errors: number;
}

export function RoyaleLabPanel({ makeRoom, reload, victory, brawl }: { makeRoom: () => PublicRoomState; reload: () => void; victory: () => void; brawl: (n: number, local: boolean) => void }) {
  const [mode, setMode] = useState<LookMode>(labLook.mode);
  const [fx, setFx] = useState(labLook.fx);
  const [victims, setVictims] = useState(3);
  const [level, setLevel] = useState(10);
  const [cycle, setCycle] = useState<{ i: number; rows: CycleRow[] } | null>(null);
  const [msg, setMsg] = useState('');
  const coins = useProfile((s) => s.coins);
  const lvl = useProfile((s) => s.level);
  const errs = useRef(0);
  useEffect(() => {
    const on = () => errs.current++;
    window.addEventListener('error', on);
    return () => window.removeEventListener('error', on);
  }, []);

  const apply = (m: LookMode, f = fx) => {
    labLook.mode = m;
    labLook.fx = f;
    setMode(m);
    setFx(f);
    reload();
  };
  const idx = PERSONAL_FX_IDS.indexOf(fx);
  const shift = (d: number) => apply(mode === 'default' || mode === 'random' ? 'effect' : mode, PERSONAL_FX_IDS[(idx + d + PERSONAL_FX_IDS.length) % PERSONAL_FX_IDS.length]);

  const econ = (label: string, fn: (d: Parameters<Parameters<typeof data.tx.transact>[0]>[0]) => void) => () =>
    void data.tx
      .transact((d) => {
        fn(d);
      })
      .then(() => setMsg(label));

  /** Plays every personal effect on 3 dummies, one after another, and records what happened. */
  const runCycle = async () => {
    const rows: CycleRow[] = [];
    labLook.mode = 'effect';
    setMode('effect');
    await personalFx.ensure(PERSONAL_FX_IDS);
    for (let i = 0; i < PERSONAL_FX_IDS.length; i++) {
      if (cycleStop && i > 0) break;
      const id = PERSONAL_FX_IDS[i];
      labLook.fx = id;
      setFx(id);
      // Start each effect on an idle manager, so the quality budget never turns one into the classic fall.
      for (let w = 0; w < 60 && (personalFx.manager?.stats.active ?? 0) > 0; w++) await new Promise((r) => setTimeout(r, 100));
      const before = { ...personalFx.totals };
      const e0 = errs.current;
      let maxP = 0;
      const sample = setInterval(() => (maxP = Math.max(maxP, perfCounters.personalParticles)), 100);
      await new Promise<void>((res) => runMultiElimination(makeRoom, 3, res));
      clearInterval(sample);
      rows.push({ id, victims: labLook.lastVictims, played: personalFx.totals.played - before.played, classic: personalFx.totals.classic - before.classic, maxParticles: maxP, errors: errs.current - e0 });
      setCycle({ i: i + 1, rows: [...rows] });
    }
    (window as unknown as { __bbLabFxCycle?: CycleRow[] }).__bbLabFxCycle = rows;
  };
  const bad = cycle?.rows.filter((r) => r.played < r.victims || r.victims === 0 || r.errors > 0) ?? [];

  return (
    <div className="lab-royale" data-testid="lab-royale">
      <label>Party Royale · demo economy (local save only)</label>
      <div className="lab-grid">
        <button onClick={econ('+1,000 BC', (d) => void (d.wallet.coins += 1000))} data-testid="lab-coins">
          +1,000 BC
        </button>
        <button onClick={econ('+10,000 BC', (d) => void (d.wallet.coins += 10000))}>+10,000 BC</button>
        <button onClick={econ('+500 XP', (d) => void (d.progression.xp += 500))} data-testid="lab-xp">
          +500 XP
        </button>
        <input type="number" min={1} max={100} value={level} onChange={(e) => setLevel(Number(e.target.value))} style={{ width: 56 }} aria-label="level" />
        <button
          onClick={econ(`level ${level}`, (d) => {
            let xp = 0;
            for (let l = 1; l < Math.max(1, Math.min(100, level)); l++) xp += xpToNext(l);
            d.progression.xp = xp;
          })}
          data-testid="lab-level"
        >
          set level
        </button>
        <button
          onClick={econ('all cosmetics unlocked', (d) => {
            for (const it of CATALOG) if (it.ready && !it.free) d.inventory.owned[it.id] ??= Date.now();
          })}
          data-testid="lab-unlock-all"
        >
          unlock all
        </button>
        <button
          onClick={econ('inventory reset', (d) => {
            d.inventory.owned = {};
            d.cosmetics.loadout = { ...DEFAULT_LOADOUT };
          })}
          data-testid="lab-reset-inv"
        >
          reset inventory
        </button>
        <button onClick={() => void data.tx.reset(true).then(() => setMsg('demo save reset'))} data-testid="lab-reset-all">
          reset shop data
        </button>
      </div>
      <div className="lab-note">
        {coins.toLocaleString()} BC · level {lvl} {msg && `· ✓ ${msg}`}
      </div>

      <label>Dummy cosmetics ('You' wears your saved look)</label>
      <div className="lab-grid">
        {(['default', 'random', 'effect', 'mixed'] as LookMode[]).map((m) => (
          <button key={m} className={mode === m ? 'on' : ''} onClick={() => apply(m)} data-testid={`lab-look-${m}`}>
            {m === 'effect' ? 'same effect' : m === 'mixed' ? 'different effects' : m}
          </button>
        ))}
        <button
          onClick={() => {
            labLook.seed++;
            reload();
          }}
        >
          reroll looks
        </button>
      </div>

      <label>
        Personal elimination effect {idx + 1}/{PERSONAL_FX_IDS.length}
      </label>
      <div className="lab-grid">
        <button onClick={() => shift(-1)}>◀</button>
        <select value={fx} onChange={(e) => apply(mode === 'default' || mode === 'random' ? 'effect' : mode, e.target.value)} data-testid="lab-pfx">
          {PERSONAL_FX_IDS.map((id) => (
            <option key={id} value={id}>
              {CATALOG.find((x) => x.id === id)?.name ?? id}
            </option>
          ))}
        </select>
        <button onClick={() => shift(1)}>▶</button>
        <select value={victims} onChange={(e) => setVictims(Number(e.target.value))} aria-label="victims">
          {[1, 2, 3, 5, 9].map((n) => (
            <option key={n} value={n}>
              {n} victims
            </option>
          ))}
        </select>
        <button onClick={() => runMultiElimination(makeRoom, victims)} data-testid="lab-multi-elim">
          ▶ eliminate
        </button>
      </div>
      <div className="lab-grid">
        <button onClick={() => void runCycle()} disabled={!!cycle && cycle.i < PERSONAL_FX_IDS.length && !cycleStop} data-testid="lab-fx-cycle">
          test all 80 (3 dummies each)
        </button>
        <button onClick={() => stopRoyaleLab()}>stop</button>
        <button onClick={() => brawl(4, false)} data-testid="lab-brawl-cosmetics">
          Final Showdown ×4
        </button>
        <button onClick={() => brawl(3, true)}>local brawl ×3</button>
        <button
          onClick={() => {
            victory();
            timers.push(
              setTimeout(() => {
                const room = useGame.getState().room;
                if (room) useGame.setState({ emotes: Object.fromEntries(room.players.map((p) => [p.id, Date.now()])) });
              }, 900),
            );
          }}
          data-testid="lab-emotes"
        >
          victory + emotes
        </button>
      </div>
      {cycle && (
        <div className="lab-note" data-testid="lab-fx-cycle-result" data-done={cycle.i} data-bad={bad.length}>
          {cycle.i}/{PERSONAL_FX_IDS.length} effects · played {cycle.rows.reduce((a, r) => a + r.played, 0)} · classic fallback {cycle.rows.reduce((a, r) => a + r.classic, 0)} · max particles {Math.max(0, ...cycle.rows.map((r) => r.maxParticles))} · problems {bad.length}
          {bad.length > 0 && <div>{bad.map((r) => `${r.id} (played ${r.played}, errors ${r.errors})`).join(', ')}</div>}
        </div>
      )}
      <div className="lab-note" data-testid="lab-pfx-stats">
        personal effects: active {personalFx.manager?.stats.active ?? 0} · played {personalFx.totals.played} · budget skips {personalFx.manager?.stats.skippedBudget ?? 0} · particles {perfCounters.personalParticles}
      </div>
    </div>
  );
}
