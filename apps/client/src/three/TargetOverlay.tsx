import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { pickPlacement, type Cell } from '@bb/shared';
import { useGame } from '../store/game';
import { cellToWorld } from './coords';

// Shared geometry/materials (module-level: created once, reused every round).
const quad = new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2);
const frameGeo = new THREE.RingGeometry(0.47, 0.53, 4, 1).rotateZ(Math.PI / 4).rotateX(-Math.PI / 2);
const bigFrame = new THREE.RingGeometry(0.52, 0.6, 4, 1).rotateZ(Math.PI / 4).rotateX(-Math.PI / 2);
const xBar = new THREE.PlaneGeometry(0.62, 0.08).rotateX(-Math.PI / 2);
const beamGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6);
const mk = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false });
const previewMat = mk('#ff2a2a', 0.48);
const previewEdge = mk('#ff5a5a', 0.95);
const invalidMat = mk('#8a8a98', 0.3);
const invalidEdge = mk('#c9c9d6', 0.8);
const xMat = mk('#e0e0ea', 0.85);
const targetMat = mk('#ff2d2d', 0.6);
const frameMat = mk('#ff5050', 0.95);
const beamMat = mk('#ff3030', 0.35);
const shrinkMat = mk('#ff9a1a', 0.4);

/**
 * Destroyer-only attack preview + placed target (from the destroyer's OWN private state — nobody
 * else ever receives it), and the public sudden-death shrink warning for everyone.
 */
export function TargetOverlay({ size }: { size: number }) {
  const room = useGame((s) => s.room);
  const priv = useGame((s) => s.priv);
  const draftTarget = useGame((s) => s.draftTarget);
  const hover = useGame((s) => s.hoverCell);
  const aimCycle = useGame((s) => s.aimCycle);
  const hoverPoint = useGame((s) => s.hoverPoint);
  const confirmAt = useGame((s) => s.targetConfirmAt);
  useGame((s) => s.aimCount);
  const aimN = useGame.getState().aimN();
  if (!room) return null;
  const phase = room.phase;
  const showShrink = room.shrink.length > 0 && ['ROLE_ASSIGNMENT', 'MOVEMENT', 'FREEZE', 'REVEAL'].includes(phase);
  const destroyer = priv?.role === 'destroyer' && priv.round === room.round && priv.attackType;
  const board = { size: room.gridSize, holes: new Set(room.holes) };

  let placed: Cell[] = [];
  let preview: { cells: Cell[]; valid: boolean } | null = null;
  if (destroyer && (phase === 'MOVEMENT' || phase === 'FREEZE' || phase === 'REVEAL')) {
    // Exactly the blocks that will be destroyed: the draft while moving (sent as-is), then the server's set.
    const t = phase === 'MOVEMENT' ? draftTarget : priv.target;
    if (t) placed = t.cells.filter(([x, y]) => !board.holes.has(`${x},${y}`));
    if (phase === 'MOVEMENT' && hover && !board.holes.has(`${hover[0]},${hover[1]}`)) {
      // Exactly what a click would place (shared pickPlacement, same validation as the server).
      const pick = pickPlacement(priv.attackType!, hover, hoverPoint, board, aimCycle, aimN);
      preview = pick ? { cells: pick.cells, valid: true } : { cells: [hover], valid: false };
    }
  }
  const placedKey = placed.map((c) => c.join(',')).join('|');
  const previewKey = preview ? `${preview.valid}:${preview.cells.map((c) => c.join(',')).join('|')}` : '';

  return (
    <group>
      {showShrink && room.shrink.map((c) => <ShrinkMarker key={`sh${c[0]},${c[1]}`} cell={c} size={size} />)}
      {placed.length > 0 && <PlacedTarget key={placedKey} cells={placed} size={size} confirmAt={confirmAt} />}
      {preview && <Preview key={previewKey} cells={preview.cells} valid={preview.valid} size={size} hidden={previewKey.endsWith(placedKey) && !!placedKey && preview.valid} />}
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

/** Hover preview: soft pop-in + bob, bright border; grey with an X when the placement is invalid. */
function Preview({ cells, valid, size, hidden }: { cells: Cell[]; valid: boolean; size: number; hidden: boolean }) {
  const g = useRef<THREE.Group>(null);
  const born = useRef(Date.now());
  useFrame(() => {
    if (!g.current) return;
    const k = Math.min(1, (Date.now() - born.current) / 120);
    const pop = 0.85 + 0.15 * (1 - Math.pow(1 - k, 3));
    g.current.children.forEach((c) => c.scale.setScalar(pop));
    g.current.position.y = 0.03 + Math.sin(Date.now() / 180) * 0.012;
    g.current.visible = !hidden;
  });
  return (
    <group ref={g}>
      {cells.map((c) => {
        const [x, , z] = cellToWorld(c, size);
        return (
          <group key={`${c[0]},${c[1]}`} position={[x, 0, z]}>
            <mesh geometry={quad} material={valid ? previewMat : invalidMat} />
            <mesh geometry={frameGeo} material={valid ? previewEdge : invalidEdge} position={[0, 0.004, 0]} />
            {!valid && (
              <>
                <mesh geometry={xBar} material={xMat} rotation={[0, Math.PI / 4, 0]} position={[0, 0.006, 0]} />
                <mesh geometry={xBar} material={xMat} rotation={[0, -Math.PI / 4, 0]} position={[0, 0.006, 0]} />
              </>
            )}
          </group>
        );
      })}
    </group>
  );
}

/** Placed attack: confirm pop, pulsing fill, rotating animated border, a beam per cell. */
function PlacedTarget({ cells, size, confirmAt }: { cells: Cell[]; size: number; confirmAt: number }) {
  const g = useRef<THREE.Group>(null);
  const frames = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(() => {
    const now = Date.now();
    const t = now / 1000;
    targetMat.opacity = 0.45 + Math.sin(t * 6) * 0.18;
    const k = Math.min(1, (now - confirmAt) / 260);
    const pop = 1 + 0.35 * (1 - k) * (1 - k);
    if (g.current) g.current.children.forEach((c) => c.scale.setScalar(pop));
    frames.current.forEach((f, i) => {
      if (f) f.rotation.y = t * 1.5 + i * 0.4;
    });
  });
  return (
    <group ref={g}>
      {cells.map((c, i) => {
        const [x, , z] = cellToWorld(c, size);
        return (
          <group key={`${c[0]},${c[1]}`} position={[x, 0, z]}>
            <mesh geometry={quad} material={targetMat} position={[0, 0.025, 0]} />
            <mesh ref={(el) => (frames.current[i] = el)} geometry={bigFrame} material={frameMat} position={[0, 0.04, 0]} />
            <mesh geometry={beamGeo} material={beamMat} position={[0, 1.2, 0]} />
          </group>
        );
      })}
    </group>
  );
}
