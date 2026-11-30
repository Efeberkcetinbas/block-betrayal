import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { WORLDS, type Cell, type MapId } from '@bb/shared';
import { cellToWorld, hash } from './coords';
import { crackTexture, sideTexture, topTexture } from './textures';

const TOP_H = 0.2;
const BODY_H = 0.9;
const topGeo = new THREE.BoxGeometry(0.98, TOP_H, 0.98);
const bodyGeo = new THREE.BoxGeometry(0.94, BODY_H, 0.94);
const chunkGeo = new THREE.ConeGeometry(0.48, 1, 4, 1).rotateX(Math.PI).rotateY(Math.PI / 4);
const debrisGeo = new THREE.BoxGeometry(0.46, 0.5, 0.46);
const tmp = new THREE.Object3D();
const tmpColor = new THREE.Color();

interface BoardProps {
  size: number;
  holes: string[];
  mapId: MapId;
  shadows: boolean;
  /** Blocks currently crumbling (rendered separately). */
  crumbling?: Cell[];
  crumbleStart?: number;
  onCellClick?: (c: Cell) => void;
  onCellHover?: (c: Cell | null) => void;
}

export function Board({ size, holes, mapId, shadows, crumbling = [], crumbleStart = 0, onCellClick, onCellHover }: BoardProps) {
  const world = WORLDS[mapId];
  const topRef = useRef<THREE.InstancedMesh>(null);
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const chunkRef = useRef<THREE.InstancedMesh>(null);
  const count = size * size;

  const materials = useMemo(() => {
    const p = world.palette;
    const top = new THREE.MeshStandardMaterial({
      map: topTexture(world.blockStyle),
      roughness: world.blockStyle === 'ice' ? 0.25 : world.blockStyle === 'crystal' ? 0.35 : 0.85,
      metalness: world.blockStyle === 'neon' ? 0.35 : world.blockStyle === 'crystal' ? 0.2 : 0,
      emissive: new THREE.Color(p.emissive),
      emissiveIntensity: p.emissiveIntensity,
    });
    const body = new THREE.MeshStandardMaterial({
      map: sideTexture(world.blockStyle, p.side, p.sideDark, p.top[0], p.accent),
      roughness: world.blockStyle === 'ice' ? 0.3 : 0.9,
      emissive: new THREE.Color(p.emissive),
      emissiveIntensity: p.emissiveIntensity * 0.6,
    });
    const chunk = new THREE.MeshStandardMaterial({ color: p.sideDark, roughness: 1, flatShading: true });
    return { top, body, chunk };
  }, [world]);

  const hidden = useMemo(() => {
    const s = new Set(holes);
    for (const c of crumbling) s.add(`${c[0]},${c[1]}`);
    return s;
  }, [holes, crumbling]);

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
  const interactive = !!onCellClick;

  return (
    <group>
      <group
        onClick={
          interactive
            ? (e) => {
                if (e.delta > 10) return;
                const c = cellOf(e);
                if (c && !hidden.has(`${c[0]},${c[1]}`)) {
                  e.stopPropagation();
                  onCellClick!(c);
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
                  onCellHover(c);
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
      {crumbling.map((c) => (
        <CrumblingBlock key={`${c[0]},${c[1]}-${crumbleStart}`} cell={c} size={size} mapId={mapId} start={crumbleStart} materials={materials} />
      ))}
    </group>
  );
}

export const CRUMBLE_BREAK_AT = 0.95;

function CrumblingBlock({
  cell,
  size,
  mapId,
  start,
  materials,
}: {
  cell: Cell;
  size: number;
  mapId: MapId;
  start: number;
  materials: { top: THREE.MeshStandardMaterial; body: THREE.MeshStandardMaterial };
}) {
  const world = WORLDS[mapId];
  const group = useRef<THREE.Group>(null);
  const intact = useRef<THREE.Group>(null);
  const debris = useRef<THREE.Group>(null);
  const crack = useRef<THREE.Mesh>(null);
  const light = useRef<THREE.PointLight>(null);
  const [wx, , wz] = cellToWorld(cell, size);

  const mats = useMemo(() => {
    const top = materials.top.clone();
    top.emissive = new THREE.Color('#ff1a1a');
    const body = materials.body.clone();
    body.emissive = new THREE.Color('#ff1a1a');
    const deb = new THREE.MeshStandardMaterial({ color: world.debrisColor, roughness: 0.9, emissive: '#ff2200', emissiveIntensity: 0.3 });
    const crackMat = new THREE.MeshBasicMaterial({ map: crackTexture(), transparent: true, opacity: 0, depthWrite: false });
    return { top, body, deb, crackMat };
  }, [materials, world]);

  const pieces = useMemo(
    () =>
      Array.from({ length: 8 }, (_, i) => {
        const ox = (i & 1 ? 0.25 : -0.25) * 1;
        const oz = (i & 2 ? 0.25 : -0.25) * 1;
        const oy = i & 4 ? -0.3 : -0.8;
        return {
          o: new THREE.Vector3(ox, oy, oz),
          v: new THREE.Vector3(ox * (1.5 + Math.random()), 1 + Math.random() * 1.5, oz * (1.5 + Math.random())),
          w: new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3),
        };
      }),
    [],
  );

  useFrame(() => {
    const t = (Date.now() - start) / 1000;
    if (!group.current || !intact.current || !debris.current) return;
    if (t < CRUMBLE_BREAK_AT) {
      const k = Math.max(0, t / CRUMBLE_BREAK_AT);
      const pulse = 0.5 + 0.5 * Math.sin(t * 22);
      mats.top.emissiveIntensity = 0.3 + k * 1.4 * pulse;
      mats.body.emissiveIntensity = 0.2 + k * 0.9 * pulse;
      mats.crackMat.opacity = Math.min(1, k * 1.4);
      const amp = 0.02 + k * 0.07;
      intact.current.position.set((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp * 0.5, (Math.random() - 0.5) * amp);
      intact.current.visible = true;
      debris.current.visible = false;
      if (light.current) light.current.intensity = 2 + k * 6 * pulse;
    } else {
      const dt = t - CRUMBLE_BREAK_AT;
      intact.current.visible = false;
      debris.current.visible = dt < 3;
      debris.current.children.forEach((m, i) => {
        const p = pieces[i];
        m.position.set(p.o.x + p.v.x * dt, p.o.y + p.v.y * dt - 9.8 * dt * dt * 0.5, p.o.z + p.v.z * dt);
        m.rotation.set(p.w.x * dt, p.w.y * dt, p.w.z * dt);
      });
      if (light.current) light.current.intensity = Math.max(0, 8 - dt * 14);
    }
  });

  return (
    <group ref={group} position={[wx, 0, wz]}>
      <group ref={intact}>
        <mesh geometry={topGeo} material={mats.top} position={[0, -TOP_H / 2, 0]} />
        <mesh geometry={bodyGeo} material={mats.body} position={[0, -TOP_H - BODY_H / 2, 0]} />
        <mesh ref={crack} material={mats.crackMat} position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.96, 0.96]} />
        </mesh>
      </group>
      <group ref={debris} visible={false}>
        {pieces.map((_, i) => (
          <mesh key={i} geometry={debrisGeo} material={mats.deb} />
        ))}
      </group>
      <pointLight ref={light} color="#ff3b1f" intensity={2} distance={4} position={[0, 0.8, 0]} />
    </group>
  );
}
