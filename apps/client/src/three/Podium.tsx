/**
 * P15.10 Championship podium (tournament finale): three stepped blocks — gold, silver, bronze — with a trophy in
 * front of each, under the cast placed by castStage(). Procedural geometry, shown only during the podium ceremony.
 */
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGame } from "../store/game";
import { castStage } from "./modeVisuals";
import { cellToWorld } from "./coords";
import { currentCeremony } from "../game/ceremony";

const METALS = [
  { color: "#ffd23f", emissive: "#5a3c00" },
  { color: "#d7dde8", emissive: "#2a3040" },
  { color: "#d58a4a", emissive: "#3a1c06" },
];

export function Podium({ size }: { size: number }) {
  const group = useRef<THREE.Group>(null);
  const parts = useMemo(() => {
    const mats = METALS.map(
      (m) =>
        new THREE.MeshStandardMaterial({
          color: m.color,
          emissive: m.emissive,
          metalness: 0.75,
          roughness: 0.3,
        }),
    );
    const base = new THREE.MeshStandardMaterial({
      color: "#2a2460",
      roughness: 0.8,
    });
    const box = new THREE.BoxGeometry(0.92, 1, 0.92);
    const band = new THREE.BoxGeometry(0.94, 0.07, 0.94);
    // Trophy: base, stem, cup, two handles.
    const cup = new THREE.CylinderGeometry(0.11, 0.06, 0.16, 16);
    const stem = new THREE.CylinderGeometry(0.025, 0.03, 0.1, 10);
    const foot = new THREE.BoxGeometry(0.14, 0.04, 0.14);
    const handle = new THREE.TorusGeometry(0.05, 0.012, 6, 12, Math.PI);
    return { mats, base, box, band, cup, stem, foot, handle };
  }, []);
  // GPU resources are released with the scene (P14 leak rule).
  useEffect(
    () => () => {
      for (const m of [...parts.mats, parts.base]) m.dispose();
      for (const g of [
        parts.box,
        parts.band,
        parts.cup,
        parts.stem,
        parts.foot,
        parts.handle,
      ])
        g.dispose();
    },
    [parts],
  );
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const room = useGame.getState().room;
    const stage = castStage(room, size);
    const c = currentCeremony();
    const on = !!stage && stage.kind === "podium" && !!c?.active;
    g.visible = on;
    if (!on || !stage) return;
    for (const child of g.children) {
      const slot = child.userData.slot as number;
      const entry = [...stage.slots.values()].find((s) => s.slot === slot);
      child.visible = !!entry;
      if (!entry) continue;
      const [x, , z] = cellToWorld([entry.x, entry.y], size);
      child.position.set(x, 0, z);
      child.rotation.y = Math.atan2(stage.right.x, stage.right.y) - Math.PI / 2;
      child.scale.set(1, 1, 1);
      const pillar = child.children[0] as THREE.Mesh;
      pillar.scale.y = Math.max(0.05, entry.lift);
      pillar.position.y = entry.lift / 2;
      (child.children[1] as THREE.Mesh).position.y = entry.lift;
      const trophy = child.children[2] as THREE.Group;
      trophy.position.set(0, entry.lift, 0.36);
      trophy.rotation.y = (performance.now() / 1000) * 0.8;
    }
  });
  return (
    <group ref={group} visible={false}>
      {[0, 1, 2].map((slot) => (
        <group key={slot} userData={{ slot }}>
          <mesh geometry={parts.box} material={parts.base} />
          <mesh geometry={parts.band} material={parts.mats[slot]} />
          <group>
            <mesh
              geometry={parts.foot}
              material={parts.mats[slot]}
              position={[0, 0.02, 0]}
            />
            <mesh
              geometry={parts.stem}
              material={parts.mats[slot]}
              position={[0, 0.09, 0]}
            />
            <mesh
              geometry={parts.cup}
              material={parts.mats[slot]}
              position={[0, 0.22, 0]}
            />
            <mesh
              geometry={parts.handle}
              material={parts.mats[slot]}
              position={[-0.11, 0.24, 0]}
              rotation={[0, 0, Math.PI / 2]}
            />
            <mesh
              geometry={parts.handle}
              material={parts.mats[slot]}
              position={[0.11, 0.24, 0]}
              rotation={[0, 0, -Math.PI / 2]}
            />
          </group>
        </group>
      ))}
    </group>
  );
}
