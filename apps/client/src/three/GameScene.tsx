import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { MAP_IDS, layoutHoles, WORLDS, type Cell, type MapId, type PublicPlayer } from '@bb/shared';
import { lookFromIds } from '../cosmetics/avatar';
import { useGame } from '../store/game';
import { graphics, useSettings, type Quality } from '../store/settings';
import { useShallow } from 'zustand/react/shallow';
import { currentCeremony } from '../game/ceremony';
import { castStage } from './modeVisuals';
import { brawlArenaScale } from '@bb/shared';
import { Podium } from './Podium';
import { AttackGroups } from './AttackGroups';
import { RepairTargets } from './RepairTargets';
import { PROP_VICTORIES } from './victoryRig';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { reportError } from '../diag';
import { useT } from '../i18n';
import { movement } from '../game/movement';
import { Board } from './Board';
import { DestructionEffects, effectRuntime } from './effects/DestructionEffects';
import { cameraFx, cinematic } from './effects/CameraEffectController';
import { IdleCharacter, PlayerAvatar } from './Characters';
import { cellToWorld, viewState } from './coords';
import { Environment } from './Environment';
import { TargetOverlay } from './TargetOverlay';
import { perf, sampleFrame } from './perf';
import { StudioContent } from './Studio';
import { PersonalEffects } from './effects/personal/PersonalEffects';

export type SceneMode = 'menu' | 'studio' | 'lobby' | 'game';

const NONE: Cell[] = [];

const BASE_AZIMUTH = Math.PI / 6; // slightly off-diagonal so "up" maps clearly to one grid axis
const ELEVATION = 0.92; // polar angle from the vertical axis
const RADIUS = 30;

interface Framing {
  /** Board-space bounds of what must stay visible (remaining blocks). */
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  size: number;
}

function boundsOf(size: number, holes: readonly string[]): Framing['bounds'] {
  const h = new Set(holes);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (h.has(`${x},${y}`)) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  if (minX === Infinity) return { minX: 0, maxX: size - 1, minY: 0, maxY: size - 1 };
  return { minX, maxX, minY, maxY };
}

/**
 * Isometric camera: frames the remaining platform (zooms in as it shrinks), drifts toward the
 * local player while moving (so edges never hide them), smooth wheel zoom, optional cinematic
 * reveal + sprint zoom. Rotation: right-drag / two fingers / Q-E / buttons.
 */
function CameraRig({ framing, autoRotate, game = false }: { framing: Framing; autoRotate: boolean; game?: boolean }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera, size: view, gl } = useThree();
  const targetAz = useRef<number | null>(null);
  const lastReq = useRef(viewState.rotateRequest);
  const userZoom = useRef(1);
  const focus = useRef(new THREE.Vector3(0, 0.5, 0));
  const cameraFxOn = useSettings((s) => s.cameraFx);
  const reducedMotion = useSettings((s) => s.reducedMotion);
  const cinematicOk = cameraFxOn && !reducedMotion;
  /** Arena intro: extra azimuth that eases back to the normal view during COUNTDOWN. */
  const intro = useRef({ key: '', applied: 0 });
  /** Final Showdown: turn once so the duel axis (world x) runs left-right on screen. */
  const duelTurn = useRef('');
  /** Elevation to return to after a crowded brawl's top-down view (null = not overridden). */
  const polarHome = useRef<number | null>(null);
  const { bounds, size } = framing;

  const fit = useMemo(() => {
    const w = bounds.maxX - bounds.minX + 1;
    const h = bounds.maxY - bounds.minY + 1;
    const span = Math.max(w, h) * 1.42 + 2.4;
    const old = Math.min(view.width / span, (view.height * 0.95) / span);
    // P14.7: the board is seen at an angle, so its screen height is the diagonal × cos(elevation) plus the blocks
    // and characters standing on it — the old square fit left a 7×7 board at about a quarter of a 16:9 screen.
    // Worst-case diagonal (any camera azimuth); room left for the HUD at the top / sides.
    const diag = Math.max(w, h) * 1.42;
    const tight = Math.min((view.width * 0.86) / (diag + 1.6), (view.height * 0.8) / (diag * Math.cos(ELEVATION) + 2.6));
    return Math.max(14, old, tight);
  }, [bounds, view.width, view.height]);

  useEffect(() => {
    const cam = camera as THREE.OrthographicCamera;
    cam.position.set(Math.sin(BASE_AZIMUTH) * RADIUS * Math.sin(ELEVATION), Math.cos(ELEVATION) * RADIUS, Math.cos(BASE_AZIMUTH) * RADIUS * Math.sin(ELEVATION));
    cam.lookAt(0, 0.5, 0);
    controls.current?.target.set(0, 0.5, 0);
    controls.current?.update();
  }, [camera]);

  // Controlled wheel zoom (OrbitControls zoom is disabled; we own the zoom level).
  useEffect(() => {
    const el = gl.domElement;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      userZoom.current = THREE.MathUtils.clamp(userZoom.current * Math.exp(-e.deltaY * 0.0012), 0.7, 2.4);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [gl]);

  useFrame((_, dtRaw) => {
    const c = controls.current;
    if (!c) return;
    const dt = Math.min(dtRaw, 0.05);
    const cam = camera as THREE.OrthographicCamera;
    if (viewState.zoomRequest) {
      userZoom.current = THREE.MathUtils.clamp(userZoom.current * (viewState.zoomRequest > 0 ? 1.15 : 1 / 1.15), 0.7, 2.4);
      viewState.zoomRequest = 0;
    }
    if (viewState.rotateRequest !== lastReq.current) {
      const delta = viewState.rotateRequest - lastReq.current;
      lastReq.current = viewState.rotateRequest;
      targetAz.current = (targetAz.current ?? c.getAzimuthalAngle()) + (delta * Math.PI) / 2;
    }
    if (targetAz.current !== null) {
      const cur = c.getAzimuthalAngle();
      let diff = targetAz.current - cur;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (Math.abs(diff) < 0.003) targetAz.current = null;
      else {
        const offset = camera.position.clone().sub(c.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), diff * Math.min(1, dt * 9));
        camera.position.copy(c.target).add(offset);
      }
    }

    {
      const r = useGame.getState().room;
      const me = useGame.getState().playerId;
      const fb = r ? (r.brawls.find((b) => b.fighters.some((f) => f.id === me)) ?? r.brawls[0]) : undefined;
      // Turn the camera side-on only for a two-fighter duel (from the start, or once a ring brawl is down to two).
      if (game && fb && fb.stage === 'duel' && (r!.phase === 'FINAL_COUNTDOWN' || r!.phase === 'FINAL_DUEL')) {
        const key = `${fb.id}:duel`;
        if (duelTurn.current !== key) {
          duelTurn.current = key;
          const cur = c.getAzimuthalAngle();
          // Near azimuth 0 or π (whichever is closer): x runs left-right; a slight angle keeps depth.
          targetAz.current = (Math.abs(Math.atan2(Math.sin(cur), Math.cos(cur))) < Math.PI / 2 ? 0 : Math.PI) + 0.28;
        }
      }
    }
    // Where to look: the remaining platform, drifting toward me while I move.
    const st = useGame.getState();
    const room = st.room;
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    const [bx, , bz] = cellToWorld([cx, cy], size);
    let fx = bx;
    let fz = bz;
    let zoomMul = 1;
    let introWanted = 0;
    if (game && room) {
      if ((room.phase === 'MOVEMENT' || room.phase === 'FREEZE') && movement.round === room.round && movement.active) {
        const r = movement.renderState();
        const [mx, , mz] = cellToWorld([r.x, r.y], size);
        const follow = THREE.MathUtils.clamp(0.25 + (userZoom.current - 1) * 0.6, 0.25, 0.85);
        fx += (mx - fx) * follow;
        fz += (mz - fz) * follow;
        if (cinematicOk && r.sprinting) zoomMul *= 0.96; // a touch of speed
      }
      const elapsed = (Date.now() - st.phaseStartLocal) / 1000;
      if (cinematicOk) {
        // Arena intro: start wide and turned, settle into the play view while 3-2-1 counts down.
        if (room.phase === 'COUNTDOWN') {
          const k = Math.min(1, elapsed / Math.max(0.5, room.phaseDuration / 1000 - 0.3));
          const e = 1 - Math.pow(1 - k, 3);
          introWanted = 0.75 * (1 - e);
          zoomMul *= 0.72 + 0.28 * e;
        }
        // Reveal: gentle push-in; nothing ever leaves the frame.
        if (room.phase === 'REVEAL') zoomMul *= 1 + 0.04 * Math.min(1, elapsed / 0.5);
        if (room.phase === 'DANGER') zoomMul *= 1.07;
        if (room.phase === 'COLLAPSE' && elapsed < 0.6) zoomMul *= 1.07 - 0.07 * (elapsed / 0.6);
        // Several players falling at once: lean the framing toward them.
        const victims = room.phase === 'COLLAPSE' ? room.destruction?.eliminated ?? [] : [];
        if (victims.length >= 2) {
          let vx = 0;
          let vz = 0;
          let n = 0;
          for (const id of victims) {
            const p = room.players.find((q) => q.id === id)?.position;
            if (!p) continue;
            const [wx, , wz] = cellToWorld(p, size);
            vx += wx;
            vz += wz;
            n++;
          }
          if (n) {
            fx += (vx / n - fx) * 0.3;
            fz += (vz / n - fz) * 0.3;
          }
        }
      }
      // Final Showdown: focus the last block (the framing already fits it), slow push-in during the intro.
      // Block Brawl: my brawl's block (or, for spectators / players waiting elsewhere with parallel brawls, the
      // middle of all brawl blocks without zooming in), slow push-in during the intro.
      if (room.brawls.length && (room.phase === 'FINAL_COUNTDOWN' || room.phase === 'FINAL_DUEL' || room.phase === 'FINAL_RESULT')) {
        const mine = room.brawls.find((b) => b.fighters.some((f) => f.id === st.playerId));
        const cells = mine ? [mine.cell] : room.brawls.map((b) => b.cell);
        let sx = 0;
        let sz = 0;
        for (const c of cells) {
          const [wx, , wz] = cellToWorld(c, size);
          sx += wx / cells.length;
          sz += wz / cells.length;
        }
        fx = sx;
        fz = sz;
        if (cinematicOk && cells.length === 1) zoomMul *= room.phase === 'FINAL_COUNTDOWN' ? 0.9 + 0.15 * Math.min(1, elapsed / 3) : 1.05;
        // P14.6: a crowded ring (5+) is framed closer (with the top-down view below) so every fighter is readable.
        const one = mine ?? (room.brawls.length === 1 ? room.brawls[0] : undefined);
        if (cells.length === 1 && one && one.stage !== 'duel' && one.fighters.filter((f) => !f.out).length >= 5 && brawlArenaScale(room.matchMode, one.fighters.length) === 1) zoomMul *= 1.32;
      }
      // Winner focus at the end (static framing when Reduced Motion is on). A team / podium stage: its centre.
      const stage = room.phase === 'GAME_OVER' ? castStage(room, size) : null;
      if (stage) {
        const [wx, , wz] = cellToWorld(stage.center, size);
        fx = wx;
        fz = wz;
      } else if (room.phase === 'GAME_OVER' && room.gameOver?.winnerId) {
        const p = room.players.find((q) => q.id === room.gameOver!.winnerId)?.position;
        if (p) {
          const [wx, , wz] = cellToWorld(p, size);
          fx = wx;
          fz = wz;
          zoomMul *= cinematicOk ? 1.55 : 1.3;
        }
      }
      if (cinematic.focus) {
        fx += (cinematic.focus.x - fx) * cinematic.focus.weight;
        fz += (cinematic.focus.z - fz) * cinematic.focus.weight;
      }
      zoomMul *= cinematic.zoom * shakeOut.zoom;
      const ikey = `${room.matchId}`;
      if (intro.current.key !== ikey && room.phase === 'COUNTDOWN') intro.current = { key: ikey, applied: 0 };
    }
    // Apply the intro azimuth as a delta so manual rotation is never fought.
    const introDelta = introWanted - intro.current.applied;
    if (Math.abs(introDelta) > 1e-4) {
      const offset = camera.position.clone().sub(c.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), introDelta);
      camera.position.copy(c.target).add(offset);
      intro.current.applied = introWanted;
    }
    // Victory Ceremony: the winner centred and close enough for the whole clip (incl. jumps / throne / sparks),
    // independent of board size and the player's zoom; portrait phones get the same framing. Reduced Motion:
    // slower, gentler moves and no auto-rotation.
    const cer = game ? currentCeremony() : null;
    const cerOn = !!cer?.active;
    c.autoRotate = autoRotate && !reducedMotion && !cerOn;
    const ease = cerOn && reducedMotion ? 1.6 : 4;
    // Brawls: look a little higher so the block sits below the brawl panel at the top of the screen.
    const brawlOn = game && !!room?.brawls.length && (room.phase === 'FINAL_COUNTDOWN' || room.phase === 'FINAL_DUEL' || room.phase === 'FINAL_RESULT');
    // P14.6: a crowded ring brawl (5+ on one block) is seen from higher up so the ring reads as a circle and the
    // fighters do not hide behind each other; the usual elevation comes back afterwards. Reduced Motion: no move.
    const myB = brawlOn ? (room!.brawls.find((b) => b.fighters.some((f) => f.id === st.playerId)) ?? (room!.brawls.length === 1 ? room!.brawls[0] : undefined)) : undefined;
    const crowdedRing = !!myB && myB.stage !== 'duel' && myB.fighters.filter((f) => !f.out).length >= 5;
    const wantPolar = crowdedRing && !reducedMotion ? 0.55 : polarHome.current;
    if (wantPolar !== null) {
      const off = camera.position.clone().sub(c.target);
      const sph = new THREE.Spherical().setFromVector3(off);
      if (crowdedRing && polarHome.current === null) polarHome.current = sph.phi;
      const d = wantPolar - sph.phi;
      if (Math.abs(d) > 0.002) {
        sph.phi += d * Math.min(1, dt * 3);
        camera.position.copy(c.target).add(off.setFromSpherical(sph));
      } else if (!crowdedRing) polarHome.current = null;
    }
    // In a match the board sits a little low on screen: the top-centre timer and banners then rarely cover its far corner.
    focus.current.set(fx, cerOn ? 0.95 : crowdedRing ? 1.25 : brawlOn ? 0.85 : game ? 0.85 : 0.5, fz);
    const delta = focus.current.clone().sub(c.target).multiplyScalar(Math.min(1, dt * ease));
    c.target.add(delta);
    camera.position.add(delta);
    // P14.5: closer ceremony framing (the winner ~40 % of the screen height, props still in frame) with a slow
    // dolly-in over the clip; Reduced Motion keeps a fixed framing.
    const dolly = cerOn && cer && !reducedMotion ? Math.min(1, cer.t / cer.ms) : 0;
    // A stage of several winners is framed so every one of them (and their props) stays in the picture.
    const stageN = cerOn ? castStage(useGame.getState().room, useGame.getState().room?.gridSize ?? 7)?.n ?? 0 : 0;
    const targetZoom = cerOn
      ? (stageN > 1 ? Math.min(view.height / 4.6, view.width / (stageN * 1.1 + 1.9)) : Math.min(view.height / 4.0, view.width / 3.0)) * (1 + 0.07 * dolly)
      : fit * userZoom.current * zoomMul;
    cam.zoom += (targetZoom - cam.zoom) * Math.min(1, dt * (cerOn && reducedMotion ? 2 : 6));
    cam.updateProjectionMatrix();
    c.update();
    const dir = c.target.clone().sub(camera.position);
    viewState.forward = { x: dir.x, z: dir.z };
    const w = window as unknown as { __bbZoom?: number; __bbZoomEffective?: number };
    w.__bbZoom = userZoom.current; // the player-controlled level (clamped 0.7–2.4)
    w.__bbZoomEffective = cam.zoom / fit; // incl. smoothing + cinematic push-in
  });

  return (
    <OrbitControls
      ref={controls}
      enablePan={false}
      enableZoom={false}
      enableDamping
      dampingFactor={0.12}
      minPolarAngle={0.45}
      maxPolarAngle={1.2}
      autoRotate={autoRotate && !reducedMotion}
      autoRotateSpeed={0.5}
      mouseButtons={{ LEFT: undefined as unknown as THREE.MOUSE, MIDDLE: undefined as unknown as THREE.MOUSE, RIGHT: THREE.MOUSE.ROTATE }}
      touches={{ ONE: undefined as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_ROTATE }}
    />
  );
}

/** Controlled screen shake requested by effects (moves the world, not the camera). */
const shakeOut = { x: 0, y: 0, z: 0, zoom: 1 };
function Shake({ children }: { children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    cameraFx.sample(Math.min(dt, 0.05), shakeOut);
    g.current?.position.set(shakeOut.x, shakeOut.y, shakeOut.z);
  });
  return <group ref={g}>{children}</group>;
}

/**
 * P14.13 Auto resolution: when the frame rate stays low the render resolution steps down (down to 60 % of the
 * preset's pixel ratio), and steps back up when there is headroom. Only the resolution changes — no shader
 * recompile, no effect / rule / visibility difference (Low never sees anything earlier, High loses nothing).
 */
function AutoResolution({ maxDpr }: { maxDpr: number }) {
  const setDpr = useThree((s) => s.setDpr);
  const on = useSettings((s) => s.autoResolution);
  const st = useRef({ scale: 1, low: 0, high: 0 });
  useEffect(() => {
    st.current = { scale: 1, low: 0, high: 0 };
    perf.resScale = 1;
    setDpr([1, maxDpr]);
  }, [maxDpr, on, setDpr]);
  useFrame((_, dtRaw) => {
    if (!on || !perf.fps) return;
    const dt = Math.min(dtRaw, 0.1);
    const s = st.current;
    if (perf.fps < 45) (s.low += dt), (s.high = 0);
    else if (perf.fps > 57) (s.high += dt), (s.low = 0);
    else s.low = s.high = 0;
    const base = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, maxDpr);
    if (s.low > 2.5 && s.scale > 0.6) {
      s.scale = Math.max(0.6, s.scale * 0.85);
      s.low = 0;
      setDpr(Math.max(0.5, base * s.scale));
    } else if (s.high > 8 && s.scale < 1) {
      s.scale = Math.min(1, s.scale * 1.12);
      s.high = 0;
      setDpr(s.scale >= 1 ? [1, maxDpr] : base * s.scale);
    }
    perf.resScale = +s.scale.toFixed(2);
  });
  return null;
}

function FpsProbe() {
  const gl = useThree((s) => s.gl);
  useFrame(() => {
    sampleFrame(gl);
    viewState.fps = perf.fps;
  });
  return null;
}

/** Winner celebration: confetti bursts + light around the winner (fewer with Reduced Motion). */
function VictoryFx({ size }: { size: number }) {
  const last = useRef(0);
  const count = useRef(0);
  const key = useRef('');
  useFrame(() => {
    const st = useGame.getState();
    const room = st.room;
    const go = room?.phase === 'GAME_OVER' ? room.gameOver : null;
    if (!room || !go || (!go.winnerId && !go.ceremony?.cast)) return;
    const k = `${room.matchId}`;
    if (key.current !== k) {
      key.current = k;
      count.current = 0;
      last.current = 0;
    }
    const reduced = useSettings.getState().reducedMotion;
    // Victories with their own props (crown, throne, fireworks, cannons, trophy, badge) get one welcome burst so the
    // generic confetti never drowns them (they used to look alike); the others keep the celebration bursts.
    const own = PROP_VICTORIES.has(go.ceremony?.victory ?? '');
    const max = reduced || own ? 1 : 6;
    const now = Date.now();
    if (count.current >= max || now - last.current < 700) return;
    const stage = castStage(room, size);
    const p = stage ? stage.center : room.players.find((q) => q.id === go.winnerId)?.position;
    if (!p) return;
    last.current = now;
    count.current++;
    const [x, , z] = cellToWorld(p, size);
    effectRuntime.manager?.confetti(x, z, ['#ff5d73', '#ffd23f', '#3ec7ff', '#4be37a', '#b46bff', '#ffffff'], !useSettings.getState().reducedFlashing);
  });
  return null;
}

function MenuContent({ shadows }: { shadows: boolean }) {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setIdx((i) => (i + 1) % MAP_IDS.length), 9000);
    return () => clearInterval(t);
  }, []);
  const mapId = MAP_IDS[idx];
  const size = 6;
  const holes = useMemo(() => [...layoutHoles(WORLDS[mapId].layout, size)], [mapId]);
  const spots: Cell[] = [
    [1, 1],
    [4, 2],
    [2, 4],
    [4, 4],
    [1, 3],
  ];
  const colors = ['#ff7a1a', '#3ec7ff', '#b46bff', '#4be37a', '#ffd23f'];
  return (
    <>
      <Environment mapId={mapId} shadows={shadows} extent={6} />
      <Board size={size} holes={holes} mapId={mapId} shadows={shadows} />
      {spots.map((c, i) => (
        <IdleCharacter key={i} color={colors[i]} position={cellToWorld(c, size)} dance shadows={shadows} />
      ))}
      <CameraRig framing={{ bounds: { minX: -0.5, maxX: size - 0.5, minY: -0.5, maxY: size - 0.5 }, size }} autoRotate />
    </>
  );
}

function LobbyCharacter({ player, position, shadows }: { player: PublicPlayer; position: [number, number, number]; shadows: boolean }) {
  const key = player.look?.join('|') ?? '';
  const look = useMemo(() => lookFromIds(player.look), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const emoteAt = useGame((s) => s.emotes[player.id] ?? 0);
  return <IdleCharacter color={player.color} look={look} position={position} dance={player.lobbyReady} shadows={shadows} emoteAt={emoteAt} />;
}

function LobbyContent({ shadows }: { shadows: boolean }) {
  const room = useGame((s) => s.room)!;
  const size = room.gridSize;
  const spots = useMemo(() => {
    const out: Cell[] = [];
    const hole = new Set(room.holes);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!hole.has(`${x},${y}`) && (x + y) % 2 === 0) out.push([x, y]);
    // Spread evenly.
    return out.filter((_, i) => i % Math.max(1, Math.floor(out.length / 10)) === 0);
  }, [room.holes, size]);
  return (
    <>
      <Environment mapId={room.mapId} shadows={shadows} extent={size} />
      <Board size={size} holes={room.holes} mapId={room.mapId} shadows={shadows} />
      {room.players.map((p, i) => (
        <LobbyCharacter key={p.id} player={p} position={cellToWorld(spots[i % spots.length], size)} shadows={shadows} />
      ))}
      <CameraRig framing={{ bounds: boundsOf(size, room.holes), size }} autoRotate />
    </>
  );
}

function GameContent({ shadows, particleScale, quality }: { shadows: boolean; particleScale: number; quality: Quality }) {
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const priv = useGame((s) => s.priv);
  const clickCell = useGame((s) => s.clickCell);
  const setHover = useGame((s) => s.setHover);
  const size = room.gridSize;
  const phase = room.phase;
  const d = room.destruction;
  const showCrumble = (phase === 'DANGER' || phase === 'COLLAPSE') && !!d;
  // Mouse/tap on blocks is ONLY for the destroyer's attack, and only while moving.
  const targeting = phase === 'MOVEMENT' && priv?.role === 'destroyer' && priv.round === room.round;
  // Block Brawl: frame only the brawl block(s) — my own, or all of them for spectators / players waiting elsewhere
  // (other, unreachable blocks may still exist).
  const myBr = room.phase.startsWith('FINAL_') ? room.brawls.find((b) => b.fighters.some((f) => f.id === playerId)) : undefined;
  const duelCells = room.phase.startsWith('FINAL_') ? (myBr ? [myBr.cell] : room.brawls.map((b) => b.cell)) : [];
  const duelKey = duelCells.map((c) => `${c[0]},${c[1]}`).join('|');
  // Brawl Royale: the arena around the brawl block is framed (3×3 island).
  const arena = (brawlArenaScale(room.matchMode, myBr?.fighters.length ?? room.brawls[0]?.fighters.length ?? 2) - 1) / 2;
  const framing = useMemo(
    () => ({
      bounds: duelCells.length
        ? {
            minX: Math.min(...duelCells.map((c) => c[0])) - arena,
            maxX: Math.max(...duelCells.map((c) => c[0])) + arena,
            minY: Math.min(...duelCells.map((c) => c[1])) - arena,
            maxY: Math.max(...duelCells.map((c) => c[1])) + arena,
          }
        : boundsOf(size, room.holes),
      size,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [size, room.holes, duelKey, arena],
  );

  const visible = room.players.filter((p) => {
    if (!p.inMatch || !p.position) return false;
    // Secret movement + freeze: other players are not rendered at all (no model, shadow, name or sound).
    if (phase === 'MOVEMENT' || phase === 'FREEZE') return p.id === playerId && p.alive;
    if (p.alive) return true;
    // A team / podium ceremony puts its cast on the stage, eliminated members included.
    if (phase === 'GAME_OVER' && room.gameOver?.ceremony?.cast?.some((c) => c.id === p.id)) return true;
    // Block Brawl: fighters who are out stay drawn while being pushed off and falling (the fall hides them).
    if (phase.startsWith('FINAL_') && room.brawls.some((b) => b.fighters.some((f) => f.id === p.id))) return true;
    // Eliminated players are only drawn while they fall.
    return phase === 'COLLAPSE' && d?.eliminated.includes(p.id);
  });

  return (
    <>
      <Environment mapId={room.mapId} shadows={shadows} extent={size} particleScale={particleScale} />
      <Shake>
        <Board
          size={size}
          holes={room.holes}
          mapId={room.mapId}
          shadows={shadows}
          crumbling={showCrumble ? d!.targets : NONE}
          shrinking={showCrumble ? d!.shrink : NONE}
          onCellClick={targeting ? clickCell : undefined}
          onCellHover={targeting ? setHover : undefined}
        />
        <DestructionEffects quality={quality} shadows={shadows} mapId={room.mapId} />
        <PersonalEffects quality={quality} shadows={shadows} />
        {visible.map((p) => (
          <PlayerAvatar key={p.id} player={p} size={size} isMe={p.id === playerId} shadows={shadows} />
        ))}
        <TargetOverlay size={size} />
        <VictoryFx size={size} />
        <Podium size={size} />
        <AttackGroups size={size} />
        <RepairTargets size={size} />
      </Shake>
      <CameraRig framing={framing} autoRotate={phase === 'GAME_OVER'} game />
    </>
  );
}

export function GameScene({ mode }: { mode: SceneMode }) {
  // Only the graphics fields: volume sliders etc. must not re-render the whole 3D tree.
  const s = useSettings(useShallow((st) => ({ quality: st.quality, shadows: st.shadows, particles: st.particles })));
  const g = graphics(s);
  const t = useT();
  // P14.14: a lost WebGL context (driver reset, mobile tab eviction) or a render error in the 3D tree no longer
  // leaves a black page: the scene is rebuilt (new renderer + resources) while the DOM UI and the network
  // connection keep running; both are recorded (diag).
  const [epoch, setEpoch] = useState(0);
  const [lost, setLost] = useState(false);
  return (
    <>
      <ErrorBoundary
        name="3D scene"
        fallback={(retry) => (
          <div className="scene-fallback" data-testid="scene-error">
            <p>{t.sceneError}</p>
            <button
              className="btn btn-blue"
              onClick={() => {
                setEpoch((n) => n + 1);
                retry();
              }}
            >
              {t.sceneRetry}
            </button>
          </div>
        )}
      >
        <Canvas
          className="scene"
          shadows={g.shadows}
          dpr={[1, g.dpr]}
          gl={{ antialias: g.antialias, powerPreference: 'high-performance' }}
          flat={false}
          key={`${g.antialias}-${epoch}`}
          onCreated={({ gl }) => {
            const c = gl.domElement;
            c.addEventListener('webglcontextlost', (e) => {
              e.preventDefault(); // allow the browser to restore it
              // A canvas we replaced ourselves (restore / retry / antialias change) loses its context on purpose
              // when its renderer is disposed: only a canvas still on the page is a real loss.
              setTimeout(() => {
                if (!c.isConnected) return;
                reportError('webgl', 'context lost', { level: 'warn' });
                setLost(true);
              }, 50);
            });
            c.addEventListener('webglcontextrestored', () => {
              setLost(false);
              setEpoch((n) => n + 1); // rebuild every GPU resource on a fresh renderer
            });
          }}
        >
          <OrthographicCamera makeDefault near={0.1} far={200} zoom={40} position={[10, 20, 17]} />
          <FpsProbe />
          <AutoResolution maxDpr={g.dpr} />
          <Suspense fallback={null}>
            {mode === 'menu' && <MenuContent shadows={g.shadows} />}
            {mode === 'studio' && <StudioContent shadows={g.shadows} />}
            {mode === 'lobby' && <LobbyContent shadows={g.shadows} />}
            {mode === 'game' && <GameContent shadows={g.shadows} particleScale={g.particleScale} quality={s.quality} />}
          </Suspense>
        </Canvas>
      </ErrorBoundary>
      {lost && (
        <div className="scene-lost" data-testid="scene-lost">
          {t.sceneLost}
        </div>
      )}
    </>
  );
}

export const worldName = (id: MapId, lang: 'tr' | 'en') => WORLDS[id].name[lang];
