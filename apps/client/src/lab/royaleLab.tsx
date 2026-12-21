import { useEffect, useRef, useState } from 'react';
import {
  CATALOG,
  DEFAULT_KILL_FX,
  DEFAULT_LOADOUT,
  DEFAULT_TIMINGS,
  equip,
  fxSeed,
  loadoutIds,
  randomLoadout,
  xpToNext,
  type DestructionEffectId,
  type KillEvent,
  type Loadout,
  type PublicRoomState,
} from '@bb/shared';
import { data } from '../data';
import { COSTUMES } from '../cosmetics/costumes';
import { viewState } from '../three/coords';
import { useGame } from '../store/game';
import { useProfile } from '../store/profile';
import { perfCounters } from '../three/perf';
import { personalFx } from '../three/effects/personal/runtime';
import { PERSONAL_FX_IDS } from '../three/effects/personal/registry';
import { currentCeremony, skipCeremony } from '../game/ceremony';

/**
 * Party Royale tools of the dev-only Polish Lab (never in production builds): demo economy cheats, Kill
 * Effects (attacker "You" + target dummies, every scenario of the real attribution rules), all 80 effects
 * one by one, Final Showdown / Block Brawl with kill effects, the 12 victory ceremonies end to end, a phone
 * frame for the victory camera. Everything is local; nothing talks to the server.
 */
export type LookMode = 'default' | 'random' | 'costumes';
/** Kill scenarios (the same rules the server applies). `stress` is NOT a real-game case: different effects at once. */
export type KillScenario = 'attack' | 'self' | 'edge' | 'stress';
export const labLook = { mode: 'random' as LookMode, fx: PERSONAL_FX_IDS[0], seed: 1, run: 1, lastVictims: 0, blockFx: 'classic' as DestructionEffectId, costumeAt: 0 };
/** P14.16 costume gallery: every costume, 10 at a time on the Lab's dummies (and you). */
const COSTUME_IDS = Object.keys(COSTUMES).map((k) => `costume.${k}`);

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 4294967296) * n);
  };
}
/** Lab player looks: "You" (index 0, the attacker) wears your saved look with the selected kill effect. */
export function lookForLab(i: number): string[] {
  if (labLook.mode === 'costumes') return loadoutIds(equip(equip({ ...DEFAULT_LOADOUT }, 'costume', COSTUME_IDS[(labLook.costumeAt + i) % COSTUME_IDS.length]), 'elimFx', labLook.fx));
  if (i === 0) return loadoutIds(equip({ ...useProfile.getState().loadout }, 'elimFx', labLook.fx));
  const base: Loadout = labLook.mode === 'default' ? { ...DEFAULT_LOADOUT } : randomLoadout(rng(labLook.seed * 31 + i));
  return loadoutIds(base);
}
const fxOfLook = (look: readonly string[] | undefined) => look?.find((x) => x.startsWith('elimFx.')) ?? DEFAULT_KILL_FX;

/** Kill events for a lab brawl (same attribution as the server: only a duel winner decides an elimination). */
export function labBrawlKills(eliminations: readonly { id: string; at: number; by?: string }[], players: PublicRoomState['players'], brawlId: string): KillEvent[] {
  return eliminations.map((e) => ({
    victimId: e.id,
    reason: 'brawl',
    fx: e.by ? fxOfLook(players.find((p) => p.id === e.by)?.look) : DEFAULT_KILL_FX,
    seed: fxSeed(`${brawlId}:${e.id}`),
    at: e.at,
    ...(e.by ? { killerId: e.by } : {}),
  }));
}

const timers: ReturnType<typeof setTimeout>[] = [];
let cycleStop = false;
/** Own flag: every ceremony restarts the Lab scene (which calls stopRoyaleLab), so it must not stop the loop. */
let ceremonyRun = 0;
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

/**
 * Attacker "You" next to a row of breaking blocks with `victims` target dummies on it.
 *  attack: every victim gets YOUR kill effect (the dummies wear other effects: theirs are never used)
 *  self:   you stand on your own target with them → everybody falls the standard way (no tell)
 *  edge:   one dummy walked off the edge in the secret phase → standard fall at the reveal, no attack
 *  stress: every victim a different effect at once (not a real-game case; budget / pool test)
 */
export function runMultiElimination(make: () => PublicRoomState, victims: number, scenario: KillScenario = 'attack', done?: () => void): number {
  stopRoyaleLab();
  cycleStop = false;
  let room = make();
  const n = Math.min(victims, room.players.length - 1);
  const cells: [number, number][] = Array.from({ length: Math.max(1, n) }, (_, k) => [1 + (k % 6), 3 + Math.floor(k / 6)]);
  const ids = room.players.slice(1, n + 1).map((p) => p.id);
  labLook.lastVictims = scenario === 'edge' ? 0 : n;
  const mePos: [number, number] = scenario === 'self' ? [cells[0][0] + 0.25, cells[0][1] + 0.3] : [6.5, 6.5];
  room = {
    ...room,
    matchId: ++labLook.run, // new elimination keys → effects replay every run
    players: room.players.map((p, i) =>
      i === 0 ? { ...p, position: mePos } : i <= n ? { ...p, position: [cells[i - 1][0] + 0.5, cells[i - 1][1] + 0.5] as [number, number] } : { ...p, position: [6.5, 0.8] as [number, number] },
    ),
  };
  const T = DEFAULT_TIMINGS;
  if (scenario === 'edge') {
    const id = ids[0];
    room = { ...room, players: room.players.map((p) => (p.id === id ? { ...p, position: [-0.6, 3.5] as [number, number] } : p)) };
    room = publish(room, 'REVEAL', T.reveal, { reveal: { round: 1, finals: {}, fellDuringMove: id ? [id] : [] }, destruction: null });
    timers.push(setTimeout(() => (room = publish(room, 'ROUND_RESULT', T.roundResult, { players: room.players.map((p) => (p.id === id ? { ...p, alive: false, eliminatedRound: 1 } : p)) })), T.reveal));
    timers.push(setTimeout(() => (publish(make(), 'ROLE_ASSIGNMENT', 0), done?.()), T.reveal + T.roundResult));
    return T.reveal + T.roundResult;
  }
  const dead = scenario === 'self' ? ['me', ...ids] : ids;
  // "You" are the attack's destroyer (private state only, like a real round): your own screen flashes your hands.
  const setRole = (role: 'destroyer' | 'runner') => useGame.setState((g) => (g.priv ? { priv: { ...g.priv, role, killFx: role === 'destroyer' ? labLook.fx : null } } : {}));
  setRole('destroyer');
  const idx = PERSONAL_FX_IDS.indexOf(labLook.fx);
  const kills: KillEvent[] = dead.map((id, k) => ({
    victimId: id,
    reason: 'attack',
    fx: scenario === 'self' ? DEFAULT_KILL_FX : scenario === 'stress' ? PERSONAL_FX_IDS[(idx + k) % PERSONAL_FX_IDS.length] : labLook.fx,
    seed: fxSeed(`${room.matchId}:${id}`),
  }));
  room = publish(room, 'REVEAL', 400, { reveal: { round: 1, finals: {}, fellDuringMove: [] }, effect: { id: labLook.blockFx, seed: 7 } });
  let at = 400;
  const step = (fn: () => void, wait: number) => {
    timers.push(setTimeout(fn, at));
    at += wait;
  };
  step(() => (room = publish(room, 'DANGER', T.danger, { destruction: { round: 1, targets: cells, shrink: [], eliminated: dead, kills } })), T.danger);
  step(() => (room = publish(room, 'COLLAPSE', T.collapse, { holes: cells.map((c) => `${c[0]},${c[1]}`) })), T.collapse);
  step(
    () =>
      (room = publish(room, 'ROUND_RESULT', T.roundResult, {
        players: room.players.map((p) => (dead.includes(p.id) ? { ...p, alive: false, eliminatedRound: 1 } : p)),
        aliveCount: room.aliveCount - dead.length,
      })),
    T.roundResult,
  );
  step(() => {
    setRole('runner');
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
interface CeremonyRow {
  victory: string;
  ms: number;
  resultsAt: number;
  earlyResults: boolean;
  bannerSeen: boolean;
  particlesAfter: number;
  errors: number;
}
const VICTORIES = CATALOG.filter((x) => x.slot === 'victory').map((x) => x.id);

export function RoyaleLabPanel({ makeRoom, reload, victory, brawl }: { makeRoom: () => PublicRoomState; reload: () => void; victory: (v?: string, draw?: boolean) => void; brawl: (n: number, local: boolean) => void }) {
  const [mode, setMode] = useState<LookMode>(labLook.mode);
  const [fx, setFx] = useState(labLook.fx);
  const [victims, setVictims] = useState(3);
  const [scenario, setScenario] = useState<KillScenario>('attack');
  const [level, setLevel] = useState(10);
  const [vic, setVic] = useState(VICTORIES[0]);
  const [phone, setPhone] = useState(false);
  const [cycle, setCycle] = useState<{ i: number; rows: CycleRow[] } | null>(null);
  const [cer, setCer] = useState<{ i: number; rows: CeremonyRow[] } | null>(null);
  const [msg, setMsg] = useState('');
  const coins = useProfile((s) => s.coins);
  const lvl = useProfile((s) => s.level);
  const errs = useRef(0);
  useEffect(() => {
    const on = () => errs.current++;
    window.addEventListener('error', on);
    return () => window.removeEventListener('error', on);
  }, []);
  useEffect(() => {
    document.body.classList.toggle('lab-phone', phone);
    window.dispatchEvent(new Event('resize'));
  }, [phone]);

  const apply = (m: LookMode, f = fx) => {
    labLook.mode = m;
    labLook.fx = f;
    setMode(m);
    setFx(f);
    reload();
  };
  const idx = PERSONAL_FX_IDS.indexOf(fx);
  const shift = (d: number) => apply(mode, PERSONAL_FX_IDS[(idx + d + PERSONAL_FX_IDS.length) % PERSONAL_FX_IDS.length]);

  const econ = (label: string, fn: (d: Parameters<Parameters<typeof data.tx.transact>[0]>[0]) => void) => () =>
    void data.tx
      .transact((d) => {
        fn(d);
      })
      .then(() => setMsg(label));

  /** Every kill effect, one after another: "You" eliminates 3 dummies; records what played. */
  const runCycle = async () => {
    const rows: CycleRow[] = [];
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
      await new Promise<void>((res) => runMultiElimination(makeRoom, 3, 'attack', res));
      clearInterval(sample);
      rows.push({ id, victims: labLook.lastVictims, played: personalFx.totals.played - before.played, classic: personalFx.totals.classic - before.classic, maxParticles: maxP, errors: errs.current - e0 });
      setCycle({ i: i + 1, rows: [...rows] });
    }
    (window as unknown as { __bbLabFxCycle?: CycleRow[] }).__bbLabFxCycle = rows;
  };
  const bad = cycle?.rows.filter((r) => r.played < r.victims || r.victims === 0 || r.errors > 0) ?? [];

  /** All 12 victory animations as full ceremonies: results must not open before the clip is over. */
  const runCeremonies = async () => {
    const rows: CeremonyRow[] = [];
    const run = ++ceremonyRun;
    for (let i = 0; i < VICTORIES.length && run === ceremonyRun; i++) {
      const v = VICTORIES[i];
      setVic(v);
      victory(v);
      const e0 = errs.current;
      const t0 = Date.now();
      let resultsAt = -1;
      let banner = false;
      const c0 = currentCeremony();
      const ms = c0?.ms ?? 0;
      for (let w = 0; w < 200; w++) {
        await new Promise((r) => setTimeout(r, 50));
        banner ||= !!document.querySelector('[data-testid="ceremony-banner"]');
        if (document.querySelector('[data-testid="game-over"]')) {
          resultsAt = Date.now() - t0;
          break;
        }
      }
      await new Promise((r) => setTimeout(r, 700));
      rows.push({ victory: v, ms, resultsAt, earlyResults: resultsAt >= 0 && resultsAt < ms - 60, bannerSeen: banner, particlesAfter: perfCounters.personalParticles, errors: errs.current - e0 });
      setCer({ i: i + 1, rows: [...rows] });
    }
    (window as unknown as { __bbLabCeremonies?: CeremonyRow[] }).__bbLabCeremonies = rows;
    reload();
  };
  const cerBad = cer?.rows.filter((r) => r.earlyResults || r.resultsAt < 0 || !r.bannerSeen || r.errors > 0) ?? [];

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

      <label>Dummy looks (targets; "You" = attacker with your saved look)</label>
      <div className="lab-grid">
        {(['default', 'random', 'costumes'] as LookMode[]).map((m) => (
          <button key={m} className={mode === m ? 'on' : ''} onClick={() => apply(m)} data-testid={`lab-look-${m}`}>
            {m}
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
      {mode === 'costumes' && (
        <div className="lab-row" data-testid="lab-costume-gallery">
          <button
            onClick={() => {
              labLook.costumeAt = (labLook.costumeAt + COSTUME_IDS.length - 10) % COSTUME_IDS.length;
              reload();
            }}
          >
            ◀ prev 10
          </button>
          <span className="hint">
            costumes {labLook.costumeAt + 1}–{labLook.costumeAt + 10} / {COSTUME_IDS.length}
          </span>
          <button
            onClick={() => {
              labLook.costumeAt = (labLook.costumeAt + 10) % COSTUME_IDS.length;
              reload();
            }}
            data-testid="lab-costume-next"
          >
            next 10 ▶
          </button>
          <button onClick={() => (viewState.rotateRequest += 1)} data-testid="lab-cam-rotate">
            camera 90° ⟳
          </button>
        </div>
      )}

      <label>
        Kill Effect (yours, on the targets) {idx + 1}/{PERSONAL_FX_IDS.length}
      </label>
      <div className="lab-grid">
        <button onClick={() => shift(-1)}>◀</button>
        <select value={fx} onChange={(e) => apply(mode, e.target.value)} data-testid="lab-pfx">
          {PERSONAL_FX_IDS.map((id) => (
            <option key={id} value={id}>
              {CATALOG.find((x) => x.id === id)?.name ?? id}
            </option>
          ))}
        </select>
        <button onClick={() => shift(1)}>▶</button>
        <select value={scenario} onChange={(e) => setScenario(e.target.value as KillScenario)} aria-label="scenario" data-testid="lab-kill-scenario">
          <option value="attack">attack (your effect)</option>
          <option value="self">self-hit (standard)</option>
          <option value="edge">edge fall (standard)</option>
          <option value="stress">stress: different effects</option>
        </select>
        <select value={victims} onChange={(e) => setVictims(Number(e.target.value))} aria-label="victims">
          {[1, 2, 3, 5, 9].map((n) => (
            <option key={n} value={n}>
              {n} targets
            </option>
          ))}
        </select>
        <button onClick={() => runMultiElimination(makeRoom, victims, scenario)} data-testid="lab-multi-elim">
          ▶ eliminate
        </button>
      </div>
      <div className="lab-grid">
        <button onClick={() => void runCycle()} data-testid="lab-fx-cycle">
          test all {PERSONAL_FX_IDS.length} (3 targets each)
        </button>
        <button onClick={() => stopRoyaleLab()}>stop</button>
        <button onClick={() => brawl(2, false)} data-testid="lab-final-kill">
          Final Showdown kill
        </button>
        <button onClick={() => brawl(4, false)} data-testid="lab-brawl-cosmetics">
          Final ×4
        </button>
        <button onClick={() => brawl(3, true)} data-testid="lab-brawl-kill">
          local brawl ×3
        </button>
      </div>
      {cycle && (
        <div className="lab-note" data-testid="lab-fx-cycle-result" data-done={cycle.i} data-bad={bad.length}>
          {cycle.i}/{PERSONAL_FX_IDS.length} effects · played {cycle.rows.reduce((a, r) => a + r.played, 0)} · classic fallback {cycle.rows.reduce((a, r) => a + r.classic, 0)} · max particles {Math.max(0, ...cycle.rows.map((r) => r.maxParticles))} · problems {bad.length}
          {bad.length > 0 && <div>{bad.map((r) => `${r.id} (played ${r.played}, errors ${r.errors})`).join(', ')}</div>}
        </div>
      )}

      <label>Victory Ceremony</label>
      <div className="lab-grid">
        <select value={vic} onChange={(e) => setVic(e.target.value)} data-testid="lab-victory-pick">
          {VICTORIES.map((v) => (
            <option key={v} value={v}>
              {CATALOG.find((x) => x.id === v)?.name ?? v}
            </option>
          ))}
        </select>
        <button onClick={() => victory(vic)} data-testid="lab-ceremony">
          ▶ ceremony
        </button>
        <button onClick={() => void runCeremonies()} data-testid="lab-ceremony-all">
          all 12 → results
        </button>
        <button onClick={() => skipCeremony()}>skip (local)</button>
        <button onClick={() => victory(undefined, true)}>draw (no ceremony)</button>
        <button
          onClick={() => {
            victory(vic);
            timers.push(
              setTimeout(() => {
                const room = useGame.getState().room;
                if (room) useGame.setState({ emotes: Object.fromEntries(room.players.map((p) => [p.id, Date.now()])) });
              }, (currentCeremony()?.ms ?? 0) + 300),
            );
          }}
          data-testid="lab-emotes"
        >
          + emotes after
        </button>
        <button className={phone ? 'on' : ''} onClick={() => setPhone((x) => !x)} data-testid="lab-phone">
          📱 phone camera
        </button>
      </div>
      {cer && (
        <div className="lab-note" data-testid="lab-ceremony-result" data-done={cer.i} data-bad={cerBad.length}>
          {cer.i}/{VICTORIES.length} ceremonies · results opened after the clip in all but {cerBad.length}
          {cer.rows.map((r) => (
            <div key={r.victory}>
              {r.victory.slice(8)}: {r.ms} ms → results at {r.resultsAt} ms{r.earlyResults ? ' ⚠ early' : ''}
            </div>
          ))}
        </div>
      )}
      <div className="lab-note" data-testid="lab-pfx-stats">
        kill effects: active {personalFx.manager?.stats.active ?? 0} · played {personalFx.totals.played} · budget skips {personalFx.manager?.stats.skippedBudget ?? 0} · particles {perfCounters.personalParticles}
      </div>
    </div>
  );
}
