import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useSettings } from '../store/settings';

/**
 * Spirit light around a costume's hands (Emerald Druid): a glowing core, a slowly turning octagonal rune ring
 * and three orbiting sparks per hand. Shared geometry, one pair of additive materials per aura colour
 * (created once), 3 draw calls per hand. Visual only — never changes the hitbox or anything in the game.
 *
 * `flashAura(key)` makes the hands of the character with that key flare up (the spell being cast). It is a
 * local presentation hint only: in a round the destroyer is secret, so for attack kills only the destroyer's
 * OWN screen flashes their hands; brawl / Final Showdown winners are public, so everybody sees theirs.
 */
export const auraFlash = new Map<string, number>();
export function flashAura(key: string, at = performance.now()) {
  auraFlash.set(key, at);
  avatarHook.flashes++;
}
const FLASH_S = 0.9;

/**
 * Read-only test hook (like window.__bbPersonalFx): which costume each mounted in-match avatar renders (public
 * information — everybody sees the look) and how many hand auras are mounted. Counts only, no game data.
 */
export const avatarHook = { costumes: new Map<string, string | null>(), auras: 0, flashes: 0 };
if (typeof window !== 'undefined')
  (window as unknown as { __bbAvatars?: unknown }).__bbAvatars = { costumes: () => Object.fromEntries(avatarHook.costumes), auras: () => avatarHook.auras, flashes: () => avatarHook.flashes };

const coreGeo = new THREE.BoxGeometry(0.17, 0.13, 0.18);
const ringGeo = new THREE.TorusGeometry(0.155, 0.016, 3, 8).rotateX(Math.PI / 2);
const sparkGeo = mergeGeometries(
  [0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2;
    return new THREE.BoxGeometry(0.035, 0.035, 0.035).translate(Math.cos(a) * 0.13, (i - 1) * 0.045, Math.sin(a) * 0.13);
  }),
  false,
)!;
const mats = new Map<string, { core: THREE.MeshBasicMaterial; ring: THREE.MeshBasicMaterial }>();
function auraMats(color: string) {
  let m = mats.get(color);
  if (!m) {
    const base = { color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false } as const;
    m = { core: new THREE.MeshBasicMaterial({ ...base, opacity: 0.5 }), ring: new THREE.MeshBasicMaterial({ ...base, opacity: 0.85 }) };
    mats.set(color, m);
  }
  return m;
}

export function HandAura({ color, auraKey, side }: { color: string; auraKey?: string; side: number }) {
  const m = auraMats(color);
  const core = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const sparks = useRef<THREE.Mesh>(null);
  const seed = useMemo(() => Math.random() * 10 + side, [side]);
  useLayoutEffect(() => {
    avatarHook.auras++;
    return () => void avatarHook.auras--;
  }, []);
  useFrame(() => {
    const now = performance.now();
    const st = useSettings.getState();
    const slow = st.reducedMotion ? 0.35 : 1;
    const t = now / 1000 + seed;
    const since = auraKey ? (now - (auraFlash.get(auraKey) ?? -1e9)) / 1000 : 99;
    const f = since >= 0 && since < FLASH_S ? Math.sin((since / FLASH_S) * Math.PI) * (st.reducedFlashing ? 0.5 : 1) : 0;
    if (core.current) core.current.scale.setScalar(1 + Math.sin(t * 5) * 0.08 * slow + f * 0.9);
    if (ring.current) {
      ring.current.rotation.y = t * 2.4 * slow * side;
      ring.current.scale.setScalar(1 + f * 1.3);
    }
    if (sparks.current) {
      sparks.current.rotation.y = -t * 3.1 * slow * side;
      sparks.current.position.y = Math.sin(t * 2) * 0.025;
      sparks.current.scale.setScalar(1 + f * 0.9);
    }
  });
  return (
    <group position={[0, -0.34, 0]}>
      <mesh ref={core} geometry={coreGeo} material={m.core} />
      <mesh ref={ring} geometry={ringGeo} material={m.ring} />
      <mesh ref={sparks} geometry={sparkGeo} material={m.ring} />
    </group>
  );
}
