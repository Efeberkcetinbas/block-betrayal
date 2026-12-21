import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { COSTUMES, type AmbientKind } from '../cosmetics/costumes';
import { merge } from '../cosmetics/voxel';
import { useSettings } from '../store/settings';
import { useGame } from '../store/game';

/**
 * Costume extras (P14.1), visual only — same hitbox, speed and push for every character:
 *  - glow parts: visors, energy cores, neon strips, lava cracks … drawn unlit so they read as light sources;
 *    merged into ONE geometry per costume (cached), one shared material → +1 draw call per character.
 *  - ambient particles: a handful of embers / frost / wisps around the character, ONE InstancedMesh per
 *    character with shared geometry and 2 shared materials (glowing / smoky). Off at Low quality.
 */
const costumeKey = (id: string | null | undefined) => (id ? id.slice(id.indexOf('.') + 1) : '');

const glowCache = new Map<string, THREE.BufferGeometry | null>();
export function costumeGlowGeometry(costume: string | null | undefined): THREE.BufferGeometry | null {
  const k = costumeKey(costume);
  if (!k) return null;
  if (glowCache.has(k)) return glowCache.get(k)!;
  const parts = COSTUMES[k]?.glow?.();
  const g = parts && parts.length ? merge(parts) : null;
  glowCache.set(k, g);
  return g;
}
export const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

const cube = new THREE.BoxGeometry(1, 1, 1);
const additive = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
const smoky = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.55, toneMapped: false });
const SMOKY: AmbientKind[] = ['shadow', 'dust', 'stink'];

/** Per-particle path for each kind (u = 0…1 through its life, s = per-particle seed). */
function place(kind: AmbientKind, u: number, s: number, t: number, o: THREE.Vector3): number {
  const a = s * 6.283 + t * 0.6;
  switch (kind) {
    case 'ember': // rise from the body, drift, shrink
      o.set(Math.cos(a) * 0.28 * (1 - u * 0.4), 0.3 + u * 1.5, Math.sin(a) * 0.22);
      return 0.05 * (1 - u);
    case 'frost': // fall around the character, swaying
      o.set(Math.cos(a) * 0.4 + Math.sin(u * 9 + s) * 0.05, 1.75 - u * 1.6, Math.sin(a) * 0.35);
      return 0.035;
    case 'wisp': // slow spiral around the body
      o.set(Math.cos(a * 1.4 + u * 3) * 0.38, 0.25 + u * 1.2, Math.sin(a * 1.4 + u * 3) * 0.38);
      return 0.06 * Math.sin(u * Math.PI);
    case 'mote': // orbiting lights at chest height
      o.set(Math.cos(a * 2 + s * 4) * 0.45, 0.8 + Math.sin(t * 1.3 + s * 9) * 0.25, Math.sin(a * 2 + s * 4) * 0.45);
      return 0.04 + 0.02 * Math.sin(t * 5 + s * 7);
    case 'spark': // short bright sparks near shoulders / hands
      o.set((s > 0.5 ? 1 : -1) * (0.3 + u * 0.15), 0.5 + s * 0.4 + u * 0.25, (s - 0.5) * 0.3);
      return u < 0.25 ? 0.04 : 0;
    case 'glint': // slow twinkles on the armour
      o.set((s - 0.5) * 0.5, 0.45 + ((s * 7.3) % 1) * 0.8, 0.17);
      return 0.045 * Math.max(0, Math.sin(u * Math.PI * 2));
    case 'shadow': // dark wisps curling at the feet
      o.set(Math.cos(a) * (0.2 + u * 0.25), 0.05 + u * 0.35, Math.sin(a) * (0.2 + u * 0.25));
      return 0.09 * Math.sin(u * Math.PI);
    case 'dust': // grit falling off a stone body
      o.set((s - 0.5) * 0.5, 0.8 - u * 0.8, ((s * 3.7) % 1) * 0.3 - 0.15);
      return 0.03;
    case 'stink': // green fumes rising slowly
      o.set(Math.cos(a) * 0.2, 0.6 + u * 1.0, Math.sin(a) * 0.2);
      return 0.07 * Math.sin(u * Math.PI);
  }
}

const tmpM = new THREE.Matrix4();
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpC = new THREE.Color();
const AXIS = new THREE.Vector3(0.3, 1, 0.2).normalize();

export function CostumeAmbient({ costume }: { costume: string | null | undefined }) {
  const def = COSTUMES[costumeKey(costume)]?.ambient;
  const quality = useSettings((s) => s.quality);
  const n = !def || quality === 'low' ? 0 : quality === 'medium' ? 5 : 8;
  const ref = useRef<THREE.InstancedMesh>(null);
  const seeds = useMemo(() => Array.from({ length: n }, (_, i) => (i + 0.37) / Math.max(1, n) + Math.random() * 0.08), [n]);
  useFrame(() => {
    const m = ref.current;
    if (!m || !def) return;
    // Crowded ring brawls (5+ on one block): no ambient particles — readability first, and fewer pixels to draw.
    const room = useGame.getState().room;
    const crowded = !!room && (room.phase === 'FINAL_COUNTDOWN' || room.phase === 'FINAL_DUEL') && room.brawls.some((b) => b.stage !== 'duel' && b.fighters.filter((f) => !f.out).length >= 5);
    m.visible = !crowded;
    if (crowded) return;
    const t = performance.now() / 1000;
    const slow = useSettings.getState().reducedMotion ? 0.4 : 1;
    for (let i = 0; i < n; i++) {
      const life = def.life ?? 2.4;
      const u = ((t * slow) / life + seeds[i] * 3.1) % 1;
      const size = place(def.kind, u, seeds[i], t * slow, tmpV);
      tmpS.setScalar(Math.max(0.0001, size));
      tmpQ.setFromAxisAngle(AXIS, t * 2 + i);
      tmpM.compose(tmpV, tmpQ, tmpS);
      m.setMatrixAt(i, tmpM);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  const colored = useMemo(() => {
    if (!n || !def) return null;
    const mesh = new THREE.InstancedMesh(cube, SMOKY.includes(def.kind) ? smoky : additive, n);
    for (let i = 0; i < n; i++) mesh.setColorAt(i, tmpC.set(def.colors[i % def.colors.length]));
    mesh.frustumCulled = false;
    return mesh;
  }, [n, def]);
  useEffect(() => () => void colored?.dispose(), [colored]);
  if (!colored) return null;
  return <primitive ref={ref} object={colored} dispose={null} />;
}
