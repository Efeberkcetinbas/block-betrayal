import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { brawlVisualScale, type PublicPlayer } from '@bb/shared';
import { movement } from '../game/movement';
import { serverNow, useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { COLLAPSE_BREAK_AT } from './Board';
import { cellToWorld } from './coords';
import { effectRuntime } from './effects/DestructionEffects';
import { pressFeedback } from '../game/showdownInput';

/*
 * Characters: 5 draw calls each (merged torso with vertex colours + 4 animated limbs), shared
 * geometry and cached materials per colour. All animation is procedural and purely visual — it never
 * changes speed, position or the hitbox (those come from the shared physics / server).
 */

const leg = new THREE.BoxGeometry(0.17, 0.36, 0.19).translate(0, -0.18, 0);
const arm = new THREE.BoxGeometry(0.13, 0.4, 0.14).translate(0, -0.18, 0);

const torsoCache = new Map<string, THREE.BufferGeometry>();
function paint(g: THREE.BufferGeometry, c: THREE.Color) {
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
/** Body + belt + head + eyes merged into ONE geometry with baked colours (one draw call). */
function torsoGeometry(color: string) {
  let g = torsoCache.get(color);
  if (g) return g;
  const base = new THREE.Color(color);
  const dark = base.clone().multiplyScalar(0.55);
  const light = base.clone().lerp(new THREE.Color('#ffffff'), 0.35);
  const eye = new THREE.Color('#141026');
  const parts = [
    paint(new THREE.BoxGeometry(0.46, 0.46, 0.28).translate(0, 0.59, 0), base),
    paint(new THREE.BoxGeometry(0.47, 0.07, 0.29).translate(0, 0.4, 0), dark),
    paint(new THREE.BoxGeometry(0.44, 0.4, 0.42).translate(0, 1.02, 0), light),
    paint(new THREE.BoxGeometry(0.075, 0.1, 0.02).translate(-0.1, 1.05, 0.215), eye),
    paint(new THREE.BoxGeometry(0.075, 0.1, 0.02).translate(0.1, 1.05, 0.215), eye),
  ];
  g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  torsoCache.set(color, g);
  return g;
}
const torsoMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
/** Blob contact shadow when real shadows are off (Low/Medium): keeps characters grounded. */
const blobGeo = new THREE.CircleGeometry(0.32, 20).rotateX(-Math.PI / 2);
const blobMat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.28, depthWrite: false });
const limbCache = new Map<string, { dark: THREE.MeshStandardMaterial; light: THREE.MeshStandardMaterial }>();
function limbMaterials(color: string) {
  let m = limbCache.get(color);
  if (!m) {
    const base = new THREE.Color(color);
    m = {
      dark: new THREE.MeshStandardMaterial({ color: base.clone().multiplyScalar(0.55), roughness: 0.7 }),
      light: new THREE.MeshStandardMaterial({ color: base.clone().lerp(new THREE.Color('#ffffff'), 0.35), roughness: 0.7 }),
    };
    limbCache.set(color, m);
  }
  return m;
}

export interface CharacterRefs {
  torso: THREE.Mesh | null;
  legL: THREE.Group | null;
  legR: THREE.Group | null;
  armL: THREE.Group | null;
  armR: THREE.Group | null;
}
const emptyRefs = (): CharacterRefs => ({ torso: null, legL: null, legR: null, armL: null, armR: null });

export function CharacterModel({ color, refs, shadows }: { color: string; refs?: React.MutableRefObject<CharacterRefs>; shadows?: boolean }) {
  const m = limbMaterials(color);
  const set = (k: keyof CharacterRefs) => (el: THREE.Object3D | null) => {
    if (refs) (refs.current as unknown as Record<string, THREE.Object3D | null>)[k] = el;
  };
  return (
    <group>
      <group ref={set('legL')} position={[-0.11, 0.36, 0]}>
        <mesh geometry={leg} material={m.dark} castShadow={shadows} />
      </group>
      <group ref={set('legR')} position={[0.11, 0.36, 0]}>
        <mesh geometry={leg} material={m.dark} castShadow={shadows} />
      </group>
      <mesh ref={set('torso')} geometry={torsoGeometry(color)} material={torsoMat} castShadow={shadows} />
      <group ref={set('armL')} position={[-0.3, 0.8, 0]}>
        <mesh geometry={arm} material={m.light} castShadow={shadows} />
      </group>
      <group ref={set('armR')} position={[0.3, 0.8, 0]}>
        <mesh geometry={arm} material={m.light} castShadow={shadows} />
      </group>
    </group>
  );
}

export type Pose = 'move' | 'freeze' | 'panic' | 'fall' | 'victory' | 'dance' | 'push';

/** Limbs from a stride phase. amp: 0 idle … 0.55 walk … 0.8 run … 1.05 sprint. */
export function animateLimbs(r: CharacterRefs, stride: number, amp: number, t: number, pose: Pose, k = 0) {
  const swing = Math.sin(stride) * amp;
  const idle = 1 - Math.min(1, amp * 3);
  const breath = Math.sin(t * 2.2) * 0.05 * idle;
  if (r.torso) r.torso.scale.set(1, 1 + Math.sin(t * 2.2) * 0.012 * idle, 1); // breathing
  if (pose === 'victory' || pose === 'dance') {
    const wave = Math.sin(t * 10) * 0.25;
    if (r.armL) r.armL.rotation.set(Math.PI * 0.92 + wave, 0, -0.35);
    if (r.armR) r.armR.rotation.set(Math.PI * 0.92 - wave, 0, 0.35);
    if (r.legL) r.legL.rotation.x = pose === 'dance' ? swing : Math.sin(t * 10) * 0.25;
    if (r.legR) r.legR.rotation.x = pose === 'dance' ? -swing : -Math.sin(t * 10) * 0.25;
    return;
  }
  if (pose === 'push') {
    // Final Showdown: both arms forward on the opponent (k = press jab 0…1), braced legs that
    // shuffle (foot drag) while the character is being moved.
    const jab = k;
    if (r.armL) r.armL.rotation.set(-1.42 - jab * 0.28, 0, -0.14);
    if (r.armR) r.armR.rotation.set(-1.42 - jab * 0.28, 0, 0.14);
    const drag = Math.sin(stride) * amp;
    if (r.legL) r.legL.rotation.x = 0.42 + drag;
    if (r.legR) r.legR.rotation.x = -0.38 - drag;
    return;
  }
  if (pose === 'panic' || pose === 'fall') {
    // Surprise: arms fly up, legs kick; k = 0..1 how far into it.
    const flail = Math.sin(t * (pose === 'fall' ? 22 : 30)) * (pose === 'fall' ? 0.45 : 0.2);
    const up = -2.7 * Math.min(1, k * 3);
    if (r.armL) r.armL.rotation.set(up + flail, 0, -0.55);
    if (r.armR) r.armR.rotation.set(up - flail, 0, 0.55);
    if (r.legL) r.legL.rotation.x = pose === 'fall' ? 0.6 + flail : flail * 0.5;
    if (r.legR) r.legR.rotation.x = pose === 'fall' ? -0.3 - flail : -flail * 0.5;
    return;
  }
  // move / freeze: arms counter-swing, a touch more at sprint (knee drive).
  const armAmp = amp > 0.9 ? 1.15 : 0.9;
  if (r.legL) r.legL.rotation.x = swing;
  if (r.legR) r.legR.rotation.x = -swing;
  if (r.armL) r.armL.rotation.set(-swing * armAmp + breath, 0, -0.06);
  if (r.armR) r.armR.rotation.set(swing * armAmp - breath, 0, 0.06);
}

const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Lab-only animation preview (the Polish Lab drives the local avatar without a server). */
export const animPreview = { active: false, state: 'idle' as 'idle' | 'walk' | 'run' | 'sprint' | 'fall' };

const tmpV = new THREE.Vector3();

/** Standing-block lookup for trails (cached per holes array). */
const standingCache = new WeakMap<readonly string[], { size: number; fn: (wx: number, wz: number) => boolean }>();
function standingFn(holes: readonly string[], size: number) {
  const hit = standingCache.get(holes);
  if (hit && hit.size === size) return hit.fn;
  const h = new Set(holes);
  const half = (size - 1) / 2;
  const fn = (wx: number, wz: number) => {
    const cx = Math.round(wx + half);
    const cy = Math.round(wz + half);
    return cx >= 0 && cy >= 0 && cx < size && cy < size && !h.has(`${cx},${cy}`);
  };
  standingCache.set(holes, { size, fn });
  return fn;
}

/**
 * A player's character. During the secret MOVEMENT phase only the local player's avatar is mounted
 * (others are not rendered and their positions are not even known); it follows the predicted state.
 * In every other phase avatars stand at their public positions.
 */
export function PlayerAvatar({ player, size, isMe, shadows }: { player: PublicPlayer; size: number; isMe: boolean; shadows: boolean }) {
  const refs = useRef<CharacterRefs>(emptyRefs());
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const tag = useRef<HTMLDivElement>(null);
  const blob = useRef<THREE.Mesh>(null);
  const anim = useRef({ facing: 0, turnVel: 0, stride: 0, amp: 0, speed: 0, lean: 0, bank: 0, lastSpeed: 0, fallStart: 0, lastPuff: 0, revealedRound: -1, frozenStride: 0, duelKey: '', dx: 0, dy: 0, presses: 0, jabAt: 0, panicAt: 0, vs: 1 });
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
    const reduced = useSettings.getState().reducedMotion;

    let px = player.position[0];
    let py = player.position[1];
    let vx = 0;
    let vy = 0;
    let sprinting = false;
    let pose: Pose = 'move';
    let fallT = -1;
    let panicK = 0;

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
        fallT = (now - a.fallStart) / 1000;
      }
      if (room.phase === 'FREEZE') {
        vx = 0;
        vy = 0;
        pose = 'freeze';
      }
    } else a.fallStart = 0;
    if (isMe && animPreview.active && room.phase === 'MOVEMENT') {
      // Polish Lab preview: run in place in a circle (visual only).
      const sp = { idle: 0, walk: 1.6, run: 2.7, sprint: 4.05, fall: 0 }[animPreview.state];
      vx = Math.cos(t * 0.8) * sp;
      vy = Math.sin(t * 0.8) * sp;
      sprinting = animPreview.state === 'sprint';
      if (animPreview.state === 'fall') fallT = (now % 2500) / 1000;
    }
    // Stepped off during the secret phase: falls as soon as the reveal shows them.
    if (room.phase === 'REVEAL' && room.reveal?.fellDuringMove.includes(player.id)) fallT = elapsed / 1000;
    // Losing support: panic during DANGER, fall exactly at the break.
    const doomed = !!room.destruction?.eliminated.includes(player.id) && !room.reveal?.fellDuringMove.includes(player.id);
    if (doomed && room.phase === 'DANGER') {
      pose = 'panic';
      panicK = elapsed / 900;
      if (!reduced) px += Math.sin(t * 34) * 0.012;
    }
    if (doomed && room.phase === 'COLLAPSE') {
      const tf = elapsed / 1000 - COLLAPSE_BREAK_AT;
      if (tf > 0) fallT = tf;
      else {
        pose = 'panic';
        panicK = 1;
        if (!reduced) px += Math.sin(t * 40) * 0.02;
      }
    }
    // ───── Block Brawl / Final Showdown: face the rival(s), push, get dragged, panic at the edge, fall / celebrate.
    // Everything follows the public server state (positions, presses, out, result); nothing is decided here.
    const finalPhase = room.phase === 'FINAL_COUNTDOWN' || room.phase === 'FINAL_DUEL' || room.phase === 'FINAL_RESULT';
    const br = finalPhase ? room.brawls.find((b) => b.fighters.some((f) => f.id === player.id)) : undefined;
    const bf = br?.fighters.find((f) => f.id === player.id);
    const dd = br?.stage === 'duel' && br.duel && (br.duel.a === player.id || br.duel.b === player.id) ? br.duel : null;
    const duellist = !!br;
    let duelJab = 0;
    let duelFace: number | null = null;
    let duelDrag = 0;
    let dragX = 1;
    let dragZ = 0;
    if (br && bf) {
      if (a.duelKey !== br.id) {
        a.duelKey = br.id;
        a.dx = px;
        a.dy = py;
        a.presses = bf.presses;
      }
      // Server positions arrive per press window; ease between them (duel: both ease toward positions that are
      // always DUEL_GAP apart with the same rate, so they never pass through each other).
      const ox = a.dx;
      const oy = a.dy;
      a.dx += (px - a.dx) * Math.min(1, dt * 9);
      a.dy += (py - a.dy) * Math.min(1, dt * 9);
      px = a.dx;
      py = a.dy;
      const mx = a.dx - ox;
      const my = a.dy - oy;
      duelDrag = Math.hypot(mx, my) / Math.max(dt, 1e-3);
      if (duelDrag > 1e-4) {
        dragX = mx / Math.hypot(mx, my);
        dragZ = my / Math.hypot(mx, my);
      }
      if (bf.presses > a.presses) {
        a.presses = bf.presses;
        a.jabAt = now;
      }
      // Own presses jab instantly (local feedback); everyone's jab when their committed count rises.
      const sinceJab = Math.min(now - a.jabAt, isMe ? performance.now() - pressFeedback.at : Infinity);
      duelJab = sinceJab < 140 ? 1 - sinceJab / 140 : 0;
      // Outward direction (toward this fighter's own edge) and how hard they are being pushed there.
      let outX: number;
      let outY: number;
      let against: number;
      if (dd) {
        const side = player.id === dd.a ? 1 : -1; // +1 faces +x
        duelFace = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        outX = -side;
        outY = 0;
        against = -side * dd.offset; // > 0: I am being pushed toward my edge
      } else {
        outX = Math.cos(bf.angle);
        outY = Math.sin(bf.angle);
        duelFace = Math.atan2(-outX, -outY); // ring: face the middle of the block
        against = bf.progress;
      }
      const lost = bf.out ? (serverNow() - bf.out.at) / 1000 : room.phase === 'FINAL_RESULT' && br.result?.winnerId && br.result.winnerId !== player.id ? elapsed / 1000 : -1;
      if (lost >= 0) {
        // Out: shoved past the edge (comic stumble), then falls into the void.
        px += outX * Math.min(0.45, lost * 1.6);
        py += outY * Math.min(0.45, lost * 1.6);
        fallT = Math.max(0, lost - 0.12);
      } else if (room.phase !== 'FINAL_RESULT') {
        pose = room.phase === 'FINAL_DUEL' || elapsed > 1500 ? 'push' : 'move';
        if (room.phase === 'FINAL_DUEL' && against > 0.62) {
          // Panic near the edge: wobble + the occasional flail.
          if (!reduced) {
            px += Math.sin(t * 38) * 0.01 * against * Math.abs(outY || 1);
            py += Math.sin(t * 38) * 0.01 * against * Math.abs(outX);
          }
          if (Math.sin(t * 6) > 0.4) {
            pose = 'panic';
            panicK = 0.5;
          }
        }
      }
      const outward = dragX * outX + dragZ * outY > 0;
      if (room.phase === 'FINAL_DUEL' && lost < 0 && duelDrag > 0.05 && outward && now - a.lastPuff > 110 && !reduced) {
        a.lastPuff = now;
        const [fx, , fz] = cellToWorld([px + outX * 0.12, py + outY * 0.12], size);
        effectRuntime.manager?.puff(fx, fz, '#cbbfae', 2);
      }
    }
    if (fallT >= 0) pose = 'fall';
    const victory =
      (room.phase === 'GAME_OVER' && room.gameOver?.winnerId === player.id) || (room.phase === 'FINAL_RESULT' && !!br?.result?.winnerId && br.result.winnerId === player.id && elapsed > 600);
    // Brawl-only presentation scale so 3–10 characters fit on one block (hitboxes are untouched), eased back after.
    const vsTarget = br ? brawlVisualScale(br.fighters.length) : 1;
    a.vs += (vsTarget - a.vs) * Math.min(1, dt * 4);
    if (victory) pose = 'victory';

    // Gait: separate acceleration / deceleration smoothing so starts are snappy and stops are soft.
    const speed = Math.hypot(vx, vy);
    const rate = speed > a.speed ? 14 : 8;
    a.speed += (speed - a.speed) * Math.min(1, dt * rate);
    const targetAmp = a.speed < 0.15 ? 0 : sprinting ? 1.05 : a.speed > 2.2 ? 0.8 : 0.55;
    a.amp += (targetAmp - a.amp) * Math.min(1, dt * (targetAmp > a.amp ? 12 : 7));
    if (pose === 'freeze') {
      // Freeze: hold the mid-step pose instead of snapping to idle.
      a.amp *= Math.max(0, 1 - dt * 3);
    } else a.stride += dt * (4 + a.speed * 3.4);
    // Natural turning: a damped spring toward the movement direction (no instant snaps).
    if (duelFace !== null && !victory) {
      a.facing += angleDiff(a.facing, duelFace) * Math.min(1, dt * 10);
      a.turnVel = 0;
      // Foot drag: the legs shuffle while the duel moves the character.
      a.amp += (Math.min(0.35, duelDrag * 0.6) - a.amp) * Math.min(1, dt * 10);
    } else if (speed > 0.2) {
      const d = angleDiff(a.facing, Math.atan2(vx, vy));
      a.turnVel += (d * 160 - a.turnVel * 22) * dt;
      a.facing += a.turnVel * dt;
    } else a.turnVel *= Math.max(0, 1 - dt * 10);
    // Lean: forward with speed + acceleration, bank into turns.
    const accel = (a.speed - a.lastSpeed) / Math.max(dt, 1e-3);
    a.lastSpeed = a.speed;
    const leanTarget = pose === 'push' ? 0.1 + duelJab * 0.1 : pose === 'move' ? (sprinting ? 0.3 : 0.12) * Math.min(1, a.speed / 2.6) + THREE.MathUtils.clamp(accel * 0.012, -0.08, 0.1) : 0;
    a.lean += (leanTarget - a.lean) * Math.min(1, dt * 8);
    a.bank += (THREE.MathUtils.clamp(-a.turnVel * 0.025, -0.18, 0.18) * Math.min(1, a.speed / 2) - a.bank) * Math.min(1, dt * 8);

    const [wx, , wz] = cellToWorld([px, py], size);
    let y = a.amp > 0.05 ? Math.abs(Math.sin(a.stride)) * 0.06 * a.amp : 0;
    let rx = 0;
    let rz = 0;
    let scale = 1;
    if (fallT >= 0) {
      // Short hang (surprise), then accelerate down, tumbling and shrinking into the void.
      const ft = Math.max(0, fallT - 0.08);
      y = fallT < 0.08 ? 0.06 : -0.5 * 9.8 * ft * ft + 0.6 * ft;
      rx = ft * 3.2;
      rz = Math.sin(ft * 5) * 0.4 + ft * 1.4;
      scale = Math.max(0.45, 1 - ft * 0.35);
    }
    if (victory) {
      y = reduced ? 0 : Math.abs(Math.sin(t * 5)) * 0.45;
      a.facing += dt * 1.6;
    }
    // Materialization at the reveal: pop + overshoot + a light column (once per round).
    let showK = 1;
    if (room.phase === 'REVEAL' && !isMe) {
      showK = Math.min(1, elapsed / 260);
      if (a.revealedRound !== room.round) {
        a.revealedRound = room.round;
        effectRuntime.manager?.materialize(wx, wz, player.color);
      }
      scale *= 0.55 + 0.45 * showK + Math.sin(showK * Math.PI) * 0.14;
    }
    g.position.set(wx, y, wz);
    if (blob.current) {
      blob.current.position.set(wx, 0.012, wz);
      blob.current.visible = !shadows && fallT < 0 && g.visible !== false;
      blob.current.scale.setScalar(Math.max(0.4, 1 - Math.max(0, y) * 0.8) * scale);
    }
    g.rotation.set(rx, a.facing, rz);
    g.scale.setScalar(scale * a.vs);
    if (body.current) body.current.rotation.set(fallT >= 0 ? 0 : a.lean, 0, fallT >= 0 ? 0 : a.bank);
    // Sprint dust from the feet (local player only — others are invisible while moving).
    if (live && sprinting && a.speed > 2.5 && now - a.lastPuff > 90 && !reduced) {
      a.lastPuff = now;
      tmpV.set(Math.sin(a.facing), 0, Math.cos(a.facing)).multiplyScalar(-0.25);
      effectRuntime.manager?.puff(wx + tmpV.x, wz + tmpV.z, '#cbbfae', 2);
    }
    // World trail (presentation only): my own character while I move (the only one rendered in the
    // secret phase), the Lab preview, and duellists being dragged in the public Final Showdown.
    const trailSpeed = duellist ? duelDrag : Math.hypot(vx, vy);
    if ((live || (isMe && animPreview.active) || duellist) && fallT < 0 && trailSpeed > 0.3 && useSettings.getState().trails) {
      const tm = effectRuntime.manager?.trails;
      if (tm) {
        const dirX = duellist ? dragX : vx / (Math.hypot(vx, vy) || 1);
        const dirZ = duellist ? dragZ : vy / (Math.hypot(vx, vy) || 1);
        tm.emit(player.id, room.mapId, { x: wx, z: wz, dirX, dirZ, speed: trailSpeed, standing: standingFn(room.holes, size) }, dt);
      }
    }
    // Someone who already fell during the reveal stays gone for the rest of the round.
    const goneEarly = room.phase !== 'REVEAL' && room.phase !== 'MOVEMENT' && room.phase !== 'FREEZE' && !!room.reveal?.fellDuringMove.includes(player.id);
    g.visible = y > -14 && !goneEarly;
    // Crowded brawls (5+): only my own name tag above the block — the HUD lists every fighter.
    const crowded = !!br && br.fighters.length > 4 && !isMe;
    if (tag.current) tag.current.style.opacity = fallT > 0.25 || !g.visible || crowded ? '0' : String(showK);
    animateLimbs(refs.current, a.stride, a.amp, t, pose, pose === 'fall' ? 1 : pose === 'push' ? duelJab : panicK);
  });

  return (
    <>
    <mesh ref={blob} geometry={blobGeo} material={blobMat} renderOrder={1} />
    <group ref={group}>
      <group ref={body}>
        <CharacterModel color={player.color} refs={refs} shadows={shadows} />
      </group>
      <Html position={[0, 1.62, 0]} center zIndexRange={[30, 0]} style={{ pointerEvents: 'none' }}>
        <div ref={tag} className={`nametag${isMe ? ' me' : ''}${player.connected ? '' : ' dc'}`} style={{ borderColor: player.color }}>
          {player.isBot && <span className="tag-bot">BOT</span>}
          {player.name.replace(/^BOT /, '')}
        </div>
      </Html>
    </group>
    </>
  );
}

/** Simple idle/dancing characters for menus and the lobby (no game state). */
export function IdleCharacter({ color, position, dance = false, shadows }: { color: string; position: [number, number, number]; dance?: boolean; shadows: boolean }) {
  const refs = useRef<CharacterRefs>(emptyRefs());
  const g = useRef<THREE.Group>(null);
  const seed = useMemo(() => Math.random() * 100, []);
  useFrame(() => {
    const t = Date.now() / 1000 + seed;
    if (!g.current) return;
    const hop = dance ? Math.max(0, Math.sin(t * 3)) * 0.35 : 0;
    g.current.position.set(position[0], position[1] + hop, position[2]);
    g.current.rotation.y = dance ? Math.sin(t * 0.7) * 1.2 : Math.sin(t * 0.4) * 0.4;
    animateLimbs(refs.current, t * 9, dance && hop > 0.05 ? 0.6 : 0, t, dance && hop > 0.2 ? 'dance' : 'move');
  });
  return (
    <group ref={g}>
      <CharacterModel color={color} refs={refs} shadows={shadows} />
    </group>
  );
}
