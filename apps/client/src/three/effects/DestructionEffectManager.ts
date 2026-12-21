import * as THREE from 'three';
import { TrailEmitter } from './trails';
import { WORLDS, type Cell, type DestructionEffectId, type MapId } from '@bb/shared';
import { audio } from '../../audio/AudioManager';
import { BODY_H, TOP_H, blockEdgeGeo, blockMaterials, bodyGeo, crackGeo, topGeo } from '../blockMaterials';
import { cellToWorld } from '../coords';
import { perfCounters } from '../perf';
import { cameraFx } from './CameraEffectController';
import { EFFECT_BUDGET, EFFECT_TIMING, seeded, type EffectBudget, type Rand } from './config';
import { DebrisSystem } from './DebrisSystem';
import { LightningGenerator, LightPool, ShockwaveRenderer } from './Fx';
import { ParticlePool } from './ParticlePool';
import { EffectRegistry } from './registry';
import type { EffectContext, EffectInstance, TargetBlock } from './types';
import { vortexMaterial } from './defs/helpers';
import type { Quality } from '../../store/settings';

export interface EffectSpec {
  /** Unique per round (matchId:round). Starting the same key again only re-syncs the clock. */
  key: string;
  effect: { id: DestructionEffectId; seed: number };
  targets: Cell[];
  shrink: Cell[];
  size: number;
  mapId: MapId;
  /** Local timestamp (ms) of the logical break (t = 0). */
  impactAt: number;
  /**
   * Players eliminated by this destruction (public from DANGER). Each one gets a kill effect at the same moment, so
   * the block effect thins its particles to keep the scene readable (P14.4). Presentation only.
   */
  victims?: number;
}

interface Running {
  spec: EffectSpec;
  ctx: EffectContext;
  instance: EffectInstance;
  blocks: TargetBlock[];
  shrinkBlocks: TargetBlock[];
  owned: THREE.Object3D[];
  tracked: { dispose(): void }[];
  impacted: boolean;
  sounds: Set<string>;
  lastT: number;
  /** Crumbling-rim aftermath: next spawn time (s after the break) and its own seeded stream. */
  rimAt: number;
  rimRand: Rand;
}

/**
 * Orchestrates one destruction per round. Owns the shared pools (particles, debris, rings, bolt,
 * lights), shows the intact target blocks until t = 0 and hides them at EXACTLY t = 0 for every
 * effect, schedules layered sounds and camera feedback, and releases everything at cleanup.
 * It only renders: the game state (holes, eliminations, falls) comes from the server.
 */
export class DestructionEffectManager {
  readonly root = new THREE.Group();
  private glow: ParticlePool;
  private smoke: ParticlePool;
  private debris: DebrisSystem;
  private rings: ShockwaveRenderer;
  private bolt: LightningGenerator;
  private lights: LightPool;
  private budget: EffectBudget;
  /** World trails (presentation only): own fixed pool, cleared when the secret phase starts. */
  readonly trails: TrailEmitter;
  private running: Running | null = null;
  private finished = new Set<string>();
  reducedFlash = false;

  constructor(quality: Quality, shadows: boolean) {
    this.budget = EFFECT_BUDGET[quality];
    this.glow = new ParticlePool(this.budget.maxParticles, true);
    this.smoke = new ParticlePool(Math.ceil(this.budget.maxParticles * 0.6), false);
    this.debris = new DebrisSystem(this.budget.maxDebris, shadows);
    this.rings = new ShockwaveRenderer(14);
    this.bolt = new LightningGenerator();
    this.lights = new LightPool(this.budget.lights);
    this.trails = new TrailEmitter(quality);
    this.root.add(this.trails.pool.points, this.glow.points, this.smoke.points, this.debris.group, this.rings.group, this.bolt.group, this.lights.group);
  }

  /**
   * Compiles every shader an effect can use up front (called once after mount), so the first
   * reveal does not stall on shader compilation.
   */
  warmup(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, mapId: MapId) {
    const g = new THREE.Group();
    const temp: THREE.Material[] = [];
    const add = (m: THREE.Material, geo: THREE.BufferGeometry = topGeo, own = false) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(0, -500, 0);
      g.add(mesh);
      if (own) temp.push(m);
    };
    const bm = blockMaterials(mapId);
    add(bm.dangerTop);
    add(bm.dangerBody, bodyGeo);
    add(bm.shrinkTop);
    add(bm.crack, crackGeo);
    add(new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), topGeo, true);
    add(new THREE.MeshStandardMaterial({ flatShading: true, emissive: '#ff0000' }), topGeo, true);
    add(new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.1 }), topGeo, true);
    add(vortexMaterial('#ffffff', '#000000'), topGeo, true);
    add(bm.top.clone(), topGeo, true);
    const edges = new THREE.LineSegments(blockEdgeGeo, bm.edge);
    edges.position.set(0, -500, 0);
    g.add(edges);
    const boltWas = this.bolt.group.visible;
    this.bolt.group.visible = true;
    // Empty particle pools are hidden (no draw call) — show them for the compile pass so their
    // programs exist before the first spawn (gl.compile only visits visible objects).
    const pools = [this.glow.points, this.smoke.points, this.trails.pool.points];
    const poolsWas = pools.map((p) => p.visible);
    pools.forEach((p) => (p.visible = true));
    this.root.add(g);
    try {
      gl.compile(scene, camera);
    } catch {
      /* compile is an optimisation only */
    }
    this.bolt.group.visible = boltWas;
    pools.forEach((p, i) => (p.visible = poolsWas[i]));
    this.root.remove(g);
    temp.forEach((m) => m.dispose());
  }

  /** Starts (or re-syncs) the destruction of a round. Late or duplicate calls never replay it. */
  begin(spec: EffectSpec) {
    if (this.running?.spec.key === spec.key) {
      this.running.spec.impactAt = spec.impactAt;
      return;
    }
    if (this.finished.has(spec.key)) return;
    this.end();
    const def = EffectRegistry[spec.effect.id] ?? EffectRegistry.classic;
    const world = WORLDS[spec.mapId];
    const bm = blockMaterials(spec.mapId);
    const owned: THREE.Object3D[] = [];
    const tracked: { dispose(): void }[] = [];
    const makeBlock = (cell: Cell, shrink: boolean): TargetBlock => {
      const [x, , z] = cellToWorld(cell, spec.size);
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      const top = new THREE.Mesh(topGeo, shrink ? bm.shrinkTop : bm.dangerTop);
      top.position.y = -TOP_H / 2;
      const body = new THREE.Mesh(bodyGeo, shrink ? bm.shrinkBody : bm.dangerBody);
      body.position.y = -TOP_H - BODY_H / 2;
      const crackMat = bm.crack.clone();
      tracked.push(crackMat);
      const crack = new THREE.Mesh(crackGeo, crackMat);
      crack.position.y = 0.006;
      // Outline drawn on top: the destroyed area stays readable under every effect.
      const edge = new THREE.LineSegments(blockEdgeGeo, shrink ? bm.shrinkEdge : bm.edge);
      edge.renderOrder = 20;
      group.add(top, body, crack, edge);
      this.root.add(group);
      owned.push(group);
      return { cell, x, z, group, top, body, crack };
    };
    const blocks = spec.targets.map((c) => makeBlock(c, false));
    const shrinkBlocks = spec.shrink.map((c) => makeBlock(c, true));
    const cx = blocks.reduce((a, b) => a + b.x, 0) / Math.max(1, blocks.length);
    const cz = blocks.reduce((a, b) => a + b.z, 0) / Math.max(1, blocks.length);
    const spread = blocks.reduce((m, b) => Math.max(m, Math.hypot(b.x - cx, b.z - cz)), 0);
    const rand = seeded(spec.effect.seed);
    const crowd = victimDensity(spec.victims ?? 0);
    const ctx: EffectContext = {
      rand,
      cells: blocks,
      center: { x: cx, z: cz },
      spread,
      budget: this.budget,
      glow: this.glow,
      smoke: this.smoke,
      debris: this.debris,
      rings: this.rings,
      bolt: this.bolt,
      lights: this.lights,
      palette: { top: world.palette.top[0], side: world.palette.side, debris: world.debrisColor },
      reducedFlash: this.reducedFlash,
      // Many blocks share one effect: per-block density shrinks so the screen and GPU never flood; kill effects
      // playing on the victims at the same moment thin it further (readability, P14.4).
      count: (n, min = 1) => Math.max(min, Math.round((n * this.budget.density * crowd) / Math.sqrt(Math.max(1, blocks.length) * 0.75 + 0.25))),
      own: (o) => {
        this.root.add(o);
        owned.push(o);
        return o;
      },
      track: (r) => {
        tracked.push(r);
        return r;
      },
    };
    const instance = blocks.length ? def.create(ctx) : { update() {}, impact() {} };
    this.running = { spec, ctx, instance, blocks, shrinkBlocks, owned, tracked, impacted: false, sounds: new Set(), lastT: -99, rimAt: 0.05, rimRand: seeded((spec.effect.seed ^ 0x9e3779b9) >>> 0) };
    perfCounters.effects = 1;
  }

  /** Per frame. `pixelsPerUnit` sizes particles (camera zoom × pixel ratio). */
  update(now: number, dt: number, pixelsPerUnit: number, viewW: number, viewH: number) {
    this.glow.setScale(pixelsPerUnit);
    this.smoke.setScale(pixelsPerUnit);
    this.trails.pool.setScale(pixelsPerUnit);
    this.trails.tick(dt);
    this.bolt.dim = this.reducedFlash;
    this.bolt.setResolution(viewW, viewH);
    const run = this.running;
    if (run) {
      const t = (now - run.spec.impactAt) / 1000;
      const def = EffectRegistry[run.spec.effect.id] ?? EffectRegistry.classic;
      this.sounds(run, t, def.lead);
      // Shared danger pulse for all targets (readability is identical for every effect).
      const bm = blockMaterials(run.spec.mapId);
      const pulse = this.reducedFlash ? 0.6 + 0.4 * Math.sin(now / 160) : Math.sin(now / 62) > 0 ? 1 : 0.25;
      bm.dangerTop.emissiveIntensity = 0.3 + 1.4 * pulse;
      bm.dangerBody.emissiveIntensity = 0.2 + 0.9 * pulse;
      bm.shrinkTop.emissiveIntensity = 0.25 + 1.0 * pulse;
      bm.shrinkBody.emissiveIntensity = 0.15 + 0.7 * pulse;
      bm.edge.opacity = 0.55 + 0.45 * pulse;
      if (t < 0) {
        if (t >= -def.lead || t >= -EFFECT_TIMING.anticipation) run.instance.update(t, dt);
        // Shrink blocks share a cheap rumble.
        for (const b of run.shrinkBlocks) b.group.position.set(b.x + (Math.random() - 0.5) * 0.02 * Math.max(0, 1 + t), 0, b.z);
      } else {
        if (!run.impacted) this.impact(run, def.shake);
        run.instance.update(t, dt);
        this.crumble(run, t);
      }
      run.lastT = t;
      if (t > EFFECT_TIMING.cleanup) this.end(true);
    }
    this.glow.update(dt);
    this.smoke.update(dt);
    this.debris.update(dt);
    this.rings.update(dt);
    this.bolt.update(dt, run?.ctx.rand ?? seeded(1));
    this.lights.update(dt);
    perfCounters.particles = this.glow.active + this.smoke.active + this.debris.active + this.trails.active;
  }

  private impact(run: Running, shake: number) {
    run.impacted = true;
    // The logical break: intact blocks disappear NOW, for every effect.
    for (const b of [...run.blocks, ...run.shrinkBlocks]) b.group.visible = false;
    run.instance.impact();
    // Shared impact flash (dimmed with Reduced Flashing).
    if (run.blocks.length) {
      const def = EffectRegistry[run.spec.effect.id] ?? EffectRegistry.classic;
      run.ctx.glow.spawn({ x: run.ctx.center.x, y: 0.35, z: run.ctx.center.z, life: 0.22, size: 2.4 + run.ctx.spread, sizeEnd: 3.4 + run.ctx.spread, color: '#ffffff', colorEnd: def.flash, alpha: this.reducedFlash ? 0.3 : 0.85, alphaEnd: 0 });
    }
    // Shrink cells: cheap shared collapse (sudden death can remove dozens at once).
    const r = run.ctx.rand;
    for (const b of run.shrinkBlocks) {
      for (let i = 0; i < Math.max(1, Math.round(2 * this.budget.density)); i++)
        this.debris.spawn({ kind: 'solid', x: b.x + r.range(-0.25, 0.25), y: -0.5, z: b.z + r.range(-0.25, 0.25), vx: r.range(-0.3, 0.3), vy: r.range(-0.2, 0.4), vz: r.range(-0.3, 0.3), sx: 0.42, sy: 0.7, sz: 0.42, color: run.ctx.palette.side, life: 1.6, gravity: 6, spin: 1.5 }, r.next);
      if (r.next() < this.budget.density) run.ctx.smoke.spawn({ x: b.x, y: 0.05, z: b.z, vy: 0.4, life: 1.2, size: 0.4, sizeEnd: 1, color: '#a09080', alpha: 0.45, alphaEnd: 0, drag: 1.5 });
    }
    const n = run.blocks.length;
    if (n) {
      cameraFx.shake(shake * Math.min(1.4, 0.8 + n * 0.12), 0.5);
      cameraFx.punch(0.035);
    } else if (run.shrinkBlocks.length) cameraFx.shake(0.04, 0.4);
  }

  /**
   * Aftermath shared by every effect (P14.4): for a moment after the break the rims of the new holes keep crumbling —
   * small chunks in the world's side colour break off the edges and drop into the void, with a wisp of dust. Cheap
   * (a few debris per block, at most 6 blocks), seeded, purely visual.
   */
  private crumble(run: Running, t: number) {
    if (t > 0.95 || !run.blocks.length) return;
    const r = run.rimRand;
    while (run.rimAt <= t) {
      run.rimAt += 0.09;
      for (const b of run.blocks.slice(0, 6)) {
        if (r.next() > (this.budget.density * victimDensity(run.spec.victims ?? 0)) / Math.sqrt(Math.max(1, run.blocks.length) * 0.75 + 0.25)) continue;
        const side = Math.floor(r.next() * 4);
        const u = r.range(-0.48, 0.48);
        const ex = side < 2 ? (side ? 0.5 : -0.5) : u;
        const ez = side < 2 ? u : side === 2 ? 0.5 : -0.5;
        const s = r.range(0.06, 0.13);
        this.debris.spawn({ kind: 'solid', x: b.x + ex * 0.96, y: -0.04, z: b.z + ez * 0.96, vx: -ex * 0.3, vy: r.range(-0.2, 0.2), vz: -ez * 0.3, sx: s, sy: s * 0.8, sz: s, color: r.next() < 0.7 ? run.ctx.palette.side : run.ctx.palette.top, life: 1.1, gravity: 9.8, spin: 3 }, r.next);
        if (r.next() < 0.35) run.ctx.smoke.spawn({ x: b.x + ex * 0.9, y: -0.05, z: b.z + ez * 0.9, vy: -0.5, life: 0.7, size: 0.18, sizeEnd: 0.45, color: '#a09080', alpha: 0.4, alphaEnd: 0, drag: 1.5 });
      }
    }
  }

  /** Layered sound: anticipation, charge, impact (sample-accurately scheduled), debris tail. */
  private sounds(run: Running, t: number, lead: number) {
    const id = run.spec.effect.id;
    const once = (k: string, fn: () => void) => {
      if (run.sounds.has(k)) return;
      run.sounds.add(k);
      fn();
    };
    if (!run.blocks.length) {
      if (t >= 0) once('impact', () => audio.effect('collapse', 'impact', 0, run.shrinkBlocks.length));
      return;
    }
    if (t >= -lead && t < -0.5) once('anticipation', () => audio.effect(id, 'anticipation', 0, run.blocks.length));
    if (t >= -0.45 && t < 0) {
      once('charge', () => audio.effect(id, 'charge', 0, run.blocks.length));
      // Schedule the impact on the audio clock so it lands exactly on the break.
      once('impact', () => audio.effect(id, 'impact', -t, run.blocks.length));
    }
    if (t >= 0) {
      once('impact', () => audio.effect(id, 'impact', 0, run.blocks.length));
      once('tail', () => audio.effect(id, 'tail', 0.12, run.blocks.length));
    }
  }

  /** Small dust puff at a foot (sprint). Visual only, local player only. */
  puff(x: number, z: number, color: string, n = 2) {
    const count = Math.max(1, Math.round(n * this.budget.density));
    for (let i = 0; i < count; i++)
      this.smoke.spawn({ x: x + (Math.random() - 0.5) * 0.2, y: 0.04, z: z + (Math.random() - 0.5) * 0.2, vx: (Math.random() - 0.5) * 0.6, vy: 0.25 + Math.random() * 0.3, vz: (Math.random() - 0.5) * 0.6, life: 0.55, size: 0.12, sizeEnd: 0.32, color, alpha: 0.5, alphaEnd: 0, drag: 2.5 });
  }

  /** Reveal: a short column of light in the player's colour where they materialize. */
  materialize(x: number, z: number, color: string) {
    const n = Math.max(4, Math.round(14 * this.budget.density));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.glow.spawn({ x: x + Math.cos(a) * 0.35, y: 0.05 + Math.random() * 0.2, z: z + Math.sin(a) * 0.35, vx: -Math.cos(a) * 0.3, vy: 1.6 + Math.random() * 1.2, vz: -Math.sin(a) * 0.3, life: 0.5, size: 0.12, sizeEnd: 0.02, color: '#ffffff', colorEnd: color, alpha: 1, alphaEnd: 0, drag: 2 });
    }
    this.rings.spawn({ x, y: 0.04, z, from: 0.15, to: 0.7, life: 0.4, color, width: 0.35, opacity: 0.9 });
  }

  /** Victory confetti (flat coloured paper pieces) + sparkles around the winner. */
  confetti(x: number, z: number, colors: string[], light = true) {
    const n = Math.max(10, Math.round(40 * this.budget.density));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.6 + Math.random() * 1.8;
      this.debris.spawn({ kind: 'solid', x: x + Math.cos(a) * 0.2, y: 1.6 + Math.random() * 0.6, z: z + Math.sin(a) * 0.2, vx: Math.cos(a) * sp, vy: 2.5 + Math.random() * 2.5, vz: Math.sin(a) * sp, sx: 0.09, sy: 0.012, sz: 0.06, color: colors[i % colors.length], life: 2.6, gravity: 2.2, spin: 14, shrink: false }, Math.random);
    }
    for (let i = 0; i < Math.round(n / 2); i++)
      this.glow.spawn({ x: x + (Math.random() - 0.5) * 1.2, y: 0.4 + Math.random() * 1.6, z: z + (Math.random() - 0.5) * 1.2, vy: 0.4, life: 0.8, size: 0.12, sizeEnd: 0.02, color: '#fff6c0', colorEnd: '#ffb020', alpha: 1, alphaEnd: 0 });
    this.rings.spawn({ x, y: 0.04, z, from: 0.2, to: 1.4, life: 0.7, color: '#ffd23f', width: 0.3 });
    if (light) this.lights.flash(x, 2.2, z, '#ffe08a', 4, 0.8, 5);
  }

  /** Releases the current effect (cleanup phase, round change or unmount). */
  end(completed = false) {
    const run = this.running;
    if (!run) return;
    if (completed) this.finished.add(run.spec.key);
    if (this.finished.size > 50) this.finished = new Set([...this.finished].slice(-20));
    // Owned objects use module-level geometries; per-effect materials are in `tracked`.
    for (const o of run.owned) this.root.remove(o);
    run.tracked.forEach((r) => r.dispose());
    this.running = null;
    perfCounters.effects = 0;
  }

  /** Clears everything instantly (match change, lab reset). */
  reset() {
    this.end();
    this.glow.clear();
    this.smoke.clear();
    this.debris.clear();
    this.rings.clear();
    this.bolt.clear();
    this.lights.clear();
    this.trails.clear();
    this.finished.clear();
  }

  get stats() {
    return { particles: this.glow.active + this.smoke.active, debris: this.debris.active, rings: this.rings.active, bolt: this.bolt.active, running: this.running ? 1 : 0, owned: this.running?.owned.length ?? 0 };
  }

  dispose() {
    this.reset();
    this.glow.dispose();
    this.smoke.dispose();
    this.debris.dispose();
    this.rings.dispose();
    this.bolt.dispose();
    this.lights.dispose();
    this.trails.dispose();
  }
}

/** Particle multiplier when kill effects play on `victims` players at the same moment (1 → 0.55 at 5+). */
export function victimDensity(victims: number): number {
  return 1 / (1 + 0.16 * Math.min(5, Math.max(0, victims)));
}
