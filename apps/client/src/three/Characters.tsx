import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { brawlArenaScale, brawlVisualScale, CEREMONY, DEFAULT_KILL_FX, DUEL_GAP, edgeDistance, type BrawlState, type KillEvent, type Loadout, type PublicPlayer, type PublicRoomState } from '@bb/shared';
import { avatarGeometry, lookFromIds, releaseAvatar, retainAvatar } from '../cosmetics/avatar';
import { movement } from '../game/movement';
import { serverNow, useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { COLLAPSE_BREAK_AT } from './Board';
import { cellToWorld, viewState } from './coords';
import { effectRuntime } from './effects/DestructionEffects';
import { pressFeedback } from '../game/showdownInput';
import { personalFx } from './effects/personal/runtime';
import { legGaitFor, motionFor } from '../cosmetics/motion';
import { gaitAmp, PoseBlend, strideRate } from './gait';
import { VictoryRig } from './victoryRig';
import { NameTagDom } from './nameTag';
import { INFECTED_RING_MAT, TEAM_RING_MATS, castStage, teamRingGeo } from './modeVisuals';
import { COSTUMES } from '../cosmetics/costumes';
import { avatarHook, flashAura, HandAura } from './handAura';
import { CostumeAmbient, costumeGlowGeometry, glowMat } from './costumeExtras';

/*
 * Characters: 5 draw calls each (+2 with wings): merged torso with vertex colours + 4 animated limbs,
 * one shared material, geometry shared per look (Party Royale cosmetics). All animation is procedural and purely visual — it never
 * changes speed, position or the hitbox (those come from the shared physics / server).
 */

const torsoMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
/** Blob contact shadow when real shadows are off (Low/Medium): keeps characters grounded. */
const blobGeo = new THREE.CircleGeometry(0.32, 20).rotateX(-Math.PI / 2);
const blobMat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.28, depthWrite: false });
/** P14.6 brawl markers: edge danger bar (on the block rim) and my own fighter's ring. */
const edgeBarGeo = new THREE.PlaneGeometry(0.34, 0.07).rotateX(-Math.PI / 2);
const meRingGeo = new THREE.RingGeometry(0.25, 0.32, 28).rotateX(-Math.PI / 2);
const EDGE_SAFE = new THREE.Color('#ffd23f');
const EDGE_DANGER = new THREE.Color('#ff1f3d');
/** Visual ring for crowded ring brawls (see PlayerAvatar); falls back to the server position for 2–4 fighters. */
export function brawlRingVisual(cell: readonly [number, number], angle: number, progress: number, n: number, px: number, py: number): [number, number] {
  if (n < 5) return [px, py];
  const rv = n >= 7 ? 0.35 : 0.33;
  const p = Math.min(progress, 1.15);
  const r = rv + p * (edgeDistance(angle) + 0.08 - rv); // 0.08 = the shared OVERHANG past the edge
  return [cell[0] + Math.cos(angle) * r, cell[1] + Math.sin(angle) * r];
}

export interface CharacterRefs {
  torso: THREE.Mesh | null;
  legL: THREE.Group | null;
  legR: THREE.Group | null;
  armL: THREE.Group | null;
  armR: THREE.Group | null;
  wingL?: THREE.Group | null;
  wingR?: THREE.Group | null;
}
const emptyRefs = (): CharacterRefs => ({ torso: null, legL: null, legR: null, armL: null, armR: null, wingL: null, wingR: null });

/**
 * A character: torso (body + head + face + hair + accessories merged, 1 draw call), 4 limbs and optional
 * wings — all with ONE shared vertex-colour material. `look` = equipped cosmetics (null = classic look in
 * the player colour). Geometry is shared per look (cosmetics/avatar.ts). Visual only.
 */
export function CharacterModel({ color, look, refs, shadows, auraKey }: { color: string; look?: Loadout | null; refs?: React.MutableRefObject<CharacterRefs>; shadows?: boolean; auraKey?: string }) {
  const geo = avatarGeometry(look ?? null, color);
  useLayoutEffect(() => {
    retainAvatar(geo.key);
    return () => releaseAvatar(geo.key);
  }, [geo.key]);
  const aura = look?.costume ? COSTUMES[look.costume.slice(look.costume.indexOf('.') + 1)]?.handAura : undefined;
  // Low quality: no separate self-lit glow mesh (one draw call less per costumed character; P14.12 / P14.13).
  const lowQ = useSettings((s) => s.quality === 'low');
  const glow = lowQ ? null : costumeGlowGeometry(look?.costume);
  const set = (k: keyof CharacterRefs) => (el: THREE.Object3D | null) => {
    if (refs) (refs.current as unknown as Record<string, THREE.Object3D | null>)[k] = el;
  };
  return (
    <group>
      <group ref={set('legL')} position={[-0.11, 0.36, 0]}>
        <mesh geometry={geo.legL} material={torsoMat} castShadow={shadows} />
      </group>
      <group ref={set('legR')} position={[0.11, 0.36, 0]}>
        <mesh geometry={geo.legR} material={torsoMat} castShadow={shadows} />
      </group>
      <mesh ref={set('torso')} geometry={geo.torso} material={torsoMat} castShadow={shadows}>
        {glow && <mesh geometry={glow} material={glowMat} />}
      </mesh>
      {look?.costume && <CostumeAmbient costume={look.costume} />}
      <group ref={set('armL')} position={[-0.3, 0.8, 0]}>
        <mesh geometry={geo.armL} material={torsoMat} castShadow={shadows} />
        {aura && <HandAura color={aura} auraKey={auraKey} side={-1} />}
      </group>
      <group ref={set('armR')} position={[0.3, 0.8, 0]}>
        <mesh geometry={geo.armR} material={torsoMat} castShadow={shadows} />
        {aura && <HandAura color={aura} auraKey={auraKey} side={1} />}
      </group>
      {geo.wingL && (
        <group ref={set('wingL')} position={[-0.06, 0.72, -0.17]}>
          <mesh geometry={geo.wingL} material={torsoMat} castShadow={shadows} />
        </group>
      )}
      {geo.wingR && (
        <group ref={set('wingR')} position={[0.06, 0.72, -0.17]}>
          <mesh geometry={geo.wingR} material={torsoMat} castShadow={shadows} />
        </group>
      )}
    </group>
  );
}

export type Pose = 'move' | 'freeze' | 'panic' | 'fall' | 'victory' | 'dance' | 'push' | 'teeter';

/** Limbs from a stride phase. amp: 0 idle … 0.55 walk … 0.8 run … 1.05 sprint. */
export function animateLimbs(r: CharacterRefs, stride: number, amp: number, t: number, pose: Pose, k = 0) {
  // Wings: gentle idle flap, faster when moving / falling (visual only).
  if (r.wingL || r.wingR) {
    const f = pose === 'fall' || pose === 'panic' || pose === 'teeter' ? 16 : 3 + amp * 7;
    const w = 0.35 + Math.sin(t * f) * (pose === 'fall' ? 0.5 : 0.12 + amp * 0.2);
    if (r.wingL) r.wingL.rotation.y = w;
    if (r.wingR) r.wingR.rotation.y = -w;
  }
  const swing = Math.sin(stride) * amp;
  const idle = 1 - Math.min(1, amp * 3);
  const breath = Math.sin(t * 2.2) * 0.05 * idle;
  if (r.torso) r.torso.scale.set(1, 1 + Math.sin(t * 2.2) * 0.012 * idle, 1); // breathing
  r.armL?.scale.set(1, 1, 1);
  r.armR?.scale.set(1, 1, 1);
  if (pose === 'victory' || pose === 'dance') {
    const wave = Math.sin(t * 10) * 0.25;
    if (r.armL) r.armL.rotation.set(Math.PI * 0.92 + wave, 0, -0.35);
    if (r.armR) r.armR.rotation.set(Math.PI * 0.92 - wave, 0, 0.35);
    if (r.legL) r.legL.rotation.x = pose === 'dance' ? swing : Math.sin(t * 10) * 0.25;
    if (r.legR) r.legR.rotation.x = pose === 'dance' ? -swing : -Math.sin(t * 10) * 0.25;
    return;
  }
  if (pose === 'push') {
    // Final Showdown: both arms locked forward on the opponent (k = press jab 0…1: the shove extends them a little
    // higher and alternates a hair so it reads as effort), a long braced back leg driving into the ground and a
    // bent front leg; both shuffle (foot drag) while the character is being moved.
    const jab = k;
    const alt = Math.sin(t * 9) * 0.05;
    if (r.armL) r.armL.rotation.set(-1.5 - jab * 0.3 + alt, 0, -0.1 - jab * 0.06);
    if (r.armR) r.armR.rotation.set(-1.5 - jab * 0.3 - alt, 0, 0.1 + jab * 0.06);
    const drag = Math.sin(stride) * amp;
    if (r.legL) r.legL.rotation.set(0.62 + jab * 0.12 + drag, 0, -0.06);
    if (r.legR) r.legR.rotation.set(-0.42 - drag, 0, 0.06);
    return;
  }
  if (pose === 'teeter') {
    // Pushed to the edge (k = 0…1 how close): the arms leave the opponent and windmill for balance, the back foot
    // digs in at the rim, the front leg comes up.
    const spin = t * 13;
    const arm = 1 - k * 0.6;
    if (r.armL) r.armL.rotation.set(-1.5 * arm + Math.sin(spin) * 1.3 * k, 0, -0.25 - 0.35 * k);
    if (r.armR) r.armR.rotation.set(-1.5 * arm + Math.sin(spin + Math.PI) * 1.3 * k, 0, 0.25 + 0.35 * k);
    if (r.legL) r.legL.rotation.set(0.55 + Math.sin(t * 20) * 0.08 * k, 0, -0.08);
    if (r.legR) r.legR.rotation.set(-0.4 - 0.45 * k + Math.sin(t * 9) * 0.15 * k, 0, 0.1);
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
  // move / freeze: arms counter-swing, pumped harder at sprint (knee drive). k = braking 0…1: a hard stop plants
  // the front foot forward, the back leg trails and the arms come forward for balance.
  const armAmp = amp > 0.9 ? 1.2 : 0.9;
  const brake = pose === 'move' ? k : 0;
  if (r.legL) r.legL.rotation.set(swing * (1 - brake) - 0.5 * brake, 0, 0);
  if (r.legR) r.legR.rotation.set(-swing * (1 - brake) + 0.3 * brake, 0, 0);
  if (r.armL) r.armL.rotation.set((-swing * armAmp + breath) * (1 - brake) - 0.7 * brake, 0, -0.06 - 0.2 * brake);
  if (r.armR) r.armR.rotation.set((swing * armAmp - breath) * (1 - brake) - 0.7 * brake, 0, 0.06 + 0.2 * brake);
}

const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
/** Keeps the point `p` above the feet fixed while the body pitches (flips rotate about the hips, not the feet). */
export function pivotPitch(body: THREE.Object3D, p: number) {
  const th = body.rotation.x;
  body.position.y += p - p * Math.cos(th);
  body.position.z -= p * Math.sin(th);
}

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
/**
 * Whose hand aura flares for a kill (P14.15 security): a PUBLIC killer (brawl / Final Showdown winner, already known
 * to everyone) for everyone; an attack's killer is the secret destroyer, so only the destroyer's own client flares
 * its own hands. Never derives a killer from anything else.
 */
export function auraFlareFor(kill: KillEvent, priv: { role?: string | null; killFx?: string | null } | null | undefined, playerId: string | null | undefined): string | null {
  if (kill.killerId) return kill.killerId;
  if (kill.reason === 'attack' && priv?.role === 'destroyer' && playerId && priv.killFx === kill.fx) return playerId;
  return null;
}

/** The server's kill event for a falling player: the round's collapse, or their brawl / Final Showdown. */
export function killEventFor(room: PublicRoomState, playerId: string, brawl?: BrawlState): KillEvent | null {
  if (brawl) return brawl.kills?.find((k) => k.victimId === playerId) ?? null;
  if (room.phase === 'DANGER' || room.phase === 'COLLAPSE' || room.phase === 'ROUND_RESULT') return room.destruction?.kills?.find((k) => k.victimId === playerId) ?? null;
  return null;
}

const freshAnim = () => ({ facing: 0, turnVel: 0, stride: 0, amp: 0, speed: 0, lean: 0, leanVel: 0, burst: 0, brake: 0, wasSprint: false, bank: 0, lastSpeed: 0, fallStart: 0, lastPuff: 0, revealedRound: -1, frozenStride: 0, duelKey: '', dx: 0, dy: 0, presses: 0, jabAt: 0, panicAt: 0, vs: 1, fxKey: '', fxOn: false });

export function PlayerAvatar({ player, size, isMe, shadows }: { player: PublicPlayer; size: number; isMe: boolean; shadows: boolean }) {
  const refs = useRef<CharacterRefs>(emptyRefs());
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const tagAnchor = useRef<THREE.Object3D>(null);
  const tagDom = useMemo(() => new NameTagDom(), []);
  const tagTarget = useThree((s) => ((s.events.connected as Node | undefined) ?? s.gl.domElement.parentNode) as Node | null);
  useLayoutEffect(() => {
    tagDom.attach(tagTarget);
    return () => tagDom.detach();
  }, [tagDom, tagTarget]);
  useLayoutEffect(() => tagDom.set({ name: player.name, isBot: player.isBot, isMe, connected: player.connected, color: player.color }), [tagDom, player.name, player.isBot, isMe, player.connected, player.color]);
  const blob = useRef<THREE.Mesh>(null);
  const anim = useRef(freshAnim());
  const blend = useRef(new PoseBlend());
  const rig = useMemo(() => new VictoryRig(), []);
  const edgeBar = useRef<THREE.Mesh>(null);
  const meRing = useRef<THREE.Mesh>(null);
  const edgeMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), []);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: player.color, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }), [player.color]);
  useLayoutEffect(() => () => edgeMat.dispose(), [edgeMat]);
  useLayoutEffect(() => () => ringMat.dispose(), [ringMat]);
  useLayoutEffect(() => () => rig.dispose(), [rig]);
  // Per-match state is reset when a new match starts (the avatar stays mounted between matches).
  const seenMatch = useRef<number | null>(null);
  // P15 Infection: an avatar that (re)appears at a round start is a respawn → one materialize effect.
  const mountedAt = useRef(Date.now());
  const spawnFx = useRef('');
  const seed = useMemo(() => Math.random() * 10, []);
  const lookKey = player.look?.join('|') ?? '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const look = useMemo(() => lookFromIds(player.look), [lookKey]);
  const emoteAt = useGame((s) => s.emotes[player.id] ?? 0);
  useLayoutEffect(() => {
    avatarHook.costumes.set(player.name, look?.costume ?? null);
    return () => void avatarHook.costumes.delete(player.name);
  }, [player.name, look]);

  useFrame((_, dtRaw) => {
    const g = group.current;
    const st = useGame.getState();
    const room = st.room;
    if (!g || !room || !player.position) return;
    const dt = Math.min(dtRaw, 0.05);
    if (seenMatch.current !== room.matchId) {
      if (seenMatch.current !== null) anim.current = { ...freshAnim(), facing: anim.current.facing };
      seenMatch.current = room.matchId;
    }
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
    // P15 multi-winner stage (team / infection win, tournament podium): the cast stands in a row on the board.
    const stage = room.phase === 'GAME_OVER' ? castStage(room, size) : null;
    const onStage = stage?.slots.get(player.id);
    let stageLift = 0;
    if (onStage) {
      px = onStage.x;
      py = onStage.y;
      stageLift = onStage.lift;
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
    // P14.9 reaction: survivors right next to the break flinch for a moment (arms up). Uses only public data
    // (targets are public from DANGER; positions are public outside the secret phase).
    if (!doomed && room.phase === 'COLLAPSE' && room.destruction && pose === 'move') {
      const tf = elapsed / 1000 - COLLAPSE_BREAK_AT;
      if (tf >= 0 && tf < 0.55 && room.destruction.targets.some((c) => Math.hypot(c[0] - px, c[1] - py) < 1.6)) {
        pose = 'panic';
        panicK = 0.32 * (1 - tf / 0.55);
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
    let pushAgainst = 0;
    let edgeShown = false;
    if (meRing.current) meRing.current.visible = false;
    let duelFace: number | null = null;
    let duelDrag = 0;
    let dragX = 1;
    let dragZ = 0;
    if (br && bf) {
      // P14.6 crowded ring brawls (5+): the fighters stand on a slightly larger visual ring so they do not pile up in
      // the middle (presentation only — the server positions and hitboxes are untouched); at progress 1 the visual
      // position is exactly the server's edge position, so how close someone is to the edge reads the same.
      const S = brawlArenaScale(room.matchMode, br.fighters.length);
      if (S > 1) {
        // Brawl Royale arena: the same server ring / duel, drawn S× larger around the block centre (the loser of a
        // duel at |offset| = 1 ends just past the island's edge, like on a single block).
        const duelPair = dd ?? (br.fighters.length === 2 ? { a: br.fighters[0].id, offset: 0 } : null);
        if (duelPair) {
          const travel = 0.5 * S - DUEL_GAP / 2 + 0.06;
          px = br.cell[0] + duelPair.offset * travel + (player.id === duelPair.a ? -DUEL_GAP / 2 : DUEL_GAP / 2);
          py = br.cell[1];
        } else {
          const [rx, ry] = brawlRingVisual(br.cell, bf.angle, bf.progress, Math.max(5, br.fighters.length), px, py);
          px = br.cell[0] + (rx - br.cell[0]) * S;
          py = br.cell[1] + (ry - br.cell[1]) * S;
        }
      } else if (br.stage !== 'duel' && !bf.out) [px, py] = brawlRingVisual(br.cell, bf.angle, bf.progress, br.fighters.length, px, py);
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
      // Edge danger marker: a bar on the block's rim behind each fighter, yellow → red and pulsing as they are pushed
      // toward it (everyone sees everyone's danger; it only shows public brawl state).
      if (edgeBar.current && lost < 0 && room.phase !== 'FINAL_RESULT') {
        const ang = Math.atan2(outY, outX);
        const d = edgeDistance(ang) * brawlArenaScale(room.matchMode, br.fighters.length) - 0.035;
        const [cx, , cz] = cellToWorld(br.cell, size);
        const danger = Math.max(0, Math.min(1, against));
        edgeBar.current.visible = true;
        edgeBar.current.position.set(cx + outX * d, 0.018, cz + outY * d);
        edgeBar.current.rotation.set(0, -(ang + Math.PI / 2), 0);
        edgeBar.current.scale.set((br.stage === 'duel' ? 1.6 : 1) * (brawlArenaScale(room.matchMode, br.fighters.length) > 1 ? 1.8 : 1), 1, 1 + danger * 0.6);
        edgeMat.color.copy(EDGE_SAFE).lerp(EDGE_DANGER, danger);
        edgeMat.opacity = (0.22 + 0.7 * danger) * (danger > 0.7 && !reduced ? 0.75 + 0.25 * Math.sin(t * 14) : 1);
        edgeShown = true;
      }
      if (meRing.current) meRing.current.visible = isMe && lost < 0;
      if (lost >= 0) {
        // Out: shoved past the edge (comic stumble), then falls into the void.
        px += outX * Math.min(0.45, lost * 1.6);
        py += outY * Math.min(0.45, lost * 1.6);
        fallT = Math.max(0, lost - 0.12);
      } else if (room.phase !== 'FINAL_RESULT') {
        pose = room.phase === 'FINAL_DUEL' || elapsed > 1500 ? 'push' : 'move';
        pushAgainst = Math.max(0, against);
        if (room.phase === 'FINAL_DUEL' && against > 0.62) {
          // Teetering at the edge: wobble, arms windmill, leaning back over the rim (more the closer it gets).
          if (!reduced) {
            px += Math.sin(t * 38) * 0.01 * against * Math.abs(outY || 1);
            py += Math.sin(t * 38) * 0.01 * against * Math.abs(outX);
          }
          pose = 'teeter';
          panicK = Math.min(1, (against - 0.62) / 0.33);
        }
      }
      const outward = dragX * outX + dragZ * outY > 0;
      if (room.phase === 'FINAL_DUEL' && lost < 0 && duelDrag > 0.05 && outward && now - a.lastPuff > 110 && !reduced) {
        a.lastPuff = now;
        const [fx, , fz] = cellToWorld([px + outX * 0.12, py + outY * 0.12], size);
        effectRuntime.manager?.puff(fx, fz, '#cbbfae', 2);
      }
    }
    if (edgeBar.current && !edgeShown) edgeBar.current.visible = false;
    // Personal elimination effect: only for SERVER-CONFIRMED eliminations (attack break, reveal of a fall,
    // brawl / showdown out) — never for my own local prediction during the secret movement. The effect draws
    // its own copy of the character; the normal avatar is hidden while it plays. Budget full → classic fall.
    // Kill Effects: the effect comes from the SERVER's kill event for this victim (the killer's equipped effect,
    // or the standard fall for edge falls, shrink, self-hits and brawl outs nobody decided). The victim's own
    // equipped effect is never used for their own elimination.
    const confirmed = fallT >= 0 && !live && !(isMe && animPreview.active);
    const kill = confirmed ? killEventFor(room, player.id, br) : null;
    if (kill && kill.fx !== DEFAULT_KILL_FX && personalFx.has(kill.fx)) {
      const key = `${room.matchId}:${room.round}:${player.id}`;
      if (a.fxKey !== key) {
        a.fxKey = key;
        const [wx, , wz] = cellToWorld([px, py], size);
        a.fxOn = personalFx.play({ key, id: kill.fx, look, color: player.color, x: wx, z: wz, rotY: a.facing, startAt: performance.now() - Math.max(0, fallT) * 1000 });
        // The killer's hands flare up as the spell lands (costumes with a hand aura). A public killer (brawl /
        // Final Showdown) for everyone; an attack's killer is the secret destroyer → only on their own screen.
        const flareKey = auraFlareFor(kill, st.priv, st.playerId);
        if (flareKey) flashAura(flareKey);
      }
    } else if (fallT < 0) a.fxOn = false;
    if (fallT >= 0) pose = 'fall';
    // Victory Ceremony: the winner stands facing the camera, then plays the equipped victory clip from its
    // start at CEREMONY.clipStartMs (same timeline on every client; the server sends the clip length).
    // (A team / podium stage: every character on it plays their OWN victory on the same timeline.)
    const stageWinner = stage ? !!onStage : room.gameOver?.winnerId === player.id;
    const cer = room.phase === 'GAME_OVER' && stageWinner ? room.gameOver!.ceremony : undefined;
    const clipT = cer ? (elapsed - CEREMONY.clipStartMs) / 1000 : 0;
    const victory =
      (room.phase === 'GAME_OVER' && stageWinner && (!cer || clipT >= 0)) || (room.phase === 'FINAL_RESULT' && !!br?.result?.winnerId && br.result.winnerId === player.id && elapsed > 600);
    const camFace = Math.atan2(-viewState.forward.x, -viewState.forward.z);
    if (cer && clipT < 0) a.facing += angleDiff(a.facing, camFace) * Math.min(1, dt * 8);
    // Brawl-only presentation scale so 3–10 characters fit on one block (hitboxes are untouched), eased back after.
    const vsTarget = br ? (brawlArenaScale(room.matchMode, br.fighters.length) > 1 ? 1 : brawlVisualScale(br.fighters.length)) : 1;
    a.vs += (vsTarget - a.vs) * Math.min(1, dt * 4);
    if (victory) pose = 'victory';

    // Gait (P14.2): separate acceleration / deceleration smoothing so starts are snappy and stops are soft; the leg
    // cadence follows the ground speed so the planted foot keeps pace with the ground (no foot sliding).
    const speed = Math.hypot(vx, vy);
    const rate = speed > a.speed ? 14 : 8;
    const prevSpeed = a.speed;
    a.speed += (speed - a.speed) * Math.min(1, dt * rate);
    const targetAmp = gaitAmp(a.speed, sprinting);
    a.amp += (targetAmp - a.amp) * Math.min(1, dt * (targetAmp > a.amp ? 12 : 7));
    // Sprint start: a short forward burst; hard stop from a run: brake stance (front foot planted, arms forward).
    if (sprinting && !a.wasSprint && a.speed > 1) a.burst = 1;
    a.wasSprint = sprinting;
    a.burst = Math.max(0, a.burst - dt * 3.2);
    const decel = (prevSpeed - a.speed) / Math.max(dt, 1e-3);
    const braking = pose === 'move' && speed < 0.1 && prevSpeed > 1.6 && decel > 6;
    a.brake = braking ? Math.min(1, a.brake + dt * 10) : Math.max(0, a.brake - dt * 4);
    if (pose === 'freeze') {
      // Freeze: hold the mid-step pose instead of snapping to idle.
      a.amp *= Math.max(0, 1 - dt * 3);
    } else {
      const lg = legGaitFor(look, a.amp > 0.9);
      a.stride += dt * (a.speed > 0.05 ? strideRate(a.speed, Math.max(a.amp, targetAmp), lg.gain, lg.phase) : 0);
    }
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
    // Push: lean hard into the rival (more on each shove, more when being driven back); teeter: thrown back over the
    // rim. Move: forward with speed + acceleration, a burst at the sprint start, back on a hard stop.
    // Crowded ring brawls (5+): much less lean so the heads do not meet in the middle of the block.
    const crowdLean = br && br.stage !== 'duel' && br.fighters.length >= 5 && brawlArenaScale(room.matchMode, br.fighters.length) === 1 ? 0.3 : 1;
    const leanTarget =
      pose === 'push'
        ? (0.2 + duelJab * 0.12 + pushAgainst * 0.1) * crowdLean
        : pose === 'teeter'
          ? (0.12 - panicK * 0.32 + (reduced ? 0 : Math.sin(t * 8) * 0.07 * panicK)) * crowdLean
          : pose === 'move'
            ? (sprinting ? 0.32 : 0.12) * Math.min(1, a.speed / 2.6) + THREE.MathUtils.clamp(accel * 0.012, -0.1, 0.1) + a.burst * 0.14 - a.brake * 0.16
            : 0;
    // A light spring instead of plain smoothing: the body overshoots a touch and settles (felt starts / stops).
    a.leanVel += ((leanTarget - a.lean) * 140 - a.leanVel * 17) * dt;
    a.lean += a.leanVel * dt;
    if (Math.abs(a.lean) > 0.8) (a.lean = Math.sign(a.lean) * 0.8), (a.leanVel = 0);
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
      const cheer = !look?.victory || look.victory === 'victory.cheer';
      if (cer && !cheer) {
        // A styled victory clip does its own body motion; keep the winner turned to the camera.
        a.facing += angleDiff(a.facing, camFace) * Math.min(1, dt * 8);
      } else if (cer) {
        // Default "Cheer": jump for joy with one full turn per clip, starting and ending face-on.
        y = reduced ? 0 : Math.abs(Math.sin(clipT * 5)) * 0.45;
        a.facing = camFace + (reduced ? 0 : ((clipT % 3) / 3) * Math.PI * 2);
      } else {
        y = reduced ? 0 : Math.abs(Math.sin(t * 5)) * 0.45;
        a.facing += dt * 1.6;
      }
    }
    // Infection respawn: the avatar mounted right at this round's observation start → materialize once.
    if (room.infection && player.infected && room.phase === 'ROLE_ASSIGNMENT' && room.round > 1 && now - mountedAt.current < 700 && spawnFx.current !== `${room.matchId}:${room.round}`) {
      spawnFx.current = `${room.matchId}:${room.round}`;
      effectRuntime.manager?.materialize(wx, wz, '#7dff4f');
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
    g.position.set(wx, y + stageLift, wz);
    if (blob.current) {
      blob.current.position.set(wx, 0.012, wz);
      blob.current.visible = !shadows && fallT < 0 && g.visible !== false;
      blob.current.scale.setScalar(Math.max(0.4, 1 - Math.max(0, y) * 0.8) * scale);
    }
    g.rotation.set(rx, a.facing, rz);
    g.scale.setScalar(scale * a.vs);
    // Cosmetic motion style (walk / run / push / victory / emote): visual pose offsets only.
    // No emotes over the ceremony (the server refuses them then, this also covers stale ones).
    const emoting = !!emoteAt && now - emoteAt < 3000 && (room.phase === 'LOBBY' || (room.phase === 'GAME_OVER' && !(room.gameOver?.ceremony && elapsed < room.gameOver.ceremony.ms)));
    // Costume idles / walk styles only while really standing or moving (never over panic, teeter, freeze, brake).
    const mAnim = emoting ? 'emote' : victory ? 'victory' : pose === 'push' ? 'push' : pose !== 'move' || a.brake > 0.05 ? 'elim' : a.amp > 0.9 ? 'run' : a.amp > 0.05 ? 'walk' : 'idle';
    const styled = fallT >= 0 ? {} : motionFor(look).apply({ anim: mAnim, t: victory && cer ? clipT : t, stride: a.stride, amp: a.amp, el: emoting ? (now - emoteAt) / 1000 : victory && cer ? clipT : elapsed / 1000, k: duelJab, wx, wz });
    if (body.current) {
      body.current.rotation.set((fallT >= 0 ? 0 : a.lean) + (styled.pitch ?? 0), styled.yaw ?? 0, (fallT >= 0 ? 0 : a.bank) + (styled.roll ?? 0));
      // The shove: the upper body lunges a few cm into the rival (inside the model; the position is the server's).
      body.current.position.set(styled.x ?? 0, styled.y ?? 0, (styled.z ?? 0) + (pose === 'push' && !reduced ? duelJab * 0.05 * crowdLean : 0));
      if (styled.pivot) pivotPitch(body.current, styled.pivot);
    }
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
        const personal = look?.trail && look.trail !== 'trail.world' ? look.trail.slice(6) : null;
        tm.emit(player.id, room.mapId, { x: wx, z: wz, dirX, dirZ, speed: trailSpeed, standing: standingFn(room.holes, size) }, dt, personal);
      }
    }
    // Someone who already fell during the reveal stays gone for the rest of the round.
    const goneEarly = room.phase !== 'REVEAL' && room.phase !== 'MOVEMENT' && room.phase !== 'FREEZE' && !!room.reveal?.fellDuringMove.includes(player.id);
    g.visible = y > -14 && !goneEarly && !(a.fxOn && fallT >= 0);
    // During a stage ceremony only the cast is on the board (nobody hides a winner).
    if (stage && !onStage && room.gameOver?.ceremony && elapsed < room.gameOver.ceremony.ms) g.visible = false;
    // Crowded brawls (5+): only my own name tag above the block — the HUD lists every fighter.
    const crowded = !!br && br.fighters.length > 4 && !isMe;
    // Ceremony: the banner names the winner; floating name tags would sit on the crown / props.
    const ceremonyOn = room.phase === 'GAME_OVER' && !!room.gameOver?.ceremony && elapsed < room.gameOver.ceremony.ms;
    tagDom.tag.style.opacity = fallT > 0.25 || !g.visible || crowded || ceremonyOn ? '0' : String(showK);
    animateLimbs(refs.current, a.stride, a.amp, t, emoting ? 'move' : pose, pose === 'fall' ? 1 : pose === 'push' ? duelJab : pose === 'move' ? a.brake : panicK);
    styled.limbs?.(refs.current);
    // Pose changes ease over ~0.16 s instead of snapping (fall starts faster so the drop still reads as sudden).
    const rr = refs.current;
    blend.current.apply([rr.armL, rr.armR, rr.legL, rr.legR, body.current], `${emoting ? 'emote' : pose}|${mAnim}`, dt, pose === 'fall' ? 0.1 : 0.16);
    // Victory props (crown, throne, fireworks, cannons, trophy, badge) during the ceremony clip only.
    rig.update(victory && cer && clipT >= 0 ? (look?.victory ?? null) : null, clipT, rr, body.current, { reduced, flash: useSettings.getState().reducedFlashing ? 0.35 : 1 });
  });
  // Name tag after the avatar has moved this frame (registered second → runs second).
  useFrame((state) => {
    if (tagAnchor.current) tagDom.update(tagAnchor.current, state.camera, state.size.width, state.size.height);
  });

  return (
    <>
    <mesh ref={blob} geometry={blobGeo} material={blobMat} renderOrder={1} />
    <mesh ref={edgeBar} geometry={edgeBarGeo} material={edgeMat} visible={false} renderOrder={2} />
    <group ref={group}>
      <mesh ref={meRing} geometry={meRingGeo} material={ringMat} position={[0, 0.02, 0]} visible={false} renderOrder={2} />
      {/* P15: team colour / infected ring (public; avatars of others are never drawn during the secret phase). */}
      {player.team && <mesh geometry={teamRingGeo} material={TEAM_RING_MATS[player.team]} position={[0, 0.016, 0]} renderOrder={2} />}
      {player.infected && <mesh geometry={teamRingGeo} material={INFECTED_RING_MAT} position={[0, 0.018, 0]} renderOrder={2} />}
      <group ref={body}>
        <CharacterModel color={player.color} look={look} refs={refs} shadows={shadows} auraKey={player.id} />
      </group>
      <object3D ref={tagAnchor} position={[0, 1.62, 0]} />
      <primitive object={rig.group} />
    </group>
    </>
  );
}

/** Simple idle/dancing characters for menus and the lobby (no game state). `emoteAt` plays the look's emote. */
export function IdleCharacter({ color, look, position, dance = false, shadows, emoteAt = 0 }: { color: string; look?: Loadout | null; position: [number, number, number]; dance?: boolean; shadows: boolean; emoteAt?: number }) {
  const refs = useRef<CharacterRefs>(emptyRefs());
  const g = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const seed = useMemo(() => Math.random() * 100, []);
  const blend = useRef(new PoseBlend(0.2));
  useFrame((_, dtRaw) => {
    const t = Date.now() / 1000 + seed;
    if (!g.current) return;
    const emoting = emoteAt > 0 && Date.now() - emoteAt < 3000;
    const hop = dance && !emoting ? Math.max(0, Math.sin(t * 3)) * 0.35 : 0;
    g.current.position.set(position[0], position[1] + hop, position[2]);
    g.current.rotation.y = emoting ? 0.6 : dance ? Math.sin(t * 0.7) * 1.2 : Math.sin(t * 0.4) * 0.4;
    animateLimbs(refs.current, t * 9, dance && hop > 0.05 ? 0.6 : 0, t, dance && hop > 0.2 ? 'dance' : 'move');
    const st = emoting ? motionFor(look ?? null).apply({ anim: 'emote', t, stride: t * 9, amp: 0, el: (Date.now() - emoteAt) / 1000, wx: position[0], wz: position[2] }) : {};
    if (body.current) {
      body.current.position.set(0, st.y ?? 0, 0);
      body.current.rotation.set(st.pitch ?? 0, st.yaw ?? 0, st.roll ?? 0);
    }
    st.limbs?.(refs.current);
    const r = refs.current;
    blend.current.apply([r.armL, r.armR, r.legL, r.legR, body.current], emoting ? 'emote' : 'idle', Math.min(dtRaw, 0.05));
  });
  return (
    <group ref={g}>
      <group ref={body}>
        <CharacterModel color={color} look={look} refs={refs} shadows={shadows} />
      </group>
    </group>
  );
}
