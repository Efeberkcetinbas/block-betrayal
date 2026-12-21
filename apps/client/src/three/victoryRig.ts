import * as THREE from 'three';
import { B, C, S, T, merge, stepCone, type Part } from '../cosmetics/voxel';
import { pixelText, propGeometry } from './effects/personal/props';
import { personalFx } from './effects/personal/runtime';
import type { CharacterRefs } from './Characters';
import { throneLift } from '../cosmetics/motion';

/**
 * Victory props (P14.5): each victory animation gets real, staged props instead of generic sparkles — the crown
 * descends onto the head, the throne builds itself and rises with the seated winner, firework shells launch from
 * mortars behind the winner and burst ABOVE / BEHIND (never in front of the face), confetti cannons blast, a
 * trophy is held high, a big "20" badge rises. Driven by the clip time only (same timeline as the motion style),
 * so the match ceremony, the Studio and the Shop preview show the same thing. Presentation only.
 *
 * One rig per character: props are lazily built, cached geometries (module level), one shared material,
 * at most a handful of meshes; particles use the personal-effect pools (no allocations per frame).
 */
const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 });
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true });

const GEO: Record<string, () => Part[]> = {
  throne: () => [
    B(0.84, 0.12, 0.72, 0, 0.06, 0, '#c9a227'),
    B(0.74, 0.1, 0.64, 0, 0.17, 0, '#e8c25a'),
    ...[-0.3, 0.3].flatMap((x) => [-0.24, 0.24].map((z) => B(0.08, 0.14, 0.08, x, 0.29, z, '#c9a227'))),
    B(0.7, 0.1, 0.62, 0, 0.4, 0, '#6a1b9a'),
    B(0.62, 0.04, 0.54, 0, 0.46, 0.0, '#8e24aa'),
  ],
  throne_back: () => [
    B(0.7, 0.95, 0.1, 0, 0.88, -0.3, '#6a1b9a'),
    B(0.56, 0.78, 0.04, 0, 0.86, -0.245, '#8e24aa'),
    B(0.76, 0.06, 0.14, 0, 1.38, -0.3, '#e8c25a'),
    ...[-0.24, 0, 0.24].map((x, i) => B(0.08, 0.14 + (i === 1 ? 0.08 : 0), 0.08, x, 1.48 + (i === 1 ? 0.04 : 0), -0.3, '#ffd23f')),
    B(0.06, 0.06, 0.02, 0, 1.2, -0.235, '#e0213a'),
    ...[-1, 1].flatMap((s) => [B(0.1, 0.28, 0.62, s * 0.4, 0.58, 0, '#c9a227'), B(0.12, 0.06, 0.66, s * 0.4, 0.74, 0, '#e8c25a')]),
  ],
  trophy: () => [
    B(0.2, 0.05, 0.14, 0, 0, 0, '#5d4037'),
    C(0.035, 0.05, 0.12, 0, 0.09, 0, '#ffc928', 8),
    ...stepCone(0.2, 0.2, 4, 0, 0.35, 0, '#ffc928').map((p) => p.rotateX(Math.PI).translate(0, 0.9, 0)),
    T(0.07, 0.015, -0.12, 0.3, 0, '#ffd23f', 0, 10),
    T(0.07, 0.015, 0.12, 0.3, 0, '#ffd23f', 0, 10),
    S(0.03, 0, 0.42, 0.06, '#fff3c4', 0),
  ],
  mortar: () => [C(0.08, 0.1, 0.26, 0, 0.13, 0, '#37474f', 10), T(0.08, 0.02, 0, 0.26, 0, '#ffd23f', Math.PI / 2, 10), B(0.22, 0.04, 0.22, 0, 0.02, 0, '#263238')],
  cannon: () => [C(0.09, 0.11, 0.42, 0, 0.21, 0, '#e53935', 10), ...[0.1, 0.22, 0.34].map((y) => T(0.1, 0.018, 0, y, 0, '#ffd23f', Math.PI / 2, 10)), B(0.26, 0.06, 0.26, 0, 0.03, 0, '#3d8bff')],
  badge20: () => [C(0.42, 0.42, 0.06, 0, 0, 0, '#ffc928', 20, Math.PI / 2), T(0.42, 0.04, 0, 0, 0, '#fff3c4', 0, 20), C(0.34, 0.34, 0.065, 0, 0, 0, '#ff9100', 20, Math.PI / 2), ...pixelText('20', 0.07, '#ffffff', 0.04, undefined, -0.17)],
  spot: () => [C(0.55, 0.55, 0.01, 0, 0.012, 0, '#fff3c4', 24)],
};
const cache = new Map<string, THREE.BufferGeometry>();
function geo(name: string): THREE.BufferGeometry {
  let g = cache.get(name);
  if (!g) {
    g = name === 'crown' ? propGeometry('crown') : merge(GEO[name]());
    cache.set(name, g);
  }
  return g;
}

const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const easeBack = (t: number) => {
  const x = clamp01(t);
  return 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2);
};

/** Victories that bring their own props (the generic ceremony confetti is skipped for them). */
export const PROP_VICTORIES = new Set(['victory.golden_crown', 'victory.floating_throne', 'victory.fireworks', 'victory.confetti', 'victory.champion_pose', 'victory.level_twenty']);

const tmp = new THREE.Vector3();
const FIREWORK_COLORS = [['#ff4f6d', '#ffd23f'], ['#3d8bff', '#b46bff'], ['#3ddc84', '#ffffff'], ['#ff9f1c', '#ff4fa3'], ['#4fc3ff', '#ffd23f']];
const CONFETTI = ['#ff4f6d', '#ffd23f', '#3ddc84', '#3d8bff', '#b46bff', '#ff9f1c'];

export class VictoryRig {
  /** Attached to the character's outer group (position + facing, not the body lean). */
  readonly group = new THREE.Group();
  private meshes = new Map<string, THREE.Mesh>();
  private fired = new Set<string>();
  private last = -1;
  private id: string | null = null;
  private seed = 1;

  private mesh(name: string, glow = false, geoName = name): THREE.Mesh {
    let m = this.meshes.get(name);
    if (!m) {
      m = new THREE.Mesh(geo(geoName), glow ? glowMat : mat);
      m.castShadow = false;
      this.meshes.set(name, m);
    }
    return m;
  }
  private show(name: string, parent: THREE.Object3D, glow = false, geoName = name) {
    const m = this.mesh(name, glow, geoName);
    if (m.parent !== parent) parent.add(m);
    m.visible = true;
    return m;
  }
  private hideAll() {
    for (const m of this.meshes.values()) {
      m.visible = false;
      m.removeFromParent();
    }
  }
  private once(k: string) {
    if (this.fired.has(k)) return false;
    this.fired.add(k);
    return true;
  }
  /** Seeded 0…1 (stable per clip, no Math.random). */
  private rnd() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /**
   * @param victory equipped victory id, or null when no victory is playing (everything hides)
   * @param t clip time in seconds (0 = clip start)
   * @param refs the character's limbs (trophy goes into the raised hand)
   * @param body the character's body group (crown / throne follow its lean and hover)
   */
  update(victory: string | null, t: number, refs: CharacterRefs, body: THREE.Object3D | null, opts: { reduced: boolean; flash: number }) {
    if (!victory || !PROP_VICTORIES.has(victory) || !body || t < 0) {
      if (this.id !== null || this.meshes.size) this.hideAll();
      this.id = null;
      return;
    }
    if (victory !== this.id || t < this.last - 0.05) {
      // New clip (or replay): reset one-shot events.
      this.hideAll();
      this.fired.clear();
      this.id = victory;
      this.seed = 7;
    }
    this.last = t;
    const fx = personalFx.manager;
    const world = (x: number, y: number, z: number, from: THREE.Object3D = this.group) => from.localToWorld(tmp.set(x, y, z));
    switch (victory) {
      case 'victory.golden_crown': {
        // Descends from above onto the head (0.3 → 1.2 s), glint + ring on landing, then rests on the head.
        const d = easeOut(seg(t, 0.3, 1.2));
        const crown = this.show('crown', body);
        crown.position.set(0, 1.24 + (1 - d) * 2.2, 0);
        crown.rotation.set(0, (1 - d) * 6, 0);
        crown.scale.setScalar(1.15);
        if (fx && t > 0.3 && t < 1.2 && this.rnd() < 0.6) {
          const p = world(0, 1.4 + (1 - d) * 2.2, 0, body);
          fx.glow.spawn({ x: p.x + (this.rnd() - 0.5) * 0.3, y: p.y, z: p.z + (this.rnd() - 0.5) * 0.3, vy: 0.6, life: 0.5, size: 0.08, sizeEnd: 0.02, color: '#ffd23f', colorEnd: '#fff6b0', alpha: opts.flash, alphaEnd: 0 });
        }
        if (fx && t >= 1.2 && this.once('land')) {
          const p = world(0, 1.35, 0, body);
          for (let i = 0; i < 14; i++) {
            const a = (i / 14) * Math.PI * 2;
            fx.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * 1.6, vy: 0.6, vz: Math.sin(a) * 1.6, life: 0.45, size: 0.1, sizeEnd: 0.02, color: '#fff3c4', alpha: opts.flash, alphaEnd: 0, drag: 2 });
          }
          fx.rings.spawn({ x: p.x, y: p.y - 0.1, z: p.z, from: 0.15, to: 0.9, life: 0.4, color: '#ffd23f', width: 0.08, opacity: 0.9 * opts.flash });
        }
        if (fx && t > 1.3 && this.rnd() < 0.08) {
          const p = world((this.rnd() - 0.5) * 0.4, 1.32, 0.18, body);
          fx.glow.spawn({ x: p.x, y: p.y, z: p.z, life: 0.25, size: 0.12, sizeEnd: 0.01, color: '#ffffff', alpha: opts.flash, alphaEnd: 0, shape: 2 });
        }
        break;
      }
      case 'victory.floating_throne': {
        // Builds itself in stages (base → seat → back + armrests) behind the winner, who then sits; the style
        // raises the body (and with it the throne) and makes it hover.
        const base = easeBack(seg(t, 0.1, 0.45));
        const back = easeBack(seg(t, 0.45, 0.85));
        const sit = seg(t, 0.95, 1.35);
        const throne = this.show('throne', this.group);
        const throneBack = this.show('throne_back', this.group);
        // Before the winner sits the throne stands just behind them; it slides under them as they sit, then rises
        // with them (same throneLift as the motion style: seat top = the seated hips).
        const z = -0.42 * (1 - sit);
        const lift = throneLift(t);
        throne.position.set(0, lift, z);
        throne.scale.set(Math.max(0.001, base), Math.max(0.001, base), Math.max(0.001, base));
        throneBack.position.set(0, lift, z);
        throneBack.scale.set(Math.max(0.001, back), Math.max(0.001, back), Math.max(0.001, back));
        for (const [k, at, y] of [['s1', 0.1, 0.2], ['s2', 0.45, 0.9], ['s3', 0.95, 0.5]] as const)
          if (fx && t >= at && this.once(k)) {
            const p = world(0, y + lift, z);
            for (let i = 0; i < 12; i++) {
              const a = (i / 12) * Math.PI * 2;
              fx.glow.spawn({ x: p.x + Math.cos(a) * 0.4, y: p.y, z: p.z + Math.sin(a) * 0.35, vy: 0.8, life: 0.5, size: 0.08, sizeEnd: 0.02, color: i % 2 ? '#b388ff' : '#ffd23f', alpha: opts.flash, alphaEnd: 0 });
            }
          }
        if (fx && t > 1.4 && this.rnd() < 0.25) {
          const p = world((this.rnd() - 0.5) * 0.6, lift - 0.02, (this.rnd() - 0.5) * 0.5);
          fx.glow.spawn({ x: p.x, y: p.y, z: p.z, vy: -0.4, life: 0.6, size: 0.07, sizeEnd: 0.01, color: '#b388ff', alpha: 0.8 * opts.flash, alphaEnd: 0 });
        }
        break;
      }
      case 'victory.fireworks': {
        // Two mortars behind the winner; shells launch alternately and burst high behind / beside the winner.
        for (const s of [-1, 1]) {
          const m = this.show(s < 0 ? 'mortar' : 'mortar_r', this.group, false, 'mortar');
          m.position.set(s * 0.95, 0, -0.75);
          m.scale.setScalar(easeBack(seg(t, 0, 0.3)));
        }
        if (!fx) break;
        const shells = [0.2, 0.75, 1.3, 1.85, 2.4, 2.95];
        shells.forEach((at, i) => {
          const side = i % 2 ? 1 : -1;
          const flight = 0.55;
          const k = (t - at) / flight;
          // Upper corners beside / behind the winner's head: in frame, never over the face.
          const bx = side * (1.0 + 0.3 * ((i * 0.37) % 1));
          const by = 1.65 + ((i * 0.61) % 1) * 0.45;
          const bz = -0.9;
          if (k >= 0 && k < 1 && this.rnd() < 0.9) {
            const p = world(side * 0.95 + (bx - side * 0.95) * k, 0.3 + (by - 0.3) * (1 - (1 - k) * (1 - k)), -0.75 + (bz + 0.75) * k);
            fx.glow.spawn({ x: p.x, y: p.y, z: p.z, vy: -0.5, life: 0.3, size: 0.07, sizeEnd: 0.01, color: '#fff3c4', alpha: opts.flash, alphaEnd: 0 });
          }
          if (k >= 1 && this.once(`b${i}`)) {
            const p = world(bx, by, bz);
            const cols = FIREWORK_COLORS[i % FIREWORK_COLORS.length];
            const n = opts.reduced ? 16 : 30;
            for (let j = 0; j < n; j++) {
              const a = (j / n) * Math.PI * 2;
              const e = (this.rnd() - 0.5) * 1.6;
              const sp = 1.4 + this.rnd() * 0.5;
              fx.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp + 0.3, vz: Math.sin(a) * Math.cos(e) * sp, life: 0.9, size: 0.17, sizeEnd: 0.04, color: cols[j % 2], colorEnd: '#ffffff', alpha: opts.flash, alphaEnd: 0, gravity: 1.6, drag: 1.6 });
            }
            fx.glow.spawn({ x: p.x, y: p.y, z: p.z, life: 0.18, size: 0.9, sizeEnd: 1.4, color: '#ffffff', colorEnd: cols[0], alpha: 0.7 * opts.flash, alphaEnd: 0 });
          }
        });
        break;
      }
      case 'victory.confetti': {
        // Two confetti cannons pop up beside the winner, aim outward-up and blast twice.
        for (const s of [-1, 1]) {
          const c = this.show(s < 0 ? 'cannon' : 'cannon_r', this.group, false, 'cannon');
          const recoil = [0.35, 1.8].reduce((m, at) => Math.max(m, Math.max(0, 1 - Math.abs(t - at - 0.05) / 0.12)), 0);
          c.position.set(s * 0.72, 0, 0.15);
          c.rotation.set(-0.35, 0, -s * (0.45 + recoil * 0.12));
          c.scale.setScalar(easeBack(seg(t, 0, 0.3)) * (1 - recoil * 0.08));
        }
        if (!fx) break;
        for (const [k, at] of [['c1', 0.35], ['c2', 1.8]] as const)
          if (t >= at && this.once(k))
            for (const s of [-1, 1]) {
              const muzzle = world(s * 0.95, 0.4, 0.3);
              const n = opts.reduced ? 16 : 34;
              for (let j = 0; j < n; j++) {
                const sp = 2.2 + this.rnd() * 1.6;
                fx.debris.spawn({ kind: 'solid', x: muzzle.x, y: muzzle.y, z: muzzle.z, vx: s * (0.6 + this.rnd() * 1.2), vy: sp, vz: 0.2 + this.rnd() * 0.9, sx: 0.07, sy: 0.01, sz: 0.045, color: CONFETTI[j % CONFETTI.length], life: 1.8, gravity: 2.4, spin: 14, shrink: false }, () => this.rnd());
              }
              fx.glow.spawn({ x: muzzle.x, y: muzzle.y, z: muzzle.z, life: 0.15, size: 0.5, sizeEnd: 0.9, color: '#fff6c0', alpha: 0.8 * opts.flash, alphaEnd: 0 });
            }
        break;
      }
      case 'victory.champion_pose': {
        // A trophy appears in the raised right hand and is held high; a warm spotlight disc under the winner.
        const arm = refs.armR;
        if (arm) {
          const tr = this.show('trophy', arm);
          tr.position.set(0, -0.5, 0);
          tr.rotation.set(Math.PI, 0, 0);
          tr.scale.setScalar(easeBack(seg(t, 0.1, 0.45)) * 1.25);
        }
        const spot = this.show('spot', this.group, true);
        spot.scale.setScalar(easeOut(seg(t, 0, 0.5)));
        (spot.material as THREE.MeshBasicMaterial).opacity = 0.35 * opts.flash;
        if (fx && arm && t > 0.45 && this.rnd() < 0.12) {
          arm.localToWorld(tmp.set(0, -0.75, 0));
          fx.glow.spawn({ x: tmp.x + (this.rnd() - 0.5) * 0.2, y: tmp.y, z: tmp.z + (this.rnd() - 0.5) * 0.2, life: 0.25, size: 0.12, sizeEnd: 0.01, color: '#ffffff', alpha: opts.flash, alphaEnd: 0, shape: 2 });
        }
        break;
      }
      case 'victory.level_twenty': {
        // A big gold "20" badge rises behind the winner and turns; golden rings climb around them.
        const badge = this.show('badge20', this.group);
        const rise = easeOut(seg(t, 0.1, 0.8));
        // Beside the head (not hidden behind it), slightly behind the winner.
        badge.position.set(0.62, 0.3 + rise * 1.15, -0.35);
        badge.rotation.set(0, Math.sin(t * 1.6) * 0.5, 0);
        badge.scale.setScalar(Math.max(0.001, easeBack(seg(t, 0.1, 0.6)) * 0.9));
        if (fx)
          for (let i = 0; i < 5; i++)
            if (t >= 0.3 + i * 0.6 && this.once(`r${i}`)) {
              const p = world(0, 0.05, 0);
              fx.rings.spawn({ x: p.x, y: 0.05, z: p.z, from: 0.55, to: 0.65, life: 0.9, color: '#ffd23f', width: 0.06, opacity: 0.8 * opts.flash });
              for (let j = 0; j < 10; j++) {
                const a = (j / 10) * Math.PI * 2;
                fx.glow.spawn({ x: p.x + Math.cos(a) * 0.5, y: 0.1, z: p.z + Math.sin(a) * 0.5, vy: 1.6, life: 0.8, size: 0.07, sizeEnd: 0.02, color: '#ffd23f', colorEnd: '#fff3c4', alpha: opts.flash, alphaEnd: 0, swirl: 3, ax: p.x, az: p.z });
              }
            }
        break;
      }
    }
  }

  dispose() {
    this.hideAll();
    this.meshes.clear();
  }
}

/** Shared geometries / materials are module level (never disposed per character). */
export const victoryRigStats = { geometries: () => cache.size };
