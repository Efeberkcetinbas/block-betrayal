import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { Rand } from './config';

/* ───────────────────────── Shockwave rings ───────────────────────── */

const RING_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uWidth;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float ring = smoothstep(1.0, 1.0 - uWidth * 0.35, d) * smoothstep(1.0 - uWidth, 1.0 - uWidth * 0.5, d);
  float a = ring * uOpacity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}`;

interface Ring {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  age: number;
  life: number;
  from: number;
  to: number;
  opacity: number;
  active: boolean;
}

const ringGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

/** Pooled expanding rings on the ground plane (or tilted for energy rings). */
export class ShockwaveRenderer {
  readonly group = new THREE.Group();
  private rings: Ring[] = [];

  constructor(count = 8) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        uniforms: { uColor: { value: new THREE.Color('#ffffff') }, uOpacity: { value: 0 }, uWidth: { value: 0.3 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 13;
      this.group.add(mesh);
      this.rings.push({ mesh, age: 0, life: 1, from: 0, to: 1, opacity: 1, active: false });
    }
  }

  spawn(o: { x: number; y: number; z: number; from: number; to: number; life: number; color: THREE.ColorRepresentation; opacity?: number; width?: number; tilt?: number; delay?: number }) {
    const r = this.rings.find((x) => !x.active) ?? this.rings[0];
    r.active = true;
    r.age = -(o.delay ?? 0);
    r.life = o.life;
    r.from = o.from;
    r.to = o.to;
    r.opacity = o.opacity ?? 1;
    r.mesh.position.set(o.x, o.y, o.z);
    r.mesh.rotation.set(o.tilt ?? 0, 0, 0);
    r.mesh.material.uniforms.uColor.value.set(o.color);
    r.mesh.material.uniforms.uWidth.value = o.width ?? 0.3;
  }

  update(dt: number) {
    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      if (r.age < 0) {
        r.mesh.visible = false;
        continue;
      }
      const k = r.age / r.life;
      const e = 1 - Math.pow(1 - k, 3);
      const s = (r.from + (r.to - r.from) * e) * 2;
      r.mesh.visible = true;
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.uniforms.uOpacity.value = r.opacity * (1 - k);
    }
  }

  get active() {
    return this.rings.filter((r) => r.active).length;
  }

  clear() {
    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
  }

  dispose() {
    for (const r of this.rings) r.mesh.material.dispose();
  }
}

/* ───────────────────────── Lightning ───────────────────────── */

type V3 = [number, number, number];

/**
 * Procedural branching bolt (midpoint displacement). Rendered with fat lines (core + glow) and
 * regenerated every ~45 ms while active, so it flickers and never looks static.
 */
export class LightningGenerator {
  readonly group = new THREE.Group();
  private core: LineSegments2;
  private glow: LineSegments2;
  private coreMat: LineMaterial;
  private glowMat: LineMaterial;
  private geoCore = new LineSegmentsGeometry();
  private geoGlow = new LineSegmentsGeometry();
  private regenIn = 0;
  private until = -1;
  private now = 0;
  private from: V3 = [0, 8, 0];
  private targets: V3[] = [];
  private branches = 2;
  intensity = 0;
  /** Reduced Flashing: dimmer, calmer bolt. */
  dim = false;

  constructor(color = '#bfe6ff') {
    this.coreMat = new LineMaterial({ color: 0xffffff, linewidth: 2.4, transparent: true, depthWrite: false, toneMapped: false });
    this.glowMat = new LineMaterial({ color: new THREE.Color(color).getHex(), linewidth: 9, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.core = new LineSegments2(this.geoCore, this.coreMat);
    this.glow = new LineSegments2(this.geoGlow, this.glowMat);
    this.core.frustumCulled = false;
    this.glow.frustumCulled = false;
    this.core.renderOrder = 15;
    this.glow.renderOrder = 14;
    this.group.add(this.glow, this.core);
    this.group.visible = false;
  }

  setResolution(w: number, h: number) {
    this.coreMat.resolution.set(w, h);
    this.glowMat.resolution.set(w, h);
  }

  setColor(color: THREE.ColorRepresentation) {
    this.glowMat.color.set(color);
  }

  /** Strike from `from` to every target (one trunk, forks to each target) for `duration` seconds. */
  strike(from: V3, targets: V3[], duration: number, branches: number) {
    this.from = from;
    this.targets = targets;
    this.until = this.now + duration;
    this.branches = branches;
    this.regenIn = 0;
  }

  /** Short arcs that crawl over a spot (after impact). */
  arcs(center: V3, radius: number, duration: number) {
    const ts: V3[] = [];
    this.from = [center[0], center[1] + 0.25, center[2]];
    for (let i = 0; i < 3; i++) ts.push([center[0] + (Math.random() - 0.5) * radius * 2, center[1], center[2] + (Math.random() - 0.5) * radius * 2]);
    this.targets = ts;
    this.until = this.now + duration;
    this.branches = 0;
    this.regenIn = 0;
  }

  private build(rand: () => number): number[] {
    const out: number[] = [];
    const seg = (a: V3, b: V3, rough: number, depth: number) => {
      if (depth <= 0) {
        out.push(...a, ...b);
        return;
      }
      const m: V3 = [
        (a[0] + b[0]) / 2 + (rand() - 0.5) * rough,
        (a[1] + b[1]) / 2 + (rand() - 0.5) * rough * 0.4,
        (a[2] + b[2]) / 2 + (rand() - 0.5) * rough,
      ];
      seg(a, m, rough * 0.55, depth - 1);
      seg(m, b, rough * 0.55, depth - 1);
    };
    const len = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const c: V3 = this.targets.reduce<V3>((acc, t) => [acc[0] + t[0] / this.targets.length, acc[1] + t[1] / this.targets.length, acc[2] + t[2] / this.targets.length], [0, 0, 0]);
    // Trunk to a fork point just above the targets, then forks.
    const fork: V3 = this.targets.length > 1 ? [c[0], c[1] + 1.2, c[2]] : c;
    const trunkLen = len(this.from, fork);
    seg(this.from, fork, Math.max(0.3, trunkLen * 0.18), 5);
    for (const t of this.targets) if (this.targets.length > 1 || fork !== t) seg(fork, t, Math.max(0.15, len(fork, t) * 0.3), 3);
    // Side branches that die out in the air.
    for (let b = 0; b < this.branches; b++) {
      const k = 0.25 + rand() * 0.5;
      const p: V3 = [this.from[0] + (fork[0] - this.from[0]) * k, this.from[1] + (fork[1] - this.from[1]) * k, this.from[2] + (fork[2] - this.from[2]) * k];
      const end: V3 = [p[0] + (rand() - 0.5) * 2.2, p[1] - 0.8 - rand() * 1.4, p[2] + (rand() - 0.5) * 2.2];
      seg(p, end, 0.5, 3);
    }
    return out;
  }

  update(dt: number, rand: Rand) {
    this.now += dt;
    const on = this.now < this.until;
    this.group.visible = on;
    if (!on) {
      this.intensity = Math.max(0, this.intensity - dt * 10);
      return;
    }
    this.regenIn -= dt;
    if (this.regenIn <= 0) {
      this.regenIn = 0.045;
      const pts = this.build(rand.next);
      this.geoCore.setPositions(pts);
      this.geoGlow.setPositions(pts);
      // Flicker.
      const f = this.dim ? 0.5 : 0.55 + rand.next() * 0.45;
      this.coreMat.opacity = f;
      this.glowMat.opacity = (this.dim ? 0.18 : 0.35) * f;
      this.intensity = f;
    }
  }

  get active() {
    return this.group.visible ? 1 : 0;
  }

  clear() {
    this.until = -1;
    this.group.visible = false;
  }

  dispose() {
    this.geoCore.dispose();
    this.geoGlow.dispose();
    this.coreMat.dispose();
    this.glowMat.dispose();
  }
}

/* ───────────────────────── Flash lights ───────────────────────── */

/**
 * A FIXED number of point lights, always mounted (intensity 0 when idle). Adding/removing lights
 * mid-round forces every lit material to recompile — the old per-block lights caused visible
 * hitches at the collapse. Low quality has no flash lights at all.
 */
export class LightPool {
  readonly group = new THREE.Group();
  readonly lights: THREE.PointLight[] = [];
  private fades: { from: number; dur: number; age: number; active: boolean }[] = [];

  constructor(count: number) {
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight('#ffffff', 0, 6, 2);
      l.position.set(0, -50, 0);
      this.group.add(l);
      this.lights.push(l);
      this.fades.push({ from: 0, dur: 0, age: 0, active: false });
    }
  }

  /** Flash at a point: peak intensity decaying over `dur` seconds. No-op when there are no lights. */
  flash(x: number, y: number, z: number, color: THREE.ColorRepresentation, intensity: number, dur: number, distance = 6) {
    if (!this.lights.length) return -1;
    let i = this.fades.findIndex((f) => !f.active);
    if (i < 0) i = 0;
    const l = this.lights[i];
    l.position.set(x, y, z);
    l.color.set(color);
    l.distance = distance;
    l.intensity = intensity;
    this.fades[i] = { from: intensity, dur, age: 0, active: true };
    return i;
  }

  /** Hold a light at a given intensity this frame (charge glows). */
  hold(index: number, intensity: number) {
    const l = this.lights[index];
    if (!l) return;
    l.intensity = intensity;
    this.fades[index].active = true;
    this.fades[index].from = intensity;
    this.fades[index].age = 0;
  }

  update(dt: number) {
    this.fades.forEach((f, i) => {
      if (!f.active) return;
      f.age += dt;
      const k = f.dur > 0 ? f.age / f.dur : 1;
      if (k >= 1) {
        f.active = false;
        this.lights[i].intensity = 0;
      } else this.lights[i].intensity = f.from * (1 - k) * (1 - k);
    });
  }

  clear() {
    this.fades.forEach((f, i) => {
      f.active = false;
      this.lights[i].intensity = 0;
    });
  }

  dispose() {
    this.lights.forEach((l) => l.dispose());
  }
}
