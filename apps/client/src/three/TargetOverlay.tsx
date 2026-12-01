import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Cell } from '@bb/shared';
import { useGame } from '../store/game';
import { cellToWorld } from './coords';

const quad = new THREE.PlaneGeometry(0.86, 0.86).rotateX(-Math.PI / 2);
const frame = new THREE.RingGeometry(0.5, 0.6, 4, 1).rotateZ(Math.PI / 4).rotateX(-Math.PI / 2);
const hoverMat = new THREE.MeshBasicMaterial({ color: '#ff8080', transparent: true, opacity: 0.7, depthWrite: false });
const targetMat = new THREE.MeshBasicMaterial({ color: '#ff2d2d', transparent: true, opacity: 0.6, depthWrite: false });
const targetFrameMat = new THREE.MeshBasicMaterial({ color: '#ff5050', transparent: true, opacity: 0.95, depthWrite: false });

/**
 * The destroyer's red target marker. Rendered ONLY from the destroyer's own private state:
 * other clients never receive the target before the destruction phase.
 */
export function TargetOverlay({ size, hover }: { size: number; hover: Cell | null }) {
  const room = useGame((s) => s.room);
  const priv = useGame((s) => s.priv);
  const draftTargets = useGame((s) => s.draftTargets);
  if (!room || priv?.role !== 'destroyer' || priv.round !== room.round) return null;
  if (room.phase !== 'MOVEMENT' && room.phase !== 'REVEAL') return null;
  const targets = room.phase === 'MOVEMENT' ? draftTargets : priv.targets;
  return (
    <group>
      {targets.map((t) => (
        <TargetMarker key={`t${t[0]},${t[1]}`} cell={t} size={size} />
      ))}
      {room.phase === 'MOVEMENT' && hover && <HoverMarker cell={hover} size={size} />}
    </group>
  );
}

function HoverMarker({ cell, size }: { cell: Cell; size: number }) {
  const [x, , z] = cellToWorld(cell, size);
  return <mesh geometry={frame} material={hoverMat} position={[x, 0.03, z]} />;
}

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
