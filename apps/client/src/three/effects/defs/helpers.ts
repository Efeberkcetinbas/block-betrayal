import * as THREE from 'three';
import type { EffectContext, TargetBlock } from '../types';

/** Dust cloud around a block (alpha particles). */
export function dust(ctx: EffectContext, b: { x: number; z: number }, n: number, color: string, opts: { speed?: number; up?: number; size?: number; life?: number; y?: number } = {}) {
  const r = ctx.rand;
  const count = ctx.count(n, 2);
  for (let i = 0; i < count; i++) {
    const a = r.range(0, Math.PI * 2);
    const sp = r.range(0.3, 1) * (opts.speed ?? 1.6);
    ctx.smoke.spawn({
      x: b.x + Math.cos(a) * 0.3,
      y: (opts.y ?? 0.05) + r.range(-0.1, 0.2),
      z: b.z + Math.sin(a) * 0.3,
      vx: Math.cos(a) * sp,
      vy: r.range(0.2, 1) * (opts.up ?? 0.9),
      vz: Math.sin(a) * sp,
      life: (opts.life ?? 1.5) * r.range(0.7, 1.2),
      size: (opts.size ?? 0.35) * r.range(0.6, 1),
      sizeEnd: (opts.size ?? 0.35) * r.range(1.8, 2.8),
      color,
      alpha: 0.55,
      alphaEnd: 0,
      drag: 2.2,
      gravity: -0.15,
    });
  }
}

/** Fast glowing sparks (additive, streaks). */
export function sparks(ctx: EffectContext, b: { x: number; z: number }, n: number, colors: string[], opts: { speed?: number; up?: number; gravity?: number; life?: number; size?: number; y?: number; shape?: 0 | 1 | 2 } = {}) {
  const r = ctx.rand;
  const count = ctx.count(n, 2);
  for (let i = 0; i < count; i++) {
    const a = r.range(0, Math.PI * 2);
    const sp = r.range(0.4, 1) * (opts.speed ?? 5);
    ctx.glow.spawn({
      x: b.x + r.range(-0.2, 0.2),
      y: (opts.y ?? 0.1) + r.range(0, 0.2),
      z: b.z + r.range(-0.2, 0.2),
      vx: Math.cos(a) * sp,
      vy: r.range(0.3, 1) * (opts.up ?? 4),
      vz: Math.sin(a) * sp,
      life: (opts.life ?? 0.6) * r.range(0.6, 1.2),
      size: (opts.size ?? 0.12) * r.range(0.7, 1.3),
      sizeEnd: 0.02,
      color: r.pick(colors),
      colorEnd: colors[colors.length - 1],
      alpha: 1,
      alphaEnd: 0,
      gravity: opts.gravity ?? 9,
      drag: 1.2,
      shape: opts.shape ?? 2,
    });
  }
}

/** Fire / energy burst that rises and fades. */
export function burst(ctx: EffectContext, b: { x: number; z: number }, n: number, color: string, colorEnd: string, opts: { speed?: number; up?: number; size?: number; life?: number; y?: number; gravity?: number } = {}) {
  const r = ctx.rand;
  const count = ctx.count(n, 2);
  for (let i = 0; i < count; i++) {
    const a = r.range(0, Math.PI * 2);
    const sp = r.range(0.2, 1) * (opts.speed ?? 2.2);
    ctx.glow.spawn({
      x: b.x + r.range(-0.25, 0.25),
      y: (opts.y ?? 0.15) + r.range(0, 0.25),
      z: b.z + r.range(-0.25, 0.25),
      vx: Math.cos(a) * sp,
      vy: r.range(0.4, 1) * (opts.up ?? 2.5),
      vz: Math.sin(a) * sp,
      life: (opts.life ?? 0.7) * r.range(0.6, 1.2),
      size: (opts.size ?? 0.45) * r.range(0.7, 1.2),
      sizeEnd: (opts.size ?? 0.45) * 0.2,
      color,
      colorEnd,
      alpha: 0.95,
      alphaEnd: 0,
      drag: 2.5,
      gravity: opts.gravity ?? -0.6,
    });
  }
}

/** Shakes the intact blocks (amplitude in world units). */
export function tremble(ctx: EffectContext, amp: number, stepped = false) {
  for (const b of ctx.cells) {
    const q = stepped ? Math.round(ctx.rand.range(-1, 1)) : ctx.rand.range(-1, 1);
    b.group.position.set(b.x + q * amp, ctx.rand.range(-0.5, 0.5) * amp * 0.4, b.z + ctx.rand.range(-1, 1) * amp);
  }
}

/** Crack overlay opacity 0..1 (per-block material owned by the manager). */
export function cracks(ctx: EffectContext, k: number) {
  for (const b of ctx.cells) (b.crack.material as THREE.MeshBasicMaterial).opacity = Math.max(0, Math.min(1, k));
}

/** Clone a block's materials so this effect can tint them without touching shared materials. */
export function ownBlockMaterials(ctx: EffectContext, b: TargetBlock) {
  const top = ctx.track((b.top.material as THREE.MeshStandardMaterial).clone());
  const body = ctx.track((b.body.material as THREE.MeshStandardMaterial).clone());
  b.top.material = top;
  b.body.material = body;
  return { top, body };
}

export const smoothstep = (a: number, b: number, x: number) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/* Swirl disc used by the black hole and the void portal. */
const VORTEX_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const VORTEX_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform vec3 uRim;
uniform vec3 uCore;
uniform float uArms;
varying vec2 vUv;
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p) * 2.0;
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float arms = sin(a * uArms + r * 11.0 - uTime * 7.0) * 0.5 + 0.5;
  vec3 col = mix(uCore, uRim, arms * smoothstep(0.15, 0.95, r));
  col = mix(vec3(0.0), col, smoothstep(0.0, 0.42, r));
  float alpha = smoothstep(1.0, 0.72, r) * uOpacity * (0.65 + 0.35 * arms);
  gl_FragColor = vec4(col, alpha);
}`;

export function vortexMaterial(rim: string, core: string, arms = 3) {
  return new THREE.ShaderMaterial({
    vertexShader: VORTEX_VERT,
    fragmentShader: VORTEX_FRAG,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uRim: { value: new THREE.Color(rim) }, uCore: { value: new THREE.Color(core) }, uArms: { value: arms } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export const discGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
export const sphereGeo = new THREE.SphereGeometry(1, 16, 12);
export const coneGeo = new THREE.ConeGeometry(0.06, 0.45, 5);
export const torusGeo = new THREE.TorusGeometry(1, 0.035, 6, 48).rotateX(Math.PI / 2);
export const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0);
export const rockGeo = new THREE.DodecahedronGeometry(1, 0);

import { BODY_H, TOP_H, bodyGeo, topGeo } from '../../blockMaterials';
/** A block-shaped group (top + body) with one material — used for glitch ghosts. */
export function topAndBody(material: THREE.Material) {
  const g = new THREE.Group();
  const t = new THREE.Mesh(topGeo, material);
  t.position.y = -TOP_H / 2;
  const b = new THREE.Mesh(bodyGeo, material);
  b.position.y = -TOP_H - BODY_H / 2;
  g.add(t, b);
  return g;
}
