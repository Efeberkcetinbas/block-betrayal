import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_TIMINGS,
  DESTRUCTION_EFFECTS,
  PLAYER_COLORS,
  attackCells,
  type Cell,
  type DestructionEffectId,
  type GameplayMoment,
  type MapId,
  MAP_IDS,
  type Phase,
  type PublicRoomState,
  ceremonyMs,
} from '@bb/shared';
import { useGame } from '../store/game';
import { useSettings, type Quality } from '../store/settings';
import { audio, type MusicState, type Sfx } from '../audio/AudioManager';
import { GameScene } from '../three/GameScene';
import { Overlays } from '../ui/Overlays';
import { effectRuntime } from '../three/effects/DestructionEffects';
import { cameraFx } from '../three/effects/CameraEffectController';
import { perf } from '../three/perf';
import { animPreview } from '../three/Characters';
import { COLLAPSE_BREAK_AT } from '../three/Board';
import { ShowdownHUD } from '../ui/ShowdownHUD';
import { pushOnce } from '../game/showdownInput';
import { startShowdownLab, stopShowdownLab, type ShowdownLabOptions } from './showdownLab';
import { labLook, lookForLab, RoyaleLabPanel, stopRoyaleLab } from './royaleLab';
import { ModesLabPanel } from './modesLab';
import { ModeStrip } from '../ui/modes/ModeHUD';
import { PowerSlot } from '../ui/modes/PowerSlot';
import { runEdgeLab, simulateRoles, startTargetingLab, stopLabTools } from './labTools';
import { TouchControls } from '../ui/TouchControls';
import { VictoryCeremony, useCeremonyActive } from '../ui/VictoryCeremony';
import { GameOver } from '../ui/GameOver';

/** GAME_OVER in the Lab: the Victory Ceremony, then the real results screen (as in a match). */
function LabResults() {
  const phase = useGame((s) => s.room?.phase);
  const cer = useCeremonyActive();
  if (phase !== 'GAME_OVER') return null;
  return cer ? <VictoryCeremony /> : <GameOver />;
}
import { ATTACK_TYPES, attackSize, pickPlacement, type AttackType } from '@bb/shared';

/**
 * POLISH LAB — development tool. Plays every destruction effect, the reveal sequence, character
 * animations, sounds and the victory scene on a LOCAL fake room rendered by the real game scene.
 * No server, no transport: nothing here can send a game command.
 */

const SIZE = 8;
type Layout = 'single' | 'double' | 'square' | 'cross' | 'diagonal' | 'shrink';
const LAYOUTS: Layout[] = ['single', 'double', 'square', 'cross', 'diagonal', 'shrink'];

const ring = (): Cell[] => {
  const out: Cell[] = [];
  for (let i = 0; i < SIZE; i++) out.push([i, 0], [i, SIZE - 1]);
  for (let i = 1; i < SIZE - 1; i++) out.push([0, i], [SIZE - 1, i]);
  return out;
};

function targetsFor(layout: Layout): { targets: Cell[]; shrink: Cell[] } {
  const a: Cell = [3, 3];
  switch (layout) {
    case 'single':
      return { targets: [a], shrink: [] };
    case 'double':
      return { targets: attackCells('double', a, 0), shrink: [] };
    case 'square':
      return { targets: attackCells('square', a, 0), shrink: [] };
    case 'cross':
      return { targets: attackCells('cross', a, 0), shrink: [] };
    case 'diagonal':
      return { targets: attackCells('diagonal', a, 0), shrink: [] };
    case 'shrink':
      return { targets: [a], shrink: ring() };
  }
}

const NAMES = ['You', 'Mira', 'Kaan', 'Zoe', 'Ata', 'Lena', 'Deniz', 'Ivo', 'Sena', 'Rui'];
const SPOTS: [number, number][] = [
  [1.5, 4.6],
  [3.05, 3.1],
  [5.2, 2.1],
  [4.62, 3.0],
  [2.0, 1.4],
  [6.0, 5.6],
];

function baseRoom(mapId: MapId, players: number): PublicRoomState {
  const now = Date.now();
  return {
    code: 'LAB000',
    hostId: 'me',
    settings: {
      maxPlayers: 10,
      map: mapId,
      gridSize: SIZE,
      moveSeconds: 0,
      moveSpeed: 'normal',
      sprint: true,
      suddenDeath: true,
      isPrivate: true,
      attackMode: 'classic',
      targetLock: false,
      botDifficulty: 'normal',
    } as PublicRoomState['settings'],
    phase: 'ROLE_ASSIGNMENT',
    round: 1,
    phaseEndsAt: null,
    phaseDuration: 0,
    serverNow: now,
    mapId,
    gridSize: SIZE,
    holes: [],
    players: Array.from({ length: players }, (_, i) => ({
      id: i === 0 ? 'me' : `p${i}`,
      name: NAMES[i] ?? `P${i}`,
      color: PLAYER_COLORS[i % PLAYER_COLORS.length],
      isBot: i > 0,
      isHost: i === 0,
      connected: true,
      inMatch: true,
      alive: true,
      position: SPOTS[i % SPOTS.length],
      lobbyReady: true,
      eliminatedRound: null,
      look: lookForLab(i),
    })),
    aliveCount: players,
    attackType: 'single',
    moveSecondsThisRound: 9,
    suddenDeath: false,
    shrink: [],
    targetLockAt: null,
    matchStartedAt: now,
    history: [],
    effect: null,
    moments: [],
    reveal: null,
    destruction: null,
    gameOver: null,
    matchId: labLook.run,
    brawls: [],
  };
}

const timers: ReturnType<typeof setTimeout>[] = [];
function clearTimers() {
  timers.splice(0).forEach(clearTimeout);
  stopShowdownLab();
  stopLabTools();
  stopRoyaleLab();
}

function setPhase(room: PublicRoomState, phase: Phase, duration: number, patch: Partial<PublicRoomState> = {}) {
  const now = Date.now();
  const next = {
    ...room,
    ...patch,
    phase,
    phaseDuration: duration,
    phaseEndsAt: duration ? now + duration : null,
    serverNow: now,
  };
  useGame.setState({ room: next, phaseStartLocal: now, clockOffset: 0 });
  return next;
}

const SOUNDS: Sfx[] = [
  'showdown',
  'fight',
  'push',
  'shove',
  'edgePanic',
  'click',
  'hover',
  'copy',
  'confirm',
  'deny',
  'target',
  'targetMove',
  'step',
  'sprint',
  'sprintEmpty',
  'roundStart',
  'final3',
  'freeze',
  'materialize',
  'fall',
  'survived',
  'eliminated',
  'moment',
  'finalRound',
  'suddenDeath',
  'winner',
  'gameover',
  'draw',
];
const MUSIC: MusicState[] = ['menu', 'lobby', 'matchStart', 'round', 'finalCountdown', 'reveal', 'finalTwo', 'suddenDeath', 'showdown', 'victory', 'defeat', 'off'];

export function PolishLab() {
  const [effect, setEffect] = useState<DestructionEffectId>('classic');
  // Kill Effect tests break the blocks with the selected destruction effect (the two are independent).
  useEffect(() => {
    labLook.blockFx = effect;
  }, [effect]);
  const [layout, setLayout] = useState<Layout>('single');
  const [mapId, setMapId] = useState<MapId>('grass');
  const [loop, setLoop] = useState(false);
  const [players, setPlayers] = useState(4);
  const [anim, setAnim] = useState<'off' | 'idle' | 'walk' | 'run' | 'sprint' | 'fall'>('off');
  const [cleanup, setCleanup] = useState<string>('');
  const [oppRate, setOppRate] = useState(8);
  const [atkType, setAtkType] = useState<AttackType>('double');
  const [touchPreview, setTouchPreview] = useState(false);
  const [edgeResult, setEdgeResult] = useState('');
  const [roleResult, setRoleResult] = useState('');
  const trailMark = useRef({ at: performance.now(), emitted: 0, rate: 0 });
  const settings = useSettings();
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const [, force] = useState(0);

  useEffect(() => {
    useGame.setState({
      playerId: 'me',
      mode: 'practice',
      priv: {
        playerId: 'me',
        round: 1,
        role: 'runner',
        attackType: null,
        target: null,
      },
      transport: null,
    });
    setPhase(baseRoom(mapId, players), 'ROLE_ASSIGNMENT', 0);
    const t = setInterval(() => force((x) => x + 1), 250);
    return () => {
      clearInterval(t);
      clearTimers();
      animPreview.active = false;
      useGame.setState({ room: null, playerId: null, priv: null, mode: null });
    };
  }, [mapId, players]);

  useEffect(() => {
    animPreview.active = anim !== 'off';
    animPreview.state = anim === 'off' ? 'idle' : anim;
    if (anim !== 'off') setPhase(baseRoom(mapId, players), 'MOVEMENT', 0);
  }, [anim, mapId, players]);

  /** DANGER → COLLAPSE → ROUND_RESULT with the chosen effect (same timings as the server). */
  const playEffect = (id = effect, lay = layout, seed = Math.floor(Math.random() * 1e9)) => {
    clearTimers();
    effectRuntime.manager?.reset();
    const { targets, shrink } = targetsFor(lay);
    let room = baseRoom(mapId, players);
    // Keep the dummies off the targets so the effect is fully visible.
    room = {
      ...room,
      players: room.players.map((p) => (p.id === 'p1' ? { ...p, position: [6.2, 6.1] as [number, number] } : p)),
    };
    room = setPhase(room, 'REVEAL', 400, {
      effect: { id, seed },
      reveal: { round: 1, finals: {}, fellDuringMove: [] },
    });
    timers.push(
      setTimeout(() => {
        room = setPhase(room, 'DANGER', DEFAULT_TIMINGS.danger, {
          destruction: { round: 1, targets, shrink, eliminated: [] },
        });
      }, 400),
    );
    timers.push(
      setTimeout(() => {
        room = setPhase(room, 'COLLAPSE', DEFAULT_TIMINGS.collapse, {
          holes: [...targets, ...shrink].map((c) => `${c[0]},${c[1]}`),
        });
      }, 400 + DEFAULT_TIMINGS.danger),
    );
    timers.push(
      setTimeout(
        () => {
          room = setPhase(room, 'ROUND_RESULT', DEFAULT_TIMINGS.roundResult);
        },
        400 + DEFAULT_TIMINGS.danger + DEFAULT_TIMINGS.collapse,
      ),
    );
    timers.push(
      setTimeout(
        () => {
          setPhase(baseRoom(mapId, players), 'ROLE_ASSIGNMENT', 0);
          if (loopRef.current) playEffect(id, lay);
        },
        400 + DEFAULT_TIMINGS.danger + DEFAULT_TIMINGS.collapse + DEFAULT_TIMINGS.roundResult + 900,
      ),
    );
  };

  /** Full round presentation: secret move (only you) → FREEZE → REVEAL → DANGER → COLLAPSE → result. */
  const playReveal = (finalTwo = false) => {
    clearTimers();
    effectRuntime.manager?.reset();
    const { targets } = targetsFor(layout === 'shrink' ? 'single' : layout);
    let room = baseRoom(mapId, finalTwo ? 3 : players);
    const finals: Record<string, [number, number]> = {};
    room.players.forEach((p, i) => (finals[p.id] = SPOTS[i % SPOTS.length]));
    // p1 stands on the target (falls), p3 at its edge (close call).
    const victims = room.players.filter((p) => p.id === 'p1').map((p) => p.id);
    const moments: GameplayMoment[] = finalTwo
      ? [
          {
            kind: 'finalTwo',
            playerIds: room.players.filter((p) => p.id !== 'p1').map((p) => p.id),
          },
        ]
      : [
          {
            kind: 'closeCall',
            playerIds: room.players.some((p) => p.id === 'p3') ? ['p3'] : [],
          },
        ];
    const T = DEFAULT_TIMINGS;
    room = setPhase(room, 'MOVEMENT', 1500);
    let at = 1500;
    const step = (fn: () => void, wait: number) => {
      timers.push(setTimeout(fn, at));
      at += wait;
    };
    step(() => (room = setPhase(room, 'FREEZE', T.freeze)), T.freeze);
    step(
      () =>
        (room = setPhase(room, 'REVEAL', T.reveal, {
          reveal: { round: 1, finals, fellDuringMove: [] },
          effect: { id: effect, seed: 42 },
        })),
      T.reveal,
    );
    step(
      () =>
        (room = setPhase(room, 'DANGER', T.danger, {
          destruction: { round: 1, targets, shrink: [], eliminated: victims },
        })),
      T.danger,
    );
    step(
      () =>
        (room = setPhase(room, 'COLLAPSE', T.collapse, {
          holes: targets.map((c) => `${c[0]},${c[1]}`),
        })),
      T.collapse,
    );
    step(
      () =>
        (room = setPhase(room, 'ROUND_RESULT', T.roundResult, {
          players: room.players.map((p) => (victims.includes(p.id) ? { ...p, alive: false, eliminatedRound: 1 } : p)),
          aliveCount: room.aliveCount - victims.length,
          moments,
          history: [
            {
              round: 1,
              attackType: 'single',
              effect,
              moments,
              suddenDeath: false,
              eliminated: victims,
              fellDuringMove: [],
              blocksDestroyed: targets.length,
            },
          ],
        })),
      T.roundResult,
    );
    step(() => setPhase(baseRoom(mapId, players), 'ROLE_ASSIGNMENT', 0), 0);
  };

  /** GAME_OVER with "You" as the winner: the full Victory Ceremony (optionally with another victory animation). */
  const playVictory = (draw = false, victory?: string) => {
    clearTimers();
    effectRuntime.manager?.reset();
    const base = baseRoom(mapId, players);
    const meLook = base.players[0].look ?? [];
    const look = victory ? [...meLook.filter((x) => !x.startsWith('victory.')), victory] : meLook;
    const vic = look.find((x) => x.startsWith('victory.')) ?? 'victory.cheer';
    const room = { ...base, players: base.players.map((p, i) => (i === 0 ? { ...p, look } : p)) };
    const rankings = room.players.map((p, i) => ({
      playerId: p.id,
      name: p.name,
      color: p.color,
      isBot: p.isBot,
      place: draw ? 1 : i + 1,
      roundsSurvived: 6 - i,
      eliminatedRound: i === 0 && !draw ? null : 6 - i,
      stats: {
        roundsSurvived: 6 - i,
        timesDestroyer: i % 3,
        eliminationsCaused: i % 2,
        blocksDestroyed: 3 + i,
        selfHits: 0,
        fellOffEdge: 0,
        closeCalls: i % 2,
      },
    }));
    setPhase(room, 'GAME_OVER', 90000, {
      players: room.players.map((p, i) => ({
        ...p,
        alive: draw ? i < 2 : i === 0,
      })),
      aliveCount: draw ? 0 : 1,
      gameOver: {
        matchKey: `lab-${labLook.run}-${Date.now()}`,
        winnerId: draw ? null : 'me',
        draw,
        ...(draw ? {} : { ceremony: { victory: vic, ms: ceremonyMs(vic) } }),
        rounds: 6,
        durationMs: 151000,
        rankings,
        destroyerHistory: [],
      },
    });
  };

  const checkCleanup = () => {
    const before = { geo: perf.geometries, tex: perf.textures };
    setCleanup('running…');
    playEffect();
    setTimeout(
      () => {
        const s = effectRuntime.manager?.stats;
        const ok = s && s.running === 0 && s.particles === 0 && s.debris === 0 && s.rings === 0 && s.bolt === 0 && s.owned === 0;
        setCleanup(
          `${ok ? '✅ clean' : '❌ leftovers'} · particles ${s?.particles} · debris ${s?.debris} · rings ${s?.rings} · owned ${s?.owned} · geometries ${before.geo}→${perf.geometries} · textures ${before.tex}→${perf.textures}`,
        );
      },
      400 + DEFAULT_TIMINGS.danger + DEFAULT_TIMINGS.collapse + 3600,
    );
  };

  /** Final Showdown on the real shared duel model (local, no server). */
  const playShowdown = (o: Partial<ShowdownLabOptions> = {}) => {
    clearTimers();
    effectRuntime.manager?.reset();
    startShowdownLab(baseRoom(mapId, Math.max(2, o.fighters ?? 2)), {
      mapId,
      gridSize: SIZE,
      opponentRate: oppRate,
      ...o,
    });
  };

  const tr = effectRuntime.manager?.trails;
  {
    const m = trailMark.current;
    const now = performance.now();
    if (tr && now - m.at > 900) {
      m.rate = ((tr.emitted - m.emitted) / (now - m.at)) * 1000;
      m.emitted = tr.emitted;
      m.at = now;
    }
  }
  const startTargeting = (remove: number) => {
    clearTimers();
    startTargetingLab(baseRoom(mapId, players), atkType, remove);
  };
  const g = useGame.getState();
  const pick =
    g.priv?.role === 'destroyer' && g.hoverCell && g.room && g.priv.attackType
      ? pickPlacement(g.priv.attackType, g.hoverCell, g.hoverPoint, { size: g.room.gridSize, holes: new Set(g.room.holes) }, g.aimCycle, g.aimN())
      : null;
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || useGame.getState().priv?.role !== 'destroyer') return;
      if (e.code === 'KeyR') useGame.getState().rotateAim();
      if (e.code === 'KeyZ') useGame.getState().changeAimCount(-1);
      if (e.code === 'KeyX') useGame.getState().changeAimCount(1);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  // P14.8: offline audio measurements for the e2e audio report (Lab builds only).
  useEffect(() => {
    (window as unknown as { __bbMeasureAudio?: (o?: { clipper?: boolean }) => Promise<unknown> }).__bbMeasureAudio = (o) => import('./audioMeasure').then((m) => m.measureAudio(o));
  }, []);
  const st = effectRuntime.manager?.stats;
  const hasRoom = !!useGame((x) => x.room);
  return (
    <>
      {hasRoom && <GameScene mode="game" />}
      <div className="ui">
        {hasRoom && <Overlays />}
        {hasRoom && <ShowdownHUD />}
        {hasRoom && (
          <div className="hud-tl lab-mode-hud">
            <ModeStrip />
          </div>
        )}
        {hasRoom && <PowerSlot touch={false} />}
        {hasRoom && <LabResults />}
        {touchPreview && (
          <div className="lab-touch">
            <TouchControls sprint />
          </div>
        )}
      </div>
      <div className="lab panel" data-testid="polish-lab">
        <h2>🧪 Polish Lab</h2>
        <p className="hint">Dev only · local fake room · no server commands</p>
        <label>Destruction effect</label>
        <div className="lab-grid">
          {DESTRUCTION_EFFECTS.map((e) => (
            <button key={e} className={e === effect ? 'on' : ''} onClick={() => setEffect(e)} data-testid={`lab-fx-${e}`}>
              {e}
            </button>
          ))}
        </div>
        <label>Blocks</label>
        <div className="lab-grid">
          {LAYOUTS.map((l) => (
            <button key={l} className={l === layout ? 'on' : ''} onClick={() => setLayout(l)} data-testid={`lab-layout-${l}`}>
              {l}
            </button>
          ))}
        </div>
        <div className="lab-row">
          <button className="go" onClick={() => playEffect()} data-testid="lab-play">
            ▶ Play effect
          </button>
          <button onClick={() => playEffect(effect, layout, 42)}>↻ Replay (seed 42)</button>
          <label className="chk">
            <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> loop
          </label>
        </div>
        <div className="lab-row">
          <button onClick={() => playReveal()} data-testid="lab-reveal">
            Reveal sequence
          </button>
          <button onClick={() => playReveal(true)}>Final two</button>
          <button onClick={() => playVictory()} data-testid="lab-victory">
            Victory
          </button>
          <button onClick={() => playVictory(true)}>Draw</button>
        </div>
        <div className="lab-row">
          <button onClick={() => cameraFx.shake(0.1, 0.6)}>Shake</button>
          <button onClick={() => cameraFx.punch(0.06)}>Zoom punch</button>
          <button onClick={checkCleanup} data-testid="lab-cleanup">
            Cleanup check
          </button>
        </div>
        {cleanup && (
          <div className="hint" data-testid="lab-cleanup-result">
            {cleanup}
          </div>
        )}
        <label>Final Showdown</label>
        <div className="lab-row">
          <button className="go" onClick={() => playShowdown()} data-testid="lab-showdown">
            ⚔ Showdown (intro)
          </button>
          <button onClick={() => playShowdown({ introMs: 0 })} data-testid="lab-showdown-duel">
            Duel now
          </button>
          <button onClick={() => pushOnce()} data-testid="lab-push">
            PUSH (or SPACE)
          </button>
        </div>
        <div className="lab-row">
          <span className="hint">rival presses/s</span>
          <select value={oppRate} onChange={(e) => setOppRate(Number(e.target.value))} data-testid="lab-opp-rate">
            {[0, 4, 8, 12, 15].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <button onClick={() => playShowdown({ introMs: 0, startLead: -0.75, opponentRate: 4 })} data-testid="lab-showdown-edge">
            Edge panic
          </button>
          <button onClick={() => playShowdown({ introMs: 0, duelMs: 12_000 })} data-testid="lab-showdown-timer">
            Timer test (12 s)
          </button>
          <button onClick={() => playShowdown({ introMs: 0, duelMs: 3000, tie: true })} data-testid="lab-showdown-draw">
            Draw
          </button>
        </div>
        <label>Block Brawl (2–10 · real shared model)</label>
        <div className="lab-row">
          {[3, 4, 5, 6, 10].map((k) => (
            <button key={k} onClick={() => playShowdown({ fighters: k })} data-testid={`lab-brawl-${k}`}>
              final ×{k}
            </button>
          ))}
        </div>
        <div className="lab-row">
          {[2, 3, 4, 6].map((k) => (
            <button key={k} onClick={() => playShowdown({ fighters: k, local: true })} data-testid={`lab-brawl-local-${k}`}>
              local ×{k}
            </button>
          ))}
          <button onClick={() => playShowdown({ fighters: 4, introMs: 0, local: true, tie: true })} data-testid="lab-brawl-tie">
            tie → tie-break → draw
          </button>
          <button onClick={() => playShowdown({ fighters: 6, introMs: 0, spread: 6 })} data-testid="lab-brawl-spread">
            mixed rates ×6
          </button>
        </div>
        <label>Trails · world {mapId}</label>
        <div className="lab-row">
          <button className={settings.trails ? 'on' : ''} onClick={() => settings.set({ trails: !settings.trails })} data-testid="lab-trails-toggle">
            trails {settings.trails ? 'ON' : 'OFF'}
          </button>
          <span className="hint" data-testid="lab-trail-rate" data-rate={trailMark.current.rate.toFixed(1)} data-active={tr?.active ?? 0} data-void={tr?.skippedVoid ?? 0}>
            {trailMark.current.rate.toFixed(1)} particles/s · live {tr?.active ?? 0} · skipped (void) {tr?.skippedVoid ?? 0} · (budget) {tr?.skippedBudget ?? 0}
          </span>
        </div>
        <label>Edge Falling</label>
        <div className="lab-row">
          <button onClick={() => (clearTimers(), runEdgeLab(baseRoom(mapId, players), mapId, true, setEdgeResult))} data-testid="lab-edge-on">
            walk off · ON
          </button>
          <button onClick={() => (clearTimers(), runEdgeLab(baseRoom(mapId, players), mapId, false, setEdgeResult))} data-testid="lab-edge-off">
            walk off · OFF
          </button>
          <span className="hint" data-testid="lab-edge-result">
            {edgeResult}
          </span>
        </div>
        <label>Targeting (shared validation)</label>
        <div className="lab-grid small">
          {ATTACK_TYPES.map((a) => (
            <button key={a} className={a === atkType ? 'on' : ''} onClick={() => setAtkType(a)} data-testid={`lab-atk-${a}`}>
              {a}
            </button>
          ))}
        </div>
        <div className="lab-row">
          <button onClick={() => startTargeting(0)} data-testid="lab-target">
            Target (full board)
          </button>
          <button onClick={() => startTargeting(0.35)} data-testid="lab-target-holes">
            Remove 35 % blocks
          </button>
          <button onClick={() => useGame.getState().rotateAim()} data-testid="lab-rotate">
            ↻ rotate (R)
          </button>
          <button onClick={() => useGame.getState().changeAimCount(-1)} data-testid="lab-cap-minus">
            − blocks (Z)
          </button>
          <button onClick={() => useGame.getState().changeAimCount(1)} data-testid="lab-cap-plus">
            + blocks (X)
          </button>
        </div>
        {g.priv?.role === 'destroyer' && (
          <div className="hint" data-testid="lab-target-info" data-sync={g.targetSync} data-cells={g.priv.target?.cells.length ?? 0} data-draft={g.draftTarget?.cells.map((c) => c.join(',')).sort().join(' ') ?? ''} data-server={g.priv.target?.cells.map((c) => c.join(',')).sort().join(' ') ?? ''}>
            {g.priv.attackType} (capacity {g.priv.attackType ? attackSize(g.priv.attackType) : 0}, using {g.aimN()}) · selected {pick?.cells.length ?? g.draftTarget?.cells.length ?? 0} · hover {pick ? `option ${pick.index + 1}/${pick.options}` : g.hoverCell ? 'no valid area' : '—'} · sync {g.targetSync} ·
            server cells {g.priv.target?.cells.map((c) => c.join(',')).join(' ') || '—'}
          </div>
        )}
        <label>Mobile · roles</label>
        <div className="lab-row">
          <button className={touchPreview ? 'on' : ''} onClick={() => setTouchPreview(!touchPreview)} data-testid="lab-touch">
            mobile controls preview
          </button>
          {[2, 3, 6, 10].map((n) => (
            <button
              key={n}
              onClick={() => {
                const r = simulateRoles(n);
                setRoleResult(`${n}p: shares ${r.shares} % · max in a row ${r.maxStreak} · repeat ${r.repeatPct} %`);
              }}
              data-testid={`lab-roles-${n}`}
            >
              roles {n}p
            </button>
          ))}
        </div>
        {roleResult && (
          <div className="hint" data-testid="lab-roles-result">
            {roleResult}
          </div>
        )}
        <label>Character animation</label>
        <div className="lab-grid">
          {(['off', 'idle', 'walk', 'run', 'sprint', 'fall'] as const).map((a) => (
            <button key={a} className={a === anim ? 'on' : ''} onClick={() => setAnim(a)} data-testid={`lab-anim-${a}`}>
              {a}
            </button>
          ))}
        </div>
        <label>Sound preview</label>
        <div className="lab-grid small">
          {(['anticipation', 'charge', 'impact', 'tail'] as const).map((s) => (
            <button key={s} onClick={() => audio.effect(effect, s, 0, 1)}>
              {effect}:{s}
            </button>
          ))}
          {SOUNDS.map((s) => (
            <button key={s} onClick={() => audio.play(s)}>
              {s}
            </button>
          ))}
        </div>
        <label>Music</label>
        <div className="lab-grid small">
          {MUSIC.map((m) => (
            <button key={m} className={audio.music === m ? 'on' : ''} onClick={() => audio.setMusicState(m)}>
              {m}
            </button>
          ))}
        </div>
        <label>World · players</label>
        <div className="lab-row">
          <select value={mapId} onChange={(e) => setMapId(e.target.value as MapId)} data-testid="lab-world">
            {MAP_IDS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <select value={players} onChange={(e) => setPlayers(Number(e.target.value))} data-testid="lab-players">
            {[2, 3, 4, 6, 10].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </div>
        <RoyaleLabPanel
          makeRoom={() => baseRoom(mapId, players)}
          reload={() => {
            clearTimers();
            labLook.run++;
            setPhase(baseRoom(mapId, players), 'ROLE_ASSIGNMENT', 0);
          }}
          victory={(v, draw) => playVictory(!!draw, v)}
          brawl={(n, local) => {
            labLook.run++;
            playShowdown({ fighters: n, local });
          }}
        />
        <ModesLabPanel />
        <label>Quality · accessibility</label>
        <div className="lab-grid">
          {(['low', 'medium', 'high', 'ultra'] as Quality[]).map((q) => (
            <button key={q} className={settings.quality === q ? 'on' : ''} onClick={() => settings.set({ quality: q, shadows: null })} data-testid={`lab-q-${q}`}>
              {q}
            </button>
          ))}
          <button className={settings.reducedMotion ? 'on' : ''} onClick={() => settings.set({ reducedMotion: !settings.reducedMotion })}>
            reduced motion
          </button>
          <button className={settings.reducedFlashing ? 'on' : ''} onClick={() => settings.set({ reducedFlashing: !settings.reducedFlashing })}>
            reduced flash
          </button>
        </div>
        <div className="lab-stats" data-testid="lab-stats" data-particles={perf.particles} data-effects={perf.effects} data-fps={perf.fps}>
          <span>FPS {perf.fps}</span>
          <span>
            frame {perf.frameAvgMs.toFixed(1)} ms (p95 {perf.frameP95Ms.toFixed(1)})
          </span>
          <span>draw calls {perf.drawCalls}</span>
          <span>triangles {perf.triangles}</span>
          <span>particles {perf.particles}</span>
          <span>debris {st?.debris ?? 0}</span>
          <span>effect running {st?.running ?? 0}</span>
          <span>geometries {perf.geometries}</span>
          <span>textures {perf.textures}</span>
          <span>programs {perf.programs}</span>
          <span>heap {perf.heapMB ?? '—'} MB</span>
          <span>audio voices dropped {audio.stats.dropped}</span>
          <span>break at COLLAPSE + {COLLAPSE_BREAK_AT * 1000} ms</span>
        </div>
      </div>
    </>
  );
}
