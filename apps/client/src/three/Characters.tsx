import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { PublicPlayer } from '@bb/shared';
import { movement } from '../game/movement';
import { useGame } from '../store/game';
import { COLLAPSE_BREAK_AT } from './Board';
import { cellToWorld } from './coords';

// Shared geometries (one set for every character).
const G = {
  leg: new THREE.BoxGeometry(0.17, 0.36, 0.19).translate(0, -0.18, 0),
  body: new THREE.BoxGeometry(0.46, 0.46, 0.28),
  belt: new THREE.BoxGeometry(0.47, 0.07, 0.29),
  arm: new THREE.BoxGeometry(0.13, 0.4, 0.14).translate(0, -0.18, 0),
  head: new THREE.BoxGeometry(0.44, 0.4, 0.42),
  eye: new THREE.BoxGeometry(0.075, 0.1, 0.02),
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

/**
 * Limb animation driven by a stride phase. `amp` 0 = idle, ~0.55 walk, ~0.8 run, ~1.05 sprint.
 */
export function animateLimbs(r: CharacterRefs, stride: number, amp: number, t: number, victory: boolean, falling: boolean) {
  const swing = Math.sin(stride) * amp;
  const idle = Math.sin(t * 2) * 0.05 * (1 - Math.min(1, amp * 3));
  if (r.legL) r.legL.rotation.x = swing;
  if (r.legR) r.legR.rotation.x = -swing;
  if (r.armL) r.armL.rotation.x = victory ? Math.PI * 0.9 + Math.sin(t * 10) * 0.2 : falling ? -2.6 : -swing * 0.9 + idle;
  if (r.armR) r.armR.rotation.x = victory ? Math.PI * 0.9 - Math.sin(t * 10) * 0.2 : falling ? -2.6 : swing * 0.9 - idle;
  if (r.armL) r.armL.rotation.z = falling ? -0.5 : victory ? -0.3 : -0.05;
  if (r.armR) r.armR.rotation.z = falling ? 0.5 : victory ? 0.3 : 0.05;
}

const angleLerp = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

/**
 * A player's character. During the secret MOVEMENT phase only the local player's avatar is
 * mounted at all (others are not rendered and their positions are not even known); it follows
 * the predicted state. In every other phase avatars stand at their public positions.
 */
export function PlayerAvatar({ player, size, isMe, shadows }: { player: PublicPlayer; size: number; isMe: boolean; shadows: boolean }) {
  const refs = useRef<CharacterRefs>({ root: null, legL: null, legR: null, armL: null, armR: null });
  const group = useRef<THREE.Group>(null);
  const lean = useRef<THREE.Group>(null);
  const anim = useRef({ facing: 0, stride: 0, amp: 0, speed: 0, appear: 0, fallStart: 0 });
  const seed = useMemo(() => Math.random() * 10, []);

  useFrame((_, dtRaw) => {
    const g = group.current;
    const st = useGame.getState();
    const room = st.room;
    if (!g || !room || !player.position) return;
    const dt = Math.min(dtRaw, 0.05);
    const a = anim.current;
    const now = Date.now();
    const elapsed = now - st.phaseStartLocal;
    const t = now / 1000 + seed;

    let px = player.position[0];
    let py = player.position[1];
    let vx = 0;
    let vy = 0;
    let sprinting = false;
    let falling = false;
    let fallT = 0;

    // During FREEZE the public position is not updated yet: keep drawing my locked local state.
    const live = isMe && ((room.phase === 'MOVEMENT' && movement.active) || (room.phase === 'FREEZE' && movement.round === room.round));
    if (live) {
      const r = movement.renderState();
      px = r.x;
      py = r.y;
      vx = r.vx;
      vy = r.vy;
      sprinting = r.sprinting;
      if (r.fallen) {
        if (!a.fallStart) a.fallStart = now;
        falling = true;
        fallT = (now - a.fallStart) / 1000;
      }
    } else {
      a.fallStart = 0;
    }
    // Players who stepped off during the secret phase fall as soon as the reveal shows them.
    if (room.phase === 'REVEAL' && room.reveal?.fellDuringMove.includes(player.id)) {
      falling = true;
      fallT = elapsed / 1000;
    }
    // Players who lose their support fall the moment the blocks break.
    if (room.phase === 'DANGER' && room.destruction?.eliminated.includes(player.id)) px += Math.sin(t * 30) * 0.012;
    if (room.phase === 'COLLAPSE' && room.destruction?.eliminated.includes(player.id) && !room.reveal?.fellDuringMove.includes(player.id)) {
      const tf = elapsed / 1000 - COLLAPSE_BREAK_AT;
      if (tf > 0) {
        falling = true;
        fallT = tf;
      } else px += Math.sin(t * 40) * 0.02; // panic wobble
    }

    // Smooth gait: speed → stride frequency and amplitude; facing follows velocity.
    const speed = Math.hypot(vx, vy);
    a.speed += (speed - a.speed) * Math.min(1, dt * 12);
    const targetAmp = a.speed < 0.15 ? 0 : sprinting ? 1.05 : a.speed > 2.2 ? 0.8 : 0.55;
    a.amp += (targetAmp - a.amp) * Math.min(1, dt * 10);
    a.stride += dt * (4 + a.speed * 3.4);
    if (speed > 0.2) a.facing = angleLerp(a.facing, Math.atan2(vx, vy), Math.min(1, dt * 14));

    const [wx, , wz] = cellToWorld([px, py], size);
    let y = a.amp > 0.05 ? Math.abs(Math.sin(a.stride)) * 0.06 * a.amp : Math.abs(Math.sin(t * 2)) * 0.012;
    let spin = 0;
    if (falling) {
      y = -0.5 * 9.8 * fallT * fallT + 0.5 * fallT;
      spin = fallT * 5;
    }
    const victory = room.phase === 'GAME_OVER' && room.gameOver?.winnerId === player.id;
    if (victory) {
      y = Math.abs(Math.sin(t * 5)) * 0.45;
      a.facing += 0.03;
    }
    // Pop-in when everybody becomes visible at the reveal.
    const showing = room.phase === 'REVEAL' && !isMe ? Math.min(1, elapsed / 220) : 1;
    a.appear += (showing - a.appear) * 0.5;
    g.scale.setScalar(room.phase === 'REVEAL' && !isMe ? 0.6 + 0.4 * showing + Math.sin(showing * Math.PI) * 0.12 : 1);
    g.position.set(wx, y, wz);
    g.rotation.set(falling ? spin * 0.6 : 0, a.facing, falling ? spin * 0.3 : 0);
    if (lean.current) lean.current.rotation.x = falling ? 0 : (sprinting ? 0.28 : 0.12) * Math.min(1, a.speed / 2.6) * (a.amp > 0.05 ? 1 : 0);
    // Someone who already fell during the reveal stays gone for the rest of the round.
    const goneEarly = room.phase !== 'REVEAL' && room.phase !== 'MOVEMENT' && room.phase !== 'FREEZE' && !!room.reveal?.fellDuringMove.includes(player.id);
    g.visible = y > -14 && !goneEarly;
    animateLimbs(refs.current, a.stride, a.amp, t, victory, falling);
  });

  return (
    <group ref={group}>
      <group ref={lean}>
        <CharacterModel color={player.color} refs={refs} shadows={shadows} />
      </group>
      <Html position={[0, 1.62, 0]} center zIndexRange={[30, 0]} style={{ pointerEvents: 'none' }}>
        <div className={`nametag${isMe ? ' me' : ''}${player.connected ? '' : ' dc'}`} style={{ borderColor: player.color }}>
          {player.isBot && <span className="tag-bot">BOT</span>}
          {player.name.replace(/^BOT /, '')}
        </div>
      </Html>
    </group>
  );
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
    animateLimbs(refs.current, t * 9, dance && hop > 0.05 ? 0.6 : 0, t, false, false);
  });
  return (
    <group ref={g}>
      <CharacterModel color={color} refs={refs} shadows={shadows} />
    </group>
  );
}
