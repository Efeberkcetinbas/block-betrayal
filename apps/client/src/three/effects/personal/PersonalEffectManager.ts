import { reportError } from '../../../diag';
import * as THREE from 'three';
import type { Loadout } from '@bb/shared';
import type { Quality } from '../../../store/settings';
import { avatarGeometry } from '../../../cosmetics/avatar';
import { ParticlePool } from '../ParticlePool';
import { DebrisSystem } from '../DebrisSystem';
import { ShockwaveRenderer } from '../Fx';
import { EFFECT_BUDGET, seeded, type Rand } from '../config';
import { audio } from '../../../audio/AudioManager';
import { perfCounters } from '../../perf';
import { propGeometry, type PropName } from './props';
import { ensureFx, PERSONAL_FX } from './registry';
import { beatPose, delayed, resetActor, type Beat } from './kit';

/**
 * Personal Elimination Effect Engine (Party Royale P4). Completely independent from the 11 block
 * destruction effects: own particle pools, debris, rings and a pre-compiled material pool. It only
 * renders — it starts on a SERVER-CONFIRMED elimination (attack break, reveal of a fall, brawl out) or
 * as a local preview in the studio / shop, never decides anything and never delays the game.
 */

export interface Actor {
  /** World root (at the player's feet). */
  root: THREE.Group;
  /** Character model (torso + limbs) — effects move / scale / spin this. */
  body: THREE.Group;
  parts: { torso: THREE.Mesh; legL: THREE.Group; legR: THREE.Group; armL: THREE.Group; armR: THREE.Group; wingL: THREE.Group | null; wingR: THREE.Group | null };
  mat: THREE.MeshStandardMaterial;
  setOpacity(a: number): void;
  /** Multiplies the baked colours toward `color` (k 0 … 1). */
  setTint(color: THREE.ColorRepresentation, k: number): void;
  setEmissive(color: THREE.ColorRepresentation, k: number): void;
}

export interface PCtx {
  x: number;
  z: number;
  actor: Actor;
  look: Loadout | null;
  /** Main colours of the character (for shatter pieces etc.). */
  colors: string[];
  glow: ParticlePool;
  smoke: ParticlePool;
  debris: DebrisSystem;
  rings: ShockwaveRenderer;
  rand: Rand;
  /** 1, or ≈0.4 with Reduced Motion (spins, shakes, launches). */
  motion: number;
  /** 1, or ≈0.35 with Reduced Flashing (bright flashes / additive alphas). */
  flash: number;
  /** Quality-scaled count. */
  count(n: number, min?: number): number;
  /**
   * A voxel prop owned by this effect. Material: the effect's shared pooled one by default; `true` = its own;
   * a string = a named group shared by the props of that group (independent colour / fade per group).
   * Budget: actor + props must stay within MATS_PER_EFFECT materials (tested), so a full concurrent budget
   * never runs out of pooled materials.
   */
  prop(name: PropName, own?: boolean | string): THREE.Mesh;
}

export interface PersonalFxInstance {
  update(t: number, dt: number): void;
}

export interface PersonalFxDef {
  id: string;
  /** Seconds until everything is gone. */
  duration: number;
  /** Procedural sound recipe (or a function for layered / timed sounds). */
  sound: (ctx: PCtx) => void;
  create(ctx: PCtx): PersonalFxInstance;
  /** Optional reaction beat before a sudden transformation (P14.3); total duration stays `duration`. */
  beat?: Beat;
}

interface Running {
  key: string;
  def: PersonalFxDef;
  ctx: PCtx;
  inst: PersonalFxInstance;
  startAt: number;
  owned: THREE.Object3D[];
  mats: THREE.MeshStandardMaterial[];
  onEnd?: () => void;
  /** Beat handed over to the effect's own timeline. */
  handed?: boolean;
}

/** Max simultaneous personal effects per quality (beyond that the classic fall is used — visual only). */
export const PERSONAL_BUDGET: Record<Quality, number> = { low: 4, medium: 6, high: 10, ultra: 12 };
/** Pooled materials reserved per concurrent effect (actor + props). */
export const MATS_PER_EFFECT = 5;

export class PersonalEffectManager {
  readonly root = new THREE.Group();
  readonly glow: ParticlePool;
  readonly smoke: ParticlePool;
  readonly debris: DebrisSystem;
  readonly rings = new ShockwaveRenderer(12);
  private density: number;
  private running: Running[] = [];
  private done = new Set<string>();
  private freeMats: THREE.MeshStandardMaterial[] = [];
  private allMats: THREE.MeshStandardMaterial[] = [];
  readonly maxConcurrent: number;
  reducedMotion = false;
  reducedFlash = false;
  readonly stats = { played: 0, skippedBudget: 0, active: 0 };

  constructor(quality: Quality, shadows: boolean) {
    const b = EFFECT_BUDGET[quality];
    this.density = b.density;
    this.maxConcurrent = PERSONAL_BUDGET[quality];
    this.glow = new ParticlePool(Math.ceil(b.maxParticles * 0.5), true);
    this.smoke = new ParticlePool(Math.ceil(b.maxParticles * 0.3), false);
    this.debris = new DebrisSystem(Math.ceil(b.maxDebris * 0.6), shadows);
    this.root.add(this.glow.points, this.smoke.points, this.debris.group, this.rings.group);
    // Fixed material pool, created once (no material creation / shader compile mid-round).
    for (let i = 0; i < this.maxConcurrent * MATS_PER_EFFECT; i++) {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, transparent: true });
      this.freeMats.push(m);
      this.allMats.push(m);
    }
  }

  /** Compiles the material + pool programs up front (called once after mount). */
  warmup(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const g = new THREE.Group();
    const geo = propGeometry('star');
    for (const m of this.allMats.slice(0, 1)) {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(0, -500, 0);
      g.add(mesh);
    }
    const pools = [this.glow.points, this.smoke.points];
    const was = pools.map((p) => p.visible);
    pools.forEach((p) => (p.visible = true));
    this.root.add(g);
    try {
      gl.compile(scene, camera);
    } catch (e) {
      reportError('kill effect warm-up compile failed (effects still work, may hitch once)', e, { once: true, level: 'warn' });
    }
    pools.forEach((p, i) => (p.visible = was[i]));
    this.root.remove(g);
  }

  private takeMat(): THREE.MeshStandardMaterial | null {
    const m = this.freeMats.pop();
    if (!m) return null;
    m.opacity = 1;
    m.color.set('#ffffff');
    m.emissive.set('#000000');
    m.emissiveIntensity = 1;
    m.depthWrite = true;
    m.visible = true;
    return m;
  }
  private releaseMat(m: THREE.MeshStandardMaterial) {
    this.freeMats.push(m);
  }

  has(id: string | null | undefined) {
    return !!id && !!PERSONAL_FX[id];
  }

  /**
   * Starts a personal effect once per key. Returns false (→ caller shows the classic fall) for the
   * classic / unknown effect, a duplicate key, or when the concurrent budget is full.
   */
  play(o: { key: string; id: string | null | undefined; look: Loadout | null; color: string; x: number; z: number; rotY?: number; startAt?: number; onEnd?: () => void }): boolean {
    const def = o.id ? PERSONAL_FX[o.id] : undefined;
    if (!def) {
      void ensureFx([o.id]); // not downloaded yet (lazy chunk): classic fall now, ready next time
      return false;
    }
    if (this.done.has(o.key) || this.running.some((r) => r.key === o.key)) return true;
    if (this.running.length >= this.maxConcurrent) {
      this.stats.skippedBudget++;
      return false;
    }
    const mats: THREE.MeshStandardMaterial[] = [];
    const actorMat = this.takeMat();
    if (!actorMat) return false;
    mats.push(actorMat);
    const owned: THREE.Object3D[] = [];
    let propMat: THREE.MeshStandardMaterial | null = null;
    const groupMats = new Map<string, THREE.MeshStandardMaterial | null>();
    const actor = this.buildActor(o.look, o.color, actorMat);
    actor.root.position.set(o.x, 0, o.z);
    actor.root.rotation.y = o.rotY ?? 0;
    this.root.add(actor.root);
    owned.push(actor.root);
    const seed = [...o.key].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);
    const rand = seeded(seed);
    const lookColors = actorColors(o.look, o.color);
    const ctx: PCtx = {
      x: o.x,
      z: o.z,
      actor,
      look: o.look,
      colors: lookColors,
      glow: this.glow,
      smoke: this.smoke,
      debris: this.debris,
      rings: this.rings,
      rand,
      motion: this.reducedMotion ? 0.4 : 1,
      flash: this.reducedFlash ? 0.35 : 1,
      count: (n, min = 1) => Math.max(min, Math.round(n * this.density)),
      prop: (name, own = false) => {
        // Props share one pooled material per effect (own = a separate one, for independent fading).
        let m: THREE.MeshStandardMaterial | null;
        if (typeof own === 'string') {
          if (!groupMats.has(own)) groupMats.set(own, this.takeMat());
          m = groupMats.get(own)!;
        } else m = own ? this.takeMat() : (propMat ??= this.takeMat());
        if (m && !mats.includes(m)) mats.push(m);
        m ??= actorMat;
        const mesh = new THREE.Mesh(propGeometry(name), m);
        mesh.position.set(o.x, 0, o.z);
        this.root.add(mesh);
        owned.push(mesh);
        return mesh;
      },
    };
    const inst = def.create(ctx);
    // With a reaction beat the effect's props start in their t = 0 state (hidden) while the victim reacts.
    if (def.beat) inst.update(0, 0);
    this.running.push({ key: o.key, def, ctx, inst, startAt: o.startAt ?? performance.now(), owned, mats, onEnd: o.onEnd });
    this.stats.played++;
    const beat = def.beat;
    if (beat) {
      audio.synth([{ tone: 520, slide: 880, dur: 0.12, type: 'triangle', vol: 0.04 }, { noise: 2200, dur: 0.08, vol: 0.12 }]);
      delayed(beat.dur, () => def.sound(ctx));
    } else def.sound(ctx);
    return true;
  }

  duration(id: string | null | undefined) {
    return (id && PERSONAL_FX[id]?.duration) || 1.4;
  }

  private buildActor(look: Loadout | null, color: string, mat: THREE.MeshStandardMaterial): Actor {
    const geo = avatarGeometry(look, color);
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const limb = (g: THREE.BufferGeometry, x: number, y: number, z = 0) => {
      const grp = new THREE.Group();
      grp.position.set(x, y, z);
      grp.add(new THREE.Mesh(g, mat));
      body.add(grp);
      return grp;
    };
    const torso = new THREE.Mesh(geo.torso, mat);
    body.add(torso);
    const parts = {
      torso,
      legL: limb(geo.legL, -0.11, 0.36),
      legR: limb(geo.legR, 0.11, 0.36),
      armL: limb(geo.armL, -0.3, 0.8),
      armR: limb(geo.armR, 0.3, 0.8),
      wingL: geo.wingL ? limb(geo.wingL, -0.06, 0.72, -0.17) : null,
      wingR: geo.wingR ? limb(geo.wingR, 0.06, 0.72, -0.17) : null,
    };
    const white = new THREE.Color('#ffffff');
    return {
      root,
      body,
      parts,
      mat,
      setOpacity: (a) => {
        mat.opacity = Math.max(0, Math.min(1, a));
        mat.depthWrite = a > 0.98;
        mat.visible = a > 0.01;
      },
      setTint: (c, k) => {
        mat.color.copy(white).lerp(new THREE.Color(c), Math.max(0, Math.min(1, k)));
      },
      setEmissive: (c, k) => {
        mat.emissive.set(c);
        mat.emissiveIntensity = Math.max(0, k);
      },
    };
  }

  update(now: number, dt: number, pixelsPerUnit: number) {
    this.glow.setScale(pixelsPerUnit);
    this.smoke.setScale(pixelsPerUnit);
    for (const r of [...this.running]) {
      const t = (now - r.startAt) / 1000;
      const b = r.def.beat;
      if (b && t >= 0 && t < b.dur) beatPose(r.ctx, t, b);
      else if (b && t >= 0) {
        if (!r.handed) {
          r.handed = true;
          resetActor(r.ctx);
        }
        // The rest of the timeline runs a little faster so the effect still ends at `duration`.
        const k = r.def.duration / (r.def.duration - b.dur);
        r.inst.update((t - b.dur) * k, dt * k);
      } else if (t >= 0) r.inst.update(t, dt);
      if (t > r.def.duration + 0.25) this.finish(r);
    }
    this.glow.update(dt);
    this.smoke.update(dt);
    this.debris.update(dt);
    this.rings.update(dt);
    this.stats.active = this.running.length;
    perfCounters.personalParticles = this.glow.active + this.smoke.active + this.debris.active;
    perfCounters.personalEffects = this.running.length;
  }

  private finish(r: Running) {
    this.running = this.running.filter((x) => x !== r);
    for (const o of r.owned) this.root.remove(o);
    r.mats.forEach((m) => this.releaseMat(m));
    this.done.add(r.key);
    if (this.done.size > 200) this.done = new Set([...this.done].slice(-80));
    r.onEnd?.();
  }

  isRunning(key: string) {
    return this.running.some((r) => r.key === key);
  }

  /** Clears everything (match change, unmount, preview restart). */
  reset() {
    for (const r of [...this.running]) this.finish(r);
    this.done.clear();
    this.glow.clear();
    this.smoke.clear();
    this.debris.clear();
    this.rings.clear();
  }

  dispose() {
    this.reset();
    this.glow.dispose();
    this.smoke.dispose();
    this.debris.dispose();
    this.rings.dispose();
    this.allMats.forEach((m) => m.dispose());
  }
}

/** Representative colours of a look (for pieces / dust): shirt, trousers, skin, hair, player colour. */
function actorColors(look: Loadout | null, color: string): string[] {
  const g = avatarGeometry(look, color).torso;
  const col = g.attributes.color as THREE.BufferAttribute;
  const seen = new Map<string, number>();
  const c = new THREE.Color();
  for (let i = 0; i < col.count; i += 6) {
    c.fromBufferAttribute(col, i);
    if (c.r * 0.3 + c.g * 0.59 + c.b * 0.11 < 0.12) continue; // skip eyes / near-black details
    const k = '#' + c.getHexString();
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  const top = [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
  return top.length ? top : [color];
}

export { audio };
