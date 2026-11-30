import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { DEFAULT_TIMINGS, type Cell, type PublicPlayer } from '@bb/shared';
import { useGame } from '../store/game';
import { CRUMBLE_BREAK_AT } from './Board';
import { cellToWorld } from './coords';

// Shared geometries (one set for every character).
const G = {
  leg: new THREE.BoxGeometry(0.17, 0.36, 0.19).translate(0, -0.18, 0),
  body: new THREE.BoxGeometry(0.46, 0.46, 0.28),
  belt: new THREE.BoxGeometry(0.47, 0.07, 0.29),
  arm: new THREE.BoxGeometry(0.13, 0.4, 0.14).translate(0, -0.18, 0),
  head: new THREE.BoxGeometry(0.44, 0.4, 0.42),
  eye: new THREE.BoxGeometry(0.075, 0.1, 0.02),
  ring: new THREE.RingGeometry(0.28, 0.4, 24).rotateX(-Math.PI / 2),
};
const eyeMat = new THREE.MeshBasicMaterial({ color: '#141026' });
const matCache = new Map<string, { main: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial; light: THREE.MeshStandardMaterial }>();

export function characterMaterials(color: string, ghost = false) {
  const key = `${color}-${ghost}`;
  let m = matCache.get(key);
  if (!m) {
    const base = new THREE.Color(color);
    const mk = (c: THREE.Color) =>
      new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, transparent: ghost, opacity: ghost ? 0.38 : 1, depthWrite: !ghost });
    m = {
      main: mk(base),
      dark: mk(base.clone().multiplyScalar(0.55)),
      light: mk(base.clone().lerp(new THREE.Color('#ffffff'), 0.35)),
    };
    matCache.set(key, m);
  }
  return m;
}

export interface CharacterRefs {
  root: THREE.Group | null;
  legL: THREE.Group | null;
  legR: THREE.Group | null;
  armL: THREE.Group | null;
  armR: THREE.Group | null;
}

export function CharacterModel({ color, ghost = false, refs, shadows }: { color: string; ghost?: boolean; refs?: React.MutableRefObject<CharacterRefs>; shadows?: boolean }) {
  const m = characterMaterials(color, ghost);
  const set = (k: keyof CharacterRefs) => (el: THREE.Group | null) => {
    if (refs) refs.current[k] = el;
  };
  return (
    <group>
      <group ref={set('legL')} position={[-0.11, 0.36, 0]}>
        <mesh geometry={G.leg} material={m.dark} castShadow={shadows} />
      </group>
      <group ref={set('legR')} position={[0.11, 0.36, 0]}>
        <mesh geometry={G.leg} material={m.dark} castShadow={shadows} />
      </group>
      <mesh geometry={G.body} material={m.main} position={[0, 0.59, 0]} castShadow={shadows} />
      <mesh geometry={G.belt} material={m.dark} position={[0, 0.4, 0]} />
      <group ref={set('armL')} position={[-0.3, 0.8, 0]}>
        <mesh geometry={G.arm} material={m.light} castShadow={shadows} />
      </group>
      <group ref={set('armR')} position={[0.3, 0.8, 0]}>
        <mesh geometry={G.arm} material={m.light} castShadow={shadows} />
      </group>
      <mesh geometry={G.head} material={m.light} position={[0, 1.02, 0]} castShadow={shadows} />
      {!ghost && (
        <>
          <mesh geometry={G.eye} material={eyeMat} position={[-0.1, 1.05, 0.215]} />
          <mesh geometry={G.eye} material={eyeMat} position={[0.1, 1.05, 0.215]} />
        </>
      )}
    </group>
  );
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Animate limbs: walking swing, idle, victory. */
export function animateLimbs(r: CharacterRefs, t: number, walking: boolean, victory: boolean, falling: boolean) {
  const swing = walking ? Math.sin(t * 16) * 0.7 : Math.sin(t * 2) * 0.05;
  if (r.legL) r.legL.rotation.x = walking ? swing : 0;
  if (r.legR) r.legR.rotation.x = walking ? -swing : 0;
  if (r.armL) r.armL.rotation.x = victory ? Math.PI * 0.9 + Math.sin(t * 10) * 0.2 : falling ? -2.6 : -swing;
  if (r.armR) r.armR.rotation.x = victory ? Math.PI * 0.9 - Math.sin(t * 10) * 0.2 : falling ? -2.6 : swing;
  if (r.armL) r.armL.rotation.z = falling ? -0.5 : victory ? -0.3 : 0;
  if (r.armR) r.armR.rotation.z = falling ? 0.5 : victory ? 0.3 : 0;
}

export function PlayerAvatar({ player, size, isMe, shadows }: { player: PublicPlayer; size: number; isMe: boolean; shadows: boolean }) {
  const refs = useRef<CharacterRefs>({ root: null, legL: null, legR: null, armL: null, armR: null });
  const group = useRef<THREE.Group>(null);
  const facing = useRef(0);
  const seed = useMemo(() => Math.random() * 10, []);

  useFrame(() => {
    const g = group.current;
    const st = useGame.getState();
    const room = st.room;
    if (!g || !room || !player.position) return;
    const now = Date.now();
    const elapsed = now - st.phaseStartLocal;
    const t = now / 1000 + seed;
    let from: Cell = player.position;
    let to: Cell = player.position;
    let k = 0;
    let walking = false;
    const path = room.reveal?.paths[player.id];
    if (room.phase === 'REVEAL' && path && path.length) {
      const f = Math.max(0, elapsed / DEFAULT_TIMINGS.revealPerStep);
      const i = Math.floor(f);
      if (i >= path.length - 1) from = to = path[path.length - 1];
      else {
        from = path[i];
        to = path[i + 1];
        k = f - i;
        walking = true;
      }
    }
    const a = cellToWorld(from, size);
    const b = cellToWorld(to, size);
    const ek = k * k * (3 - 2 * k);
    let x = lerp(a[0], b[0], ek);
    let z = lerp(a[2], b[2], ek);
    let y = walking ? Math.sin(k * Math.PI) * 0.28 : Math.abs(Math.sin(t * 2)) * 0.015;
    if (walking && (b[0] !== a[0] || b[2] !== a[2])) facing.current = Math.atan2(b[0] - a[0], b[2] - a[2]);

    // Falling with the destroyed block.
    let falling = false;
    let spin = 0;
    if (room.phase === 'DESTRUCTION' && room.destruction?.eliminated.includes(player.id)) {
      const tf = elapsed / 1000 - CRUMBLE_BREAK_AT;
      if (tf > 0) {
        falling = true;
        y = -0.5 * 9.8 * tf * tf + 0.6 * tf;
        spin = tf * 5;
      } else {
        // Panic wobble before the block gives way.
        x += Math.sin(t * 40) * 0.02;
      }
    }
    const victory = room.phase === 'GAME_OVER' && room.gameOver?.winnerId === player.id;
    if (victory) {
      y = Math.abs(Math.sin(t * 5)) * 0.45;
      facing.current += 0.03;
    }
    g.position.set(x, y, z);
    g.rotation.set(falling ? spin * 0.6 : 0, facing.current, falling ? spin * 0.3 : 0);
    g.visible = y > -14;
    animateLimbs(refs.current, t, walking, victory, falling);
  });

  return (
    <group ref={group}>
      <CharacterModel color={player.color} refs={refs} shadows={shadows} />
      <Html position={[0, 1.62, 0]} center zIndexRange={[30, 0]} style={{ pointerEvents: 'none' }}>
        <div className={`nametag${isMe ? ' me' : ''}${player.connected ? '' : ' dc'}`} style={{ borderColor: player.color }}>
          {player.isBot && <span className="tag-bot">BOT</span>}
          {player.name.replace(/^BOT /, '')}
        </div>
      </Html>
    </group>
  );
}

/** Faint marker where a hidden opponent was last seen (public information only). */
export function LastSeenMarker({ player, size }: { player: PublicPlayer; size: number }) {
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: player.color, transparent: true, opacity: 0.35, depthWrite: false }), [player.color]);
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (ref.current) mat.opacity = 0.22 + Math.sin(Date.now() / 400) * 0.08;
  });
  if (!player.position) return null;
  const [x, , z] = cellToWorld(player.position, size);
  return <mesh ref={ref} geometry={G.ring} material={mat} position={[x, 0.02, z]} />;
}

/** Simple idle/dancing characters for menus and the lobby (no game state). */
export function IdleCharacter({ color, position, dance = false, shadows }: { color: string; position: [number, number, number]; dance?: boolean; shadows: boolean }) {
  const refs = useRef<CharacterRefs>({ root: null, legL: null, legR: null, armL: null, armR: null });
  const g = useRef<THREE.Group>(null);
  const seed = useMemo(() => Math.random() * 100, []);
  useFrame(() => {
    const t = Date.now() / 1000 + seed;
    if (!g.current) return;
    const hop = dance ? Math.max(0, Math.sin(t * 3)) * 0.35 : 0;
    g.current.position.set(position[0], position[1] + hop, position[2]);
    g.current.rotation.y = dance ? Math.sin(t * 0.7) * 1.2 : Math.sin(t * 0.4) * 0.4;
    animateLimbs(refs.current, t, dance && hop > 0.05, false, false);
  });
  return (
    <group ref={g}>
      <CharacterModel color={color} refs={refs} shadows={shadows} />
    </group>
  );
}
