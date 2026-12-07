import { useLayoutEffect, useMemo, useRef } from 'react';
import { type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { WORLDS, type Cell, type MapId } from '@bb/shared';
import { cellToWorld, hash } from './coords';
import { BODY_H, TOP_H, blockMaterials, bodyGeo, topGeo } from './blockMaterials';

const chunkGeo = new THREE.ConeGeometry(0.48, 1, 4, 1).rotateX(Math.PI).rotateY(Math.PI / 4);
/** Thin light strip along every edge that borders a hole or the void (platform readability). */
const edgeGeo = new THREE.BoxGeometry(1, 0.035, 0.05);
const edgeMatCache = new Map<string, THREE.MeshBasicMaterial>();
const edgeMaterial = (color: string) => {
  let m = edgeMatCache.get(color);
  if (!m) edgeMatCache.set(color, (m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, toneMapped: false })));
  return m;
};
const tmp = new THREE.Object3D();
const tmpColor = new THREE.Color();

interface BoardProps {
  size: number;
  holes: string[];
  mapId: MapId;
  shadows: boolean;
  /** Blocks drawn by the destruction effect instead (attack + shrink) — hidden here. */
  crumbling?: Cell[];
  shrinking?: Cell[];
  /** Pointed block + exact pointer position in fractional grid coordinates. */
  onCellClick?: (c: Cell, point: [number, number] | null) => void;
  onCellHover?: (c: Cell | null, point?: [number, number] | null) => void;
}

export function Board({ size, holes, mapId, shadows, crumbling = [], shrinking = [], onCellClick, onCellHover }: BoardProps) {
  const world = WORLDS[mapId];
  const topRef = useRef<THREE.InstancedMesh>(null);
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const chunkRef = useRef<THREE.InstancedMesh>(null);
  const edgeRef = useRef<THREE.InstancedMesh>(null);
  const count = size * size;

  // Shared, cached per world (material reuse; never recreated per round).
  const materials = useMemo(() => blockMaterials(mapId), [mapId]);

  const hidden = useMemo(() => {
    const s = new Set(holes);
    for (const c of [...crumbling, ...shrinking]) s.add(`${c[0]},${c[1]}`);
    return s;
  }, [holes, crumbling, shrinking]);

  useLayoutEffect(() => {
    const top = topRef.current;
    const body = bodyRef.current;
    const chunk = chunkRef.current;
    if (!top || !body || !chunk) return;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const [wx, , wz] = cellToWorld([x, y], size);
        const visible = !hidden.has(`${x},${y}`);
        const s = visible ? 1 : 0;
        tmp.rotation.set(0, 0, 0);
        tmp.scale.setScalar(s);
        tmp.position.set(wx, -TOP_H / 2, wz);
        tmp.updateMatrix();
        top.setMatrixAt(i, tmp.matrix);
        tmp.position.set(wx, -TOP_H - BODY_H / 2, wz);
        tmp.updateMatrix();
        body.setMatrixAt(i, tmp.matrix);
        const h = 0.4 + hash(x, y) * 1.3;
        tmp.scale.set(s, s * h, s);
        tmp.position.set(wx, -TOP_H - BODY_H - h / 2, wz);
        tmp.updateMatrix();
        chunk.setMatrixAt(i, tmp.matrix);
        const palette = world.palette.top;
        top.setColorAt(i, tmpColor.set(palette[Math.floor(hash(x + 11, y + 7) * palette.length)]));
      }
    // Edge strips: for each standing block, each side whose neighbour is a hole / outside.
    const edge = edgeRef.current;
    if (edge) {
      let n = 0;
      const free = (x: number, y: number) => x < 0 || y < 0 || x >= size || y >= size || hidden.has(`${x},${y}`);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          if (free(x, y)) continue;
          const [wx, , wz] = cellToWorld([x, y], size);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            if (!free(x + dx, y + dy)) continue;
            const [nx, , nz] = cellToWorld([x + dx * 0.5, y + dy * 0.5], size);
            tmp.position.set(nx - (nx - wx) * 0.05, 0.005, nz - (nz - wz) * 0.05);
            tmp.rotation.set(0, dx !== 0 ? Math.PI / 2 : 0, 0);
            tmp.scale.set(0.98, 1, 1);
            tmp.updateMatrix();
            edge.setMatrixAt(n++, tmp.matrix);
          }
        }
      edge.count = n;
      edge.instanceMatrix.needsUpdate = true;
    }
    top.instanceMatrix.needsUpdate = true;
    body.instanceMatrix.needsUpdate = true;
    chunk.instanceMatrix.needsUpdate = true;
    if (top.instanceColor) top.instanceColor.needsUpdate = true;
    top.computeBoundingSphere();
    body.computeBoundingSphere();
  }, [size, hidden, world]);

  const cellOf = (e: ThreeEvent<PointerEvent | MouseEvent>): Cell | null => {
    if (e.instanceId === undefined) return null;
    return [e.instanceId % size, Math.floor(e.instanceId / size)];
  };
  /** World hit point → fractional grid coordinates (inverse of cellToWorld; board is not rotated). */
  const pointOf = (e: ThreeEvent<PointerEvent | MouseEvent>, c: Cell): [number, number] => {
    const local = e.eventObject.worldToLocal(e.point.clone());
    const gx = local.x + (size - 1) / 2;
    const gy = local.z + (size - 1) / 2;
    // Clamp into the pointed block (side-face hits can land slightly outside it).
    return [Math.min(c[0] + 0.5, Math.max(c[0] - 0.5, gx)), Math.min(c[1] + 0.5, Math.max(c[1] - 0.5, gy))];
  };
  const interactive = !!onCellClick;
  // Touch taps are detected per pointer (pointerdown → pointerup, short and still), so a block can be
  // tapped with one finger while the other thumb holds the joystick (multi-touch). Browsers often
  // suppress the synthetic click in that situation.
  const taps = useRef(new Map<number, { x: number; y: number; t: number }>());
  const lastTap = useRef(0);

  return (
    <group>
      <group
        onPointerDown={
          interactive
            ? (e) => {
                const ne = e.nativeEvent as PointerEvent;
                if (ne.pointerType !== 'mouse') taps.current.set(ne.pointerId, { x: ne.clientX, y: ne.clientY, t: performance.now() });
              }
            : undefined
        }
        onPointerUp={
          interactive
            ? (e) => {
                const ne = e.nativeEvent as PointerEvent;
                const d = taps.current.get(ne.pointerId);
                taps.current.delete(ne.pointerId);
                if (!d || ne.pointerType === 'mouse') return;
                if (Math.hypot(ne.clientX - d.x, ne.clientY - d.y) > 14 || performance.now() - d.t > 600) return;
                const c = cellOf(e);
                if (c && !hidden.has(`${c[0]},${c[1]}`)) {
                  e.stopPropagation();
                  lastTap.current = performance.now();
                  onCellHover?.(c, pointOf(e, c));
                  onCellClick!(c, pointOf(e, c));
                }
              }
            : undefined
        }
        onClick={
          interactive
            ? (e) => {
                if (e.delta > 10) return;
                if (performance.now() - lastTap.current < 500) return; // already handled as a touch tap
                const c = cellOf(e);
                if (c && !hidden.has(`${c[0]},${c[1]}`)) {
                  e.stopPropagation();
                  onCellClick!(c, pointOf(e, c));
                }
              }
            : undefined
        }
        onPointerMove={
          onCellHover
            ? (e) => {
                const c = cellOf(e);
                if (c) {
                  e.stopPropagation();
                  onCellHover(c, hidden.has(`${c[0]},${c[1]}`) ? null : pointOf(e, c));
                }
              }
            : undefined
        }
        onPointerOut={onCellHover ? () => onCellHover(null) : undefined}
      >
        <instancedMesh ref={topRef} args={[topGeo, materials.top, count]} castShadow={shadows} receiveShadow={shadows} key={`t${count}`} />
        <instancedMesh ref={bodyRef} args={[bodyGeo, materials.body, count]} castShadow={shadows} receiveShadow={shadows} key={`b${count}`} />
      </group>
      <instancedMesh ref={chunkRef} args={[chunkGeo, materials.chunk, count]} key={`c${count}`} raycast={() => null} />
      <instancedMesh ref={edgeRef} args={[edgeGeo, edgeMaterial(world.palette.accent), count * 4]} key={`e${count}`} raycast={() => null} frustumCulled={false} />
    </group>
  );
}

/** Seconds into COLLAPSE when the blocks break apart (players without support fall then). */
export const COLLAPSE_BREAK_AT = 0.32;
