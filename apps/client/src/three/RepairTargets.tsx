/** P15.8 Repair Token aim: clickable outlines on the destroyed blocks next to me (observation phase only). */
import { useMemo, useRef, useEffect } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { cellToWorld } from './coords';
import { activatePower, repairAim } from '../ui/modes/PowerSlot';
import { useGame } from '../store/game';

const MAX = 8;

export function RepairTargets({ size }: { size: number }) {
  const group = useRef<THREE.Group>(null);
  const { frame, pick, mat, pickMat } = useMemo(
    () => ({
      frame: new THREE.RingGeometry(0.5, 0.62, 4, 1).rotateZ(Math.PI / 4).rotateX(-Math.PI / 2),
      pick: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      mat: new THREE.MeshBasicMaterial({ color: '#ff3b4f', transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }),
      pickMat: new THREE.MeshBasicMaterial({ color: '#ff3b4f', transparent: true, opacity: 0.12, depthWrite: false }),
    }),
    [],
  );
  useEffect(
    () => () => {
      frame.dispose();
      pick.dispose();
      mat.dispose();
      pickMat.dispose();
    },
    [frame, pick, mat, pickMat],
  );
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const on = repairAim.on && useGame.getState().room?.phase === 'ROLE_ASSIGNMENT';
    if (!on && repairAim.on && useGame.getState().room?.phase !== 'ROLE_ASSIGNMENT') repairAim.on = false;
    g.children.forEach((child, i) => {
      const c = repairAim.cells[i];
      child.visible = on && !!c;
      if (c) {
        const [x, , z] = cellToWorld(c, size);
        child.position.set(x, 0.02, z);
        child.userData.cell = c;
      }
    });
    mat.opacity = 0.6 + 0.35 * Math.sin(performance.now() / 120);
  });
  return (
    <group ref={group}>
      {Array.from({ length: MAX }, (_, i) => (
        <group key={i} visible={false}>
          <mesh geometry={frame} material={mat} renderOrder={3} />
          <mesh
            geometry={pick}
            material={pickMat}
            onPointerDown={(e) => {
              const c = (e.object.parent?.userData.cell ?? null) as [number, number] | null;
              if (!c || !repairAim.on) return;
              e.stopPropagation();
              void activatePower(c);
            }}
          />
        </group>
      ))}
    </group>
  );
}
