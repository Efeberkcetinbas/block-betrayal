import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_LOADOUT, MAP_IDS, victoryClipMs, type Loadout } from '@bb/shared';
import { useUi } from '../store/ui';
import { useProfile } from '../store/profile';
import { animateLimbs, CharacterModel, pivotPitch, type CharacterRefs, type Pose } from './Characters';
import { flashAura } from './handAura';
import { Environment } from './Environment';
import { legGaitFor, motionFor } from '../cosmetics/motion';
import { gaitAmp, PoseBlend, strideRate } from './gait';
import { VictoryRig } from './victoryRig';
import { personalFx } from './effects/personal/runtime';
import { PersonalEffects } from './effects/personal/PersonalEffects';
import { PERSONAL_TRAILS, TRAIL_THEMES } from './effects/trails';
import { useSettings } from '../store/settings';

/**
 * Avatar Studio / Shop / Locker preview: one character on a pedestal, rotatable 360°, playing the
 * chosen animation (idle, walk, run, sprint, push, elimination, victory, emote). Local preview only —
 * nothing here is sent anywhere.
 */
const pedestalTop = new THREE.MeshStandardMaterial({ color: '#4fbf6a', roughness: 0.8 });
const pedestalSide = new THREE.MeshStandardMaterial({ color: '#7a5634', roughness: 0.9 });
const rimMat = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.55 });

/** Where the avatar sits on screen for each out-of-room screen (fractions of the viewport) and how big. */
export function framingFor(screen: string, w: number, h: number): { fx: number; fy: number; zoom: number } {
  const narrow = w <= 860 || h <= 560; // same breakpoints as the CSS (phones, also in landscape)
  if (screen === 'home' || screen === 'profile') {
    if (narrow && w > h) return { fx: 0.83, fy: 0.55, zoom: Math.min(h / 4.4, w / 6.4) }; // phone landscape: beside the menu
    if (narrow) return { fx: 0.5, fy: 0.24, zoom: Math.min(h / 8.5, w / 3.4) };
    if (screen === 'home') return { fx: 0.54, fy: 0.57, zoom: Math.min(h / 3.9, w / 4.7) }; // P14.7: bigger hero
    return { fx: 0.74, fy: 0.55, zoom: Math.min(h / 4.2, w / 5) };
  }
  // P14.7: studio / shop / locker on phones — keep the avatar clear of the tabs, buttons and item panel.
  if (narrow && w > h) return { fx: 0.26, fy: 0.5, zoom: Math.min(h / 3.3, w / 6.2) };
  if (narrow) return { fx: 0.5, fy: 0.33, zoom: Math.min(h / 6.4, w / 2.9) };
  return { fx: 0.5, fy: 0.5, zoom: Math.min(h / 3.6, w / 2.6) };
}

function StudioCamera() {
  const { camera, size } = useThree();
  useEffect(() => {
    const cam = camera as THREE.OrthographicCamera;
    const prev = { pos: cam.position.clone(), zoom: cam.zoom };
    return () => {
      cam.position.copy(prev.pos);
      cam.zoom = prev.zoom;
      cam.clearViewOffset();
      cam.lookAt(0, 0, 0);
      cam.updateProjectionMatrix();
    };
  }, [camera]);
  const last = useRef('');
  useFrame(() => {
    const cam = camera as THREE.OrthographicCamera;
    cam.position.set(3.4, 2.6, 11);
    cam.lookAt(0, 0.42, 0);
    const ui = useUi.getState();
    const f = framingFor(ui.screen, size.width, size.height);
    if (ui.screen !== 'home' && ui.screen !== 'profile') f.zoom *= ui.zoom;
    // Kill Effect preview: a wider, higher view so the target's whole effect (UFO beams, portals…) fits.
    if (ui.anim === 'elim' && ui.screen !== 'home' && ui.screen !== 'profile') {
      f.zoom *= 0.7;
      cam.lookAt(0, 0.95, 0);
    }
    const key = `${f.zoom.toFixed(1)}|${f.fx}|${f.fy}|${size.width}|${size.height}|${ui.anim === 'elim'}`;
    if (key !== last.current) {
      last.current = key;
      cam.zoom = f.zoom;
      // Places the avatar at (fx, fy) of the screen (home / profile put it beside the menu panels).
      if (f.fx === 0.5 && f.fy === 0.5) cam.clearViewOffset();
      else cam.setViewOffset(size.width, size.height, -(f.fx - 0.5) * size.width, (0.5 - f.fy) * size.height, size.width, size.height);
      cam.updateProjectionMatrix();
    }
  });
  return null;
}

/** Trail preview on the pedestal: particles behind the feet as if running (personal or world theme). */
let trailAcc = 0;
function emitPreviewTrail(look: Loadout, rot: number, dt: number) {
  const m = personalFx.manager;
  if (!m) return;
  const key = look.trail && look.trail !== 'trail.world' ? look.trail.slice(6) : null;
  const th = (key && PERSONAL_TRAILS[key]) || TRAIL_THEMES.grass;
  trailAcc += dt * th.perBlockSprint * 3.2;
  const dirX = Math.sin(rot);
  const dirZ = Math.cos(rot);
  while (trailAcc >= 1) {
    trailAcc -= 1;
    const r = Math.random;
    const side = (r() - 0.5) * 2 * th.spread;
    const back = 0.18 + r() * 0.3;
    m.smoke.spawn({
      x: -dirX * back - dirZ * side,
      y: th.y ?? 0.04,
      z: -dirZ * back + dirX * side,
      vx: -dirX * 0.8 + (r() - 0.5) * 0.3,
      vy: th.vy[0] + (th.vy[1] - th.vy[0]) * r(),
      vz: -dirZ * 0.8 + (r() - 0.5) * 0.3,
      life: th.life[0] + (th.life[1] - th.life[0]) * r(),
      size: th.size[0],
      sizeEnd: th.size[1],
      color: th.cycle ? ['#ff4040', '#ff9f1c', '#ffd23f', '#3ddc84', '#3d8bff', '#b46bff'][Math.floor(performance.now() / 90) % 6] : th.colors[Math.floor(r() * th.colors.length)],
      colorEnd: th.colorEnd,
      alpha: th.alpha,
      alphaEnd: 0,
      gravity: th.gravity,
      drag: th.drag,
      shape: th.shape,
    });
  }
}

/** Kill Effect preview: the "training target" the effect is played on (your avatar is the attacker). */
const TARGET_LOOK: Loadout = { ...DEFAULT_LOADOUT, skin: 'skin.sky', top: 'top.hoodie' };
const TARGET_X = 0.52;
const ATTACKER_X = -0.42;
const KILL_HIT_AT = 0.6;
const targetRingGeo = new THREE.TorusGeometry(0.3, 0.03, 6, 28).rotateX(Math.PI / 2);
const targetRingMat = new THREE.MeshBasicMaterial({ color: '#ff4f62', transparent: true, opacity: 0.85 });

function StudioAvatar({ look }: { look: Loadout }) {
  const refs = useRef<CharacterRefs>({ torso: null, legL: null, legR: null, armL: null, armR: null });
  const tRefs = useRef<CharacterRefs>({ torso: null, legL: null, legR: null, armL: null, armR: null });
  const outer = useRef<THREE.Group>(null);
  const atk = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const target = useRef<THREE.Group>(null);
  const tBody = useRef<THREE.Group>(null);
  const blend = useRef(new PoseBlend(0.18));
  const rig = useMemo(() => new VictoryRig(), []);
  useEffect(() => () => rig.dispose(), [rig]);
  const st = useRef({ stride: 0, started: performance.now(), nonce: -1, rot: useUi.getState().rot, fxFired: false, flashed: false, hitAt: 0, x: 0, tShow: 0 });
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const ui = useUi.getState();
    const s = st.current;
    if (ui.animNonce !== s.nonce) {
      s.nonce = ui.animNonce;
      s.started = performance.now();
      s.fxFired = false;
      s.flashed = false;
    }
    const t = performance.now() / 1000;
    const el = (performance.now() - s.started) / 1000;
    s.rot += (ui.rot - s.rot) * Math.min(1, dt * 10);
    if (!outer.current || !body.current) return;
    outer.current.rotation.y = s.rot;
    const m = motionFor(look);
    let pose: Pose = 'move';
    let amp = 0;
    let k = 0;
    let y = 0;
    let lean = 0;
    let visible = true;
    body.current.rotation.set(0, 0, 0);
    switch (ui.anim) {
      case 'trail':
      case 'walk':
      case 'run':
      case 'sprint': {
        // Same gait as in a match (P14.2): walking / normal / sprint speeds of the default world → same cadence.
        const v = ui.anim === 'walk' ? 1.6 : ui.anim === 'sprint' ? 4.05 : 2.7;
        amp = gaitAmp(v, ui.anim === 'sprint');
        if (ui.anim === 'trail') emitPreviewTrail(look, s.rot, dt);
        const lg = legGaitFor(look, ui.anim !== 'walk');
        s.stride += dt * strideRate(v, amp, lg.gain, lg.phase);
        y = Math.abs(Math.sin(s.stride)) * 0.04 * amp;
        lean = ui.anim === 'sprint' ? 0.18 : ui.anim === 'run' ? 0.08 : 0;
        break;
      }
      case 'push':
        pose = 'push';
        k = Math.pow(Math.max(0, Math.sin(t * 11)), 6);
        s.stride += dt * 3;
        amp = 0.15;
        lean = 0.12;
        break;
      case 'elim': {
        // Kill Effect preview: YOU (attacker) knock the target; the target is eliminated with YOUR equipped
        // effect, then respawns. Replay = press the button again.
        pose = el < KILL_HIT_AT ? 'push' : 'move';
        k = el < KILL_HIT_AT ? Math.pow(Math.max(0, Math.sin((el / KILL_HIT_AT) * Math.PI)), 3) : 0;
        lean = el < KILL_HIT_AT ? 0.12 : 0;
        if (el >= KILL_HIT_AT - 0.25 && !s.flashed) {
          s.flashed = true;
          flashAura('studio'); // the attacker's hands flare as the spell is cast (costumes with a hand aura)
        }
        if (el >= KILL_HIT_AT && !s.fxFired && target.current) {
          const r = personalFx.preview(look.elimFx, target.current, TARGET_LOOK);
          if (r === 'pending') break; // effect code still downloading: wait, then hit
          s.fxFired = true;
          s.hitAt = performance.now();
          if (r !== true) s.hitAt = -s.hitAt; // classic fall (standard)
        }
        const dur = look.elimFx && personalFx.has(look.elimFx) ? personalFx.previewDuration(look.elimFx) : 1.4;
        const since = s.fxFired ? (performance.now() - Math.abs(s.hitAt)) / 1000 : -1;
        if (since > dur + 2.2) ui.play('idle'); // the target stays respawned for a moment
        break;
      }
      case 'victory':
        pose = 'victory';
        // The default cheer hops; styled victories move the body themselves. Full clip length, like the ceremony.
        if (!look.victory || look.victory === 'victory.cheer') y = Math.max(0, Math.sin(t * 6)) * 0.12;
        if (el > victoryClipMs(look.victory) / 1000 + 0.3) ui.play('idle');
        break;
      case 'emote':
        pose = 'dance';
        amp = 0.6;
        s.stride += dt * 9;
        y = Math.max(0, Math.sin(t * 6)) * 0.08;
        if (el > 3) ui.play('idle');
        break;
      default:
        break;
    }
    // Attacker / target layout for the Kill Effect preview (eases in and out).
    const killing = ui.anim === 'elim';
    s.x += ((killing ? ATTACKER_X : 0) - s.x) * Math.min(1, dt * 8);
    if (atk.current) {
      atk.current.position.x = s.x;
      atk.current.rotation.y = (s.x / ATTACKER_X) * (Math.PI / 2); // turned toward the target
    }
    if (target.current && tBody.current) {
      const since = s.fxFired ? (performance.now() - Math.abs(s.hitAt)) / 1000 : -1;
      const dur = look.elimFx && personalFx.has(look.elimFx) ? personalFx.previewDuration(look.elimFx) : 1.4;
      const classic = s.hitAt < 0;
      // Visible before the hit; the effect draws its own copy; classic = a fall; respawn pop after the effect.
      const gone = s.fxFired && since < dur + 0.25;
      const respawn = s.fxFired && since >= dur + 0.25 ? Math.min(1, (since - dur - 0.25) / 0.3) : 1;
      s.tShow += ((killing ? 1 : 0) - s.tShow) * Math.min(1, dt * 8);
      target.current.visible = s.tShow > 0.02;
      tBody.current.visible = !gone || (classic && since < 1.2);
      tBody.current.position.y = classic && since >= 0 && since < 1.2 ? -since * since * 2.5 : 0;
      tBody.current.scale.setScalar(s.tShow * (gone ? 1 : respawn < 1 ? 0.6 + 0.4 * respawn + Math.sin(respawn * Math.PI) * 0.12 : 1));
      animateLimbs(tRefs.current, 0, 0, t, classic && since >= 0 && since < 1.2 ? 'fall' : el < KILL_HIT_AT + 0.1 && killing && el > KILL_HIT_AT - 0.2 ? 'panic' : 'move', 0.6);
    }
    const styled = m.apply({ anim: ui.anim === 'trail' ? 'run' : ui.anim === 'elim' ? 'push' : ui.anim, t, stride: s.stride, amp, el, k, wx: 0, wz: 0 });
    body.current.position.set(styled.x ?? 0, y + (styled.y ?? 0), styled.z ?? 0);
    body.current.rotation.set(lean + (styled.pitch ?? 0), styled.yaw ?? 0, styled.roll ?? 0);
    if (styled.pivot) pivotPitch(body.current, styled.pivot);
    body.current.visible = visible;
    animateLimbs(refs.current, s.stride, amp, t, pose, k);
    styled.limbs?.(refs.current);
    const r = refs.current;
    blend.current.apply([r.armL, r.armR, r.legL, r.legR, body.current], `${ui.anim}|${s.nonce}`, dt);
    rig.update(ui.anim === 'victory' ? (look.victory ?? null) : null, el, r, body.current, { reduced: useSettings.getState().reducedMotion, flash: useSettings.getState().reducedFlashing ? 0.35 : 1 });
  });
  return (
    <group ref={outer}>
      <group ref={atk}>
        <primitive object={rig.group} />
        <group ref={body}>
          <CharacterModel color={'#ff7a1a'} look={look} refs={refs} shadows auraKey="studio" />
        </group>
      </group>
      <group ref={target} position={[TARGET_X, 0, 0]} rotation={[0, -Math.PI / 2, 0]} visible={false} data-testid="kill-target">
        <mesh geometry={targetRingGeo} material={targetRingMat} position={[0, 0.02, 0]} />
        <group ref={tBody}>
          <CharacterModel color={'#9aa3b5'} look={TARGET_LOOK} refs={tRefs} shadows />
        </group>
      </group>
    </group>
  );
}

export function StudioContent({ shadows }: { shadows: boolean }) {
  const preview = useUi((s) => s.preview);
  const saved = useProfile((s) => s.loadout);
  const look = preview ?? saved;
  const world = MAP_IDS[0];
  const quality = useSettings((s) => s.quality);
  const pedGeo = useMemo(() => new THREE.CylinderGeometry(0.95, 1.05, 0.5, 28), []);
  const topGeo = useMemo(() => new THREE.CylinderGeometry(0.96, 0.96, 0.08, 28), []);
  const rimGeo = useMemo(() => new THREE.TorusGeometry(1.0, 0.025, 6, 48).rotateX(Math.PI / 2), []);
  useEffect(() => () => [pedGeo, topGeo, rimGeo].forEach((g) => g.dispose()), [pedGeo, topGeo, rimGeo]);
  return (
    <>
      <Environment mapId={world} shadows={shadows} extent={3} />
      <StudioCamera />
      <mesh geometry={pedGeo} material={pedestalSide} position={[0, -0.29, 0]} receiveShadow />
      <mesh geometry={topGeo} material={pedestalTop} position={[0, -0.04, 0]} receiveShadow />
      <mesh geometry={rimGeo} material={rimMat} position={[0, 0.01, 0]} />
      <StudioAvatar look={look} />
      <PersonalEffects quality={quality} shadows={shadows} />
    </>
  );
}
