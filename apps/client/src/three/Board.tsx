import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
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
const crackGeo = new THREE.PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2);
const tmp = new THREE.Object3D();
const tmpColor = new THREE.Color();

interface BoardProps {
  size: number;
  holes: string[];
  mapId: MapId;
  shadows: boolean;
  /** Attack blocks in DANGER (blinking) or COLLAPSE (breaking) — rendered separately. */
  crumbling?: Cell[];
  /** Announced shrink blocks that collapse together with the attack (orange). */
  shrinking?: Cell[];
  crumbleStart?: number;
  crumbleMode?: 'danger' | 'collapse';
  particleScale?: number;
  onCellClick?: (c: Cell) => void;
  onCellHover?: (c: Cell | null) => void;
}

export function Board({ size, holes, mapId, shadows, crumbling = [], shrinking = [], crumbleStart = 0, crumbleMode = 'collapse', particleScale = 1, onCellClick, onCellHover }: BoardProps) {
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
    // Shared by every crumbling block (no per-block material allocation).
    const dangerTop = top.clone();
    dangerTop.emissive = new THREE.Color('#ff1a1a');
    dangerTop.color = new THREE.Color('#ff5a5a'); // tint the texture so the blink reads RED on every world
    const dangerBody = body.clone();
    dangerBody.emissive = new THREE.Color('#ff1a1a');
    dangerBody.color = new THREE.Color('#d04040');
    const shrinkTop = top.clone();
    shrinkTop.emissive = new THREE.Color('#ff8a00');
    const shrinkBody = body.clone();
    shrinkBody.emissive = new THREE.Color('#ff8a00');
    const debris = new THREE.MeshStandardMaterial({ color: world.debrisColor, roughness: 0.9, emissive: '#ff2200', emissiveIntensity: 0.25 });
    const crack = new THREE.MeshBasicMaterial({ map: crackTexture(), transparent: true, opacity: 0, depthWrite: false });
    const dust = new THREE.PointsMaterial({ color: world.debrisColor, size: 0.12, transparent: true, opacity: 0.8, depthWrite: false });
    return { top, body, chunk, dangerTop, dangerBody, shrinkTop, shrinkBody, debris, crack, dust };
  }, [world]);
  // Free GPU memory when the world changes or the board unmounts.
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);

  useFrame(() => {
    // One shared pulse drives every danger/collapse material.
    const t = (Date.now() - crumbleStart) / 1000;
    const pulse = crumbleMode === 'danger' ? (Math.sin(t * 16) > 0 ? 1 : 0.25) : 1;
    const k = crumbleMode === 'collapse' ? Math.min(1, t / COLLAPSE_BREAK_AT) : 0.3;
    materials.dangerTop.emissiveIntensity = 0.3 + 1.4 * pulse;
    materials.dangerBody.emissiveIntensity = 0.2 + 0.9 * pulse;
    materials.shrinkTop.emissiveIntensity = 0.25 + 1.0 * pulse;
    materials.shrinkBody.emissiveIntensity = 0.15 + 0.7 * pulse;
    materials.crack.opacity = crumbleMode === 'collapse' ? Math.min(1, k * 1.3) : 0.15;
    materials.dust.opacity = Math.max(0, 0.8 - Math.max(0, t - COLLAPSE_BREAK_AT) * 0.7);
  });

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
        <CrumblingBlock key={`a${c[0]},${c[1]}-${crumbleStart}`} cell={c} size={size} start={crumbleStart} mode={crumbleMode} materials={materials} kind="attack" dust={particleScale} />
      ))}
      {shrinking.map((c) => (
        <CrumblingBlock key={`s${c[0]},${c[1]}-${crumbleStart}`} cell={c} size={size} start={crumbleStart} mode={crumbleMode} materials={materials} kind="shrink" dust={particleScale * 0.5} />
      ))}
    </group>
  );
}

/** Seconds into COLLAPSE when the blocks break apart (players without support fall then). */
export const COLLAPSE_BREAK_AT = 0.32;

type BoardMaterials = {
  dangerTop: THREE.Material;
  dangerBody: THREE.Material;
  shrinkTop: THREE.Material;
  shrinkBody: THREE.Material;
  debris: THREE.Material;
  crack: THREE.Material;
  dust: THREE.PointsMaterial;
};

const DUST_PER_BLOCK = 26;

function CrumblingBlock({
  cell,
  size,
  start,
  mode,
  materials,
  kind,
  dust,
}: {
  cell: Cell;
  size: number;
  start: number;
  mode: 'danger' | 'collapse';
  materials: BoardMaterials;
  kind: 'attack' | 'shrink';
  dust: number;
}) {
  const intact = useRef<THREE.Group>(null);
  const debris = useRef<THREE.Group>(null);
  const dustRef = useRef<THREE.Points>(null);
  const light = useRef<THREE.PointLight>(null);
  const [wx, , wz] = cellToWorld(cell, size);
  const dustCount = Math.round(DUST_PER_BLOCK * dust);

  const pieces = useMemo(
    () =>
      Array.from({ length: 8 }, (_, i) => {
        const ox = i & 1 ? 0.25 : -0.25;
        const oz = i & 2 ? 0.25 : -0.25;
        const oy = i & 4 ? -0.3 : -0.8;
        return {
          o: new THREE.Vector3(ox, oy, oz),
          v: new THREE.Vector3(ox * (1.5 + Math.random()), 1 + Math.random() * 1.5, oz * (1.5 + Math.random())),
          w: new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3),
        };
      }),
    [],
  );
  const dustData = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(dustCount * 3);
    const vel = Array.from({ length: dustCount }, () => new THREE.Vector3((Math.random() - 0.5) * 2.2, Math.random() * 1.6, (Math.random() - 0.5) * 2.2));
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return { g, pos, vel };
  }, [dustCount]);
  useEffect(() => () => dustData.g.dispose(), [dustData]);

  useFrame(() => {
    const t = (Date.now() - start) / 1000;
    if (!intact.current || !debris.current) return;
    if (mode === 'danger' || t < COLLAPSE_BREAK_AT) {
      const amp = mode === 'danger' ? 0.015 : 0.03 + (t / COLLAPSE_BREAK_AT) * 0.06;
      intact.current.position.set((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp * 0.5, (Math.random() - 0.5) * amp);
      intact.current.visible = true;
      debris.current.visible = false;
      if (dustRef.current) dustRef.current.visible = false;
      if (light.current) light.current.intensity = kind === 'attack' ? 3 + Math.sin(t * 16) * 2 : 0;
    } else {
      const dt = t - COLLAPSE_BREAK_AT;
      intact.current.visible = false;
      debris.current.visible = dt < 3;
      debris.current.children.forEach((m, i) => {
        const p = pieces[i];
        m.position.set(p.o.x + p.v.x * dt, p.o.y + p.v.y * dt - 9.8 * dt * dt * 0.5, p.o.z + p.v.z * dt);
        m.rotation.set(p.w.x * dt, p.w.y * dt, p.w.z * dt);
      });
      if (dustRef.current && dustCount) {
        dustRef.current.visible = dt < 1.6;
        const { pos, vel } = dustData;
        for (let i = 0; i < dustCount; i++) {
          pos[i * 3] = vel[i].x * dt * 0.6;
          pos[i * 3 + 1] = 0.05 + vel[i].y * dt * 0.5 - dt * dt * 0.4;
          pos[i * 3 + 2] = vel[i].z * dt * 0.6;
        }
        dustData.g.attributes.position.needsUpdate = true;
      }
      if (light.current) light.current.intensity = Math.max(0, 8 - dt * 14) * (kind === 'attack' ? 1 : 0.4);
    }
  });

  const top = kind === 'attack' ? materials.dangerTop : materials.shrinkTop;
  const body = kind === 'attack' ? materials.dangerBody : materials.shrinkBody;
  return (
    <group position={[wx, 0, wz]}>
      <group ref={intact}>
        <mesh geometry={topGeo} material={top} position={[0, -TOP_H / 2, 0]} />
        <mesh geometry={bodyGeo} material={body} position={[0, -TOP_H - BODY_H / 2, 0]} />
        <mesh geometry={crackGeo} material={materials.crack} position={[0, 0.006, 0]} />
      </group>
      <group ref={debris} visible={false}>
        {pieces.map((_, i) => (
          <mesh key={i} geometry={debrisGeo} material={materials.debris} />
        ))}
      </group>
      {dustCount > 0 && <points ref={dustRef} geometry={dustData.g} material={materials.dust} visible={false} />}
      {kind === 'attack' && <pointLight ref={light} color="#ff3b1f" intensity={0} distance={3.5} position={[0, 0.8, 0]} />}
    </group>
  );
}
