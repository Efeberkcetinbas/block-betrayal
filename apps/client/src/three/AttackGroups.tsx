/**
 * P15: several attacks in one round — each attack area gets its own outline colour during DANGER and the break, so
 * the reveal reads as "three separate strikes". The colours say nothing about who attacked (the server shuffles
 * the groups; there is no owner in the data).
 */
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGame } from "../store/game";
import { useSettings } from "../store/settings";
import { cellToWorld } from "./coords";
import { GROUP_COLORS } from "./modeVisuals";

const MAX = 24;

export function AttackGroups({ size }: { size: number }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const { geo, mat } = useMemo(() => {
    // A square frame: a 4-segment ring turned 45°.
    const geo = new THREE.RingGeometry(0.56, 0.66, 4, 1)
      .rotateZ(Math.PI / 4)
      .rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      opacity: 0.95,
    });
    return { geo, mat };
  }, []);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  const color = useMemo(() => new THREE.Color(), []);
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  useFrame(() => {
    const im = mesh.current;
    if (!im) return;
    const room = useGame.getState().room;
    const groups = room?.destruction?.groups;
    const on =
      !!groups &&
      groups.length > 1 &&
      (room!.phase === "DANGER" || room!.phase === "COLLAPSE");
    if (!on) {
      im.count = 0;
      return;
    }
    const pulse = useSettings.getState().reducedFlashing
      ? 1
      : 0.85 + 0.15 * Math.sin(performance.now() / 90);
    let i = 0;
    groups!.forEach((g, gi) => {
      color.set(GROUP_COLORS[gi % GROUP_COLORS.length]).multiplyScalar(pulse);
      for (const c of g) {
        if (i >= MAX) return;
        const [x, , z] = cellToWorld(c, size);
        // Overlapping areas: the second frame sits a little smaller inside the first.
        const dup = groups!
          .slice(0, gi)
          .some((o) => o.some((d) => d[0] === c[0] && d[1] === c[1]));
        m4.makeScale(dup ? 0.82 : 1, 1, dup ? 0.82 : 1).setPosition(
          x,
          0.03 + gi * 0.004,
          z,
        );
        im.setMatrixAt(i, m4);
        im.setColorAt(i, color);
        i++;
      }
    });
    im.count = i;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh
      ref={mesh}
      args={[geo, mat, MAX]}
      frustumCulled={false}
      renderOrder={3}
    />
  );
}
