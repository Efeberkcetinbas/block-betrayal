import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import { finalCell, parseKey, reachable, type Cell } from '@bb/shared';
import { useGame } from '../store/game';
import { CharacterModel } from './Characters';
import { cellToWorld } from './coords';

const quad = new THREE.PlaneGeometry(0.86, 0.86).rotateX(-Math.PI / 2);
const smallQuad = new THREE.PlaneGeometry(0.34, 0.34).rotateX(-Math.PI / 2);
const frame = new THREE.RingGeometry(0.5, 0.6, 4, 1).rotateZ(Math.PI / 4).rotateX(-Math.PI / 2);
const reachMat = new THREE.MeshBasicMaterial({ color: '#bfeaff', transparent: true, opacity: 0.28, depthWrite: false });
const hoverMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false });
const targetMat = new THREE.MeshBasicMaterial({ color: '#ff2d2d', transparent: true, opacity: 0.6, depthWrite: false });
const targetFrameMat = new THREE.MeshBasicMaterial({ color: '#ff5050', transparent: true, opacity: 0.95, depthWrite: false });

export function PlanOverlay({ size, hover }: { size: number; hover: Cell | null }) {
  const room = useGame((s) => s.room);
  const priv = useGame((s) => s.priv);
  const playerId = useGame((s) => s.playerId);
  const draftPath = useGame((s) => s.draftPath);
  const draftTargets = useGame((s) => s.draftTargets);
  const targetMode = useGame((s) => s.targetMode);
  const me = room?.players.find((p) => p.id === playerId);
  const phase = room?.phase;
  const show = !!room && !!priv && priv.role !== null && me?.alive && (phase === 'PLANNING' || phase === 'LOCKED' || phase === 'ROLE_ASSIGNMENT');
  const editable = phase === 'PLANNING' && !!priv && !priv.locked;
  const start = me?.position ?? null;
  const path = priv?.locked ? priv.path : draftPath;
  const targets = priv?.role === 'destroyer' ? (priv.locked ? priv.targets : draftTargets) : [];

  const reach = useMemo(() => {
    if (!room || !start || !editable || targetMode) return [];
    const board = { size: room.gridSize, holes: new Set(room.holes) };
    const end = finalCell(start, path);
    const left = room.settings.maxMoves - path.length;
    return [...reachable(end, board, left).keys()].map(parseKey).filter((c) => !(c[0] === end[0] && c[1] === end[1]));
  }, [room, start, path, editable, targetMode]);

  if (!show || !start || !me) return null;
  const pts = [start, ...path].map((c) => {
    const [x, , z] = cellToWorld(c, size);
    return new THREE.Vector3(x, 0.08, z);
  });
  const end = finalCell(start, path);
  const [ex, , ez] = cellToWorld(end, size);

  return (
    <group>
      {reach.map((c) => {
        const [x, , z] = cellToWorld(c, size);
        return <mesh key={`r${c[0]},${c[1]}`} geometry={quad} material={reachMat} position={[x, 0.012, z]} />;
      })}
      {pts.length > 1 && <Line points={pts} color={me.color} lineWidth={5} transparent opacity={0.95} />}
      {path.map((c, i) => {
        const [x, , z] = cellToWorld(c, size);
        return (
          <mesh key={`p${i}`} geometry={smallQuad} position={[x, 0.07, z]}>
            <meshBasicMaterial color={me.color} transparent opacity={0.85} depthWrite={false} />
          </mesh>
        );
      })}
      {path.length > 0 && (
        <group position={[ex, 0, ez]}>
          <CharacterModel color={me.color} ghost />
        </group>
      )}
      {targets.map((t) => (
        <TargetMarker key={`t${t[0]},${t[1]}`} cell={t} size={size} />
      ))}
      {editable && hover && <HoverMarker cell={hover} size={size} danger={targetMode} />}
    </group>
  );
}

function HoverMarker({ cell, size, danger }: { cell: Cell; size: number; danger: boolean }) {
  const [x, , z] = cellToWorld(cell, size);
  return <mesh geometry={frame} material={danger ? targetFrameMat : hoverMat} position={[x, 0.03, z]} />;
}

/** Red target marker — rendered ONLY on the destroyer's own client (from private state). */
function TargetMarker({ cell, size }: { cell: Cell; size: number }) {
  const ref = useRef<THREE.Group>(null);
  const [x, , z] = cellToWorld(cell, size);
  useFrame(() => {
    const t = Date.now() / 1000;
    targetMat.opacity = 0.45 + Math.sin(t * 6) * 0.2;
    if (ref.current) ref.current.rotation.y = t * 1.5;
  });
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={quad} material={targetMat} position={[0, 0.02, 0]} />
      <group ref={ref} position={[0, 0.04, 0]}>
        <mesh geometry={frame} material={targetFrameMat} />
      </group>
      <mesh position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.04, 0.04, 2.4, 6]} />
        <meshBasicMaterial color="#ff3030" transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </group>
  );
}
