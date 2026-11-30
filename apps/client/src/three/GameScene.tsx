import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { MAP_IDS, layoutHoles, WORLDS, type Cell, type MapId } from '@bb/shared';
import { useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { Board } from './Board';
import { IdleCharacter, LastSeenMarker, PlayerAvatar } from './Characters';
import { cellToWorld, viewState } from './coords';
import { Environment } from './Environment';
import { PlanOverlay } from './PlanOverlay';

export type SceneMode = 'menu' | 'lobby' | 'game';

const BASE_AZIMUTH = Math.PI / 6; // slightly off-diagonal so "up" maps clearly to one grid axis
const ELEVATION = 0.92; // polar angle from the vertical axis
const RADIUS = 30;

function CameraRig({ size, autoRotate }: { size: number; autoRotate: boolean }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera, size: view } = useThree();
  const targetAz = useRef<number | null>(null);
  const lastReq = useRef(viewState.rotateRequest);
  const fit = useMemo(() => {
    const span = size * 1.42 + 2.2;
    const w = view.width;
    const h = view.height;
    return Math.max(14, Math.min(w / span, (h * 0.98) / span));
  }, [size, view.width, view.height]);

  useEffect(() => {
    const cam = camera as THREE.OrthographicCamera;
    cam.position.set(Math.sin(BASE_AZIMUTH) * RADIUS * Math.sin(ELEVATION), Math.cos(ELEVATION) * RADIUS, Math.cos(BASE_AZIMUTH) * RADIUS * Math.sin(ELEVATION));
    cam.lookAt(0, 0.5, 0);
    controls.current?.target.set(0, 0.5, 0);
    controls.current?.update();
  }, [camera]);

  useEffect(() => {
    const cam = camera as THREE.OrthographicCamera;
    cam.zoom = fit;
    cam.updateProjectionMatrix();
  }, [camera, fit]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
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
        const step = diff * Math.min(1, dt * 9);
        const offset = camera.position.clone().sub(c.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), step);
        camera.position.copy(c.target).add(offset);
        c.update();
      }
    }
    const dir = c.target.clone().sub(camera.position);
    viewState.forward = { x: dir.x, z: dir.z };
  });

  return (
    <OrbitControls
      ref={controls}
      enablePan={false}
      enableDamping
      dampingFactor={0.12}
      minPolarAngle={0.45}
      maxPolarAngle={1.2}
      minZoom={fit * 0.6}
      maxZoom={fit * 2.6}
      autoRotate={autoRotate}
      autoRotateSpeed={0.5}
      mouseButtons={{ LEFT: undefined as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }}
      touches={{ ONE: undefined as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_ROTATE }}
    />
  );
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
      <CameraRig size={size + 1} autoRotate />
    </>
  );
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
        <IdleCharacter key={p.id} color={p.color} position={cellToWorld(spots[i % spots.length], size)} dance={p.lobbyReady} shadows={shadows} />
      ))}
      <CameraRig size={size} autoRotate />
    </>
  );
}

function GameContent({ shadows }: { shadows: boolean }) {
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const phaseStartLocal = useGame((s) => s.phaseStartLocal);
  const clickCell = useGame((s) => s.clickCell);
  const [hover, setHover] = useState<Cell | null>(null);
  const size = room.gridSize;
  const phase = room.phase;
  const hideOthers = phase === 'ROLE_ASSIGNMENT' || phase === 'PLANNING' || phase === 'LOCKED';
  const crumbling = phase === 'DESTRUCTION' && room.destruction ? room.destruction.targets : [];
  const me = room.players.find((p) => p.id === playerId);
  const spectating = !me || !me.inMatch || !me.alive;

  const visible = room.players.filter((p) => {
    if (!p.inMatch || !p.position) return false;
    if (p.alive) return !hideOthers || p.id === playerId;
    // Eliminated players are only drawn while they fall.
    return phase === 'DESTRUCTION' && room.destruction?.eliminated.includes(p.id);
  });
  const lastSeen = hideOthers ? room.players.filter((p) => p.inMatch && p.alive && p.id !== playerId) : [];

  return (
    <>
      <Environment mapId={room.mapId} shadows={shadows} extent={size} />
      <Board
        size={size}
        holes={room.holes}
        mapId={room.mapId}
        shadows={shadows}
        crumbling={crumbling}
        crumbleStart={phaseStartLocal}
        onCellClick={spectating ? undefined : clickCell}
        onCellHover={spectating ? undefined : setHover}
      />
      {visible.map((p) => (
        <PlayerAvatar key={`${p.id}-${room.matchId}`} player={p} size={size} isMe={p.id === playerId} shadows={shadows} />
      ))}
      {lastSeen.map((p) => (
        <LastSeenMarker key={`ls-${p.id}`} player={p} size={size} />
      ))}
      <PlanOverlay size={size} hover={hover} />
      <CameraRig size={size} autoRotate={phase === 'GAME_OVER'} />
    </>
  );
}

export function GameScene({ mode }: { mode: SceneMode }) {
  const quality = useSettings((s) => s.quality);
  const shadows = quality === 'high';
  return (
    <Canvas
      className="scene"
      shadows={shadows}
      dpr={quality === 'high' ? [1, 2] : [1, 1.25]}
      gl={{ antialias: quality === 'high', powerPreference: 'high-performance' }}
      flat={false}
    >
      <OrthographicCamera makeDefault near={0.1} far={200} zoom={40} position={[10, 20, 17]} />
      <Suspense fallback={null}>
        {mode === 'menu' && <MenuContent shadows={shadows} />}
        {mode === 'lobby' && <LobbyContent shadows={shadows} />}
        {mode === 'game' && <GameContent shadows={shadows} />}
      </Suspense>
    </Canvas>
  );
}

export const worldName = (id: MapId, lang: 'tr' | 'en') => WORLDS[id].name[lang];
