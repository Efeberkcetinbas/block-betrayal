import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { attackCells, resolveAttack, type Cell } from '@bb/shared';
import { useGame } from '../store/game';
import { cellToWorld } from './coords';

const quad = new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2);
const frame = new THREE.RingGeometry(0.5, 0.6, 4, 1).rotateZ(Math.PI / 4).rotateX(-Math.PI / 2);
const beamGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6);
const previewMat = new THREE.MeshBasicMaterial({ color: '#ff6060', transparent: true, opacity: 0.35, depthWrite: false });
const invalidMat = new THREE.MeshBasicMaterial({ color: '#9a9aa8', transparent: true, opacity: 0.35, depthWrite: false });
const targetMat = new THREE.MeshBasicMaterial({ color: '#ff2d2d', transparent: true, opacity: 0.6, depthWrite: false });
const frameMat = new THREE.MeshBasicMaterial({ color: '#ff5050', transparent: true, opacity: 0.95, depthWrite: false });
const beamMat = new THREE.MeshBasicMaterial({ color: '#ff3030', transparent: true, opacity: 0.35, depthWrite: false });
const shrinkMat = new THREE.MeshBasicMaterial({ color: '#ff9a1a', transparent: true, opacity: 0.4, depthWrite: false });

/**
 * Destroyer-only attack preview + placed target (from the destroyer's OWN private state —
 * nobody else ever receives it), and the public sudden-death shrink warning for everyone.
 */
export function TargetOverlay({ size }: { size: number }) {
  const room = useGame((s) => s.room);
  const priv = useGame((s) => s.priv);
  const draftTarget = useGame((s) => s.draftTarget);
  const hover = useGame((s) => s.hoverCell);
  const aimRotation = useGame((s) => s.aimRotation);
  if (!room) return null;
  const phase = room.phase;
  const showShrink = room.shrink.length > 0 && ['ROLE_ASSIGNMENT', 'MOVEMENT', 'FREEZE', 'REVEAL'].includes(phase);
  const destroyer = priv?.role === 'destroyer' && priv.round === room.round && priv.attackType;
  const board = { size: room.gridSize, holes: new Set(room.holes) };

  let placed: Cell[] = [];
  let preview: { cells: Cell[]; valid: boolean } | null = null;
  if (destroyer && (phase === 'MOVEMENT' || phase === 'FREEZE' || phase === 'REVEAL')) {
    const t = phase === 'MOVEMENT' ? draftTarget : priv.target;
    if (t) {
      const r = resolveAttack(priv.attackType!, t.anchor, t.rotation, board);
      placed = r.ok ? r.cells : [];
    }
    if (phase === 'MOVEMENT' && hover) {
      const r = resolveAttack(priv.attackType!, hover, aimRotation, board);
      preview = r.ok ? { cells: r.cells, valid: true } : { cells: attackCells(priv.attackType!, hover, aimRotation).filter(([x, y]) => x >= 0 && y >= 0 && x < size && y < size), valid: false };
    }
  }

  return (
    <group>
      {showShrink && room.shrink.map((c) => <ShrinkMarker key={`sh${c[0]},${c[1]}`} cell={c} size={size} />)}
      {placed.map((c) => (
        <TargetMarker key={`t${c[0]},${c[1]}`} cell={c} size={size} />
      ))}
      {preview &&
        preview.cells.map((c) => {
          const [x, , z] = cellToWorld(c, size);
          return <mesh key={`p${c[0]},${c[1]}`} geometry={quad} material={preview!.valid ? previewMat : invalidMat} position={[x, 0.03, z]} />;
        })}
    </group>
  );
}

function ShrinkMarker({ cell, size }: { cell: Cell; size: number }) {
  const [x, , z] = cellToWorld(cell, size);
  useFrame(() => {
    shrinkMat.opacity = 0.25 + (Math.sin(Date.now() / 160) > 0 ? 0.3 : 0);
  });
  return <mesh geometry={quad} material={shrinkMat} position={[x, 0.02, z]} />;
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
      <mesh geometry={quad} material={targetMat} position={[0, 0.025, 0]} />
      <group ref={ref} position={[0, 0.04, 0]}>
        <mesh geometry={frame} material={frameMat} />
      </group>
      <mesh geometry={beamGeo} material={beamMat} position={[0, 1.2, 0]} />
    </group>
  );
}
