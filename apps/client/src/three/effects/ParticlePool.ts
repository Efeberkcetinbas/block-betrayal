import * as THREE from 'three';

/**
 * One fixed-size particle buffer drawn with a single Points draw call. Particles are recycled in a
 * ring (no allocation per spawn). Two instances exist: additive (sparks, energy, fire) and alpha
 * (dust, smoke). Positions are in the effect group's space (world units).
 */
export interface ParticleSpawn {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  life: number;
  size: number;
  sizeEnd?: number;
  color: THREE.ColorRepresentation;
  colorEnd?: THREE.ColorRepresentation;
  alpha?: number;
  alphaEnd?: number;
  gravity?: number;
  drag?: number;
  /** Pull toward (ax, ay, az) with this acceleration (black hole / charge). */
  attract?: number;
  ax?: number;
  ay?: number;
  az?: number;
  /** Angular velocity around the vertical axis through (ax, az). */
  swirl?: number;
  /** 0 = soft round, 1 = hard square pixel, 2 = streak (stretched by velocity). */
  shape?: 0 | 1 | 2;
  delay?: number;
}

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute float aShape;
attribute vec3 aColor;
uniform float uScale;
varying float vAlpha;
varying float vShape;
varying vec3 vColor;
void main() {
  vAlpha = aAlpha;
  vShape = aShape;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(0.0, aSize * uScale);
}`;

const FRAG = /* glsl */ `
varying float vAlpha;
varying float vShape;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a;
  if (vShape > 0.5 && vShape < 1.5) {
    a = 1.0;
  } else if (vShape > 1.5) {
    a = smoothstep(0.5, 0.0, abs(p.x) * 3.0 + abs(p.y) * 0.9);
  } else {
    float d = length(p);
    a = smoothstep(0.5, 0.05, d);
  }
  if (a * vAlpha < 0.01) discard;
  gl_FragColor = vec4(vColor, a * vAlpha);
}`;

const c0 = new THREE.Color();
const c1 = new THREE.Color();

export class ParticlePool {
  readonly points: THREE.Points;
  private readonly cap: number;
  private head = 0;
  private live = 0;
  /** Idle pools skip their per-frame loop entirely. */
  private pending = false;
  // Simulation state (structure of arrays).
  private px: Float32Array;
  private py: Float32Array;
  private pz: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private vz: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private s0: Float32Array;
  private s1: Float32Array;
  private col0: Float32Array;
  private col1: Float32Array;
  private a0: Float32Array;
  private a1: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private att: Float32Array;
  private ax: Float32Array;
  private ay: Float32Array;
  private az: Float32Array;
  private swirl: Float32Array;
  // GPU attributes.
  private pos: THREE.BufferAttribute;
  private size: THREE.BufferAttribute;
  private alpha: THREE.BufferAttribute;
  private color: THREE.BufferAttribute;
  private shape: THREE.BufferAttribute;
  private material: THREE.ShaderMaterial;

  constructor(capacity: number, additive: boolean) {
    this.cap = capacity;
    const f = () => new Float32Array(capacity);
    this.px = f();
    this.py = f();
    this.pz = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.age = f();
    this.life = f();
    this.s0 = f();
    this.s1 = f();
    this.col0 = new Float32Array(capacity * 3);
    this.col1 = new Float32Array(capacity * 3);
    this.a0 = f();
    this.a1 = f();
    this.grav = f();
    this.drag = f();
    this.att = f();
    this.ax = f();
    this.ay = f();
    this.az = f();
    this.swirl = f();
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.size = new THREE.BufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    this.alpha = new THREE.BufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.shape = new THREE.BufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('aSize', this.size);
    g.setAttribute('aAlpha', this.alpha);
    g.setAttribute('aColor', this.color);
    g.setAttribute('aShape', this.shape);
    g.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 40 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = additive ? 12 : 11;
    this.age.fill(1e9);
    this.life.fill(1);
  }

  get active() {
    return this.live;
  }

  /** Points are sized in world units: pixels per unit = camera zoom × device pixel ratio. */
  setScale(pixelsPerUnit: number) {
    // ×1.5: particles must read at the isometric game zoom.
    this.material.uniforms.uScale.value = pixelsPerUnit * 1.5;
  }

  spawn(o: ParticleSpawn) {
    this.pending = true;
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    this.px[i] = o.x;
    this.py[i] = o.y;
    this.pz[i] = o.z;
    this.vx[i] = o.vx ?? 0;
    this.vy[i] = o.vy ?? 0;
    this.vz[i] = o.vz ?? 0;
    this.age[i] = -(o.delay ?? 0);
    this.life[i] = Math.max(0.01, o.life);
    this.s0[i] = o.size;
    this.s1[i] = o.sizeEnd ?? o.size;
    c0.set(o.color);
    c1.set(o.colorEnd ?? o.color);
    this.col0[i * 3] = c0.r;
    this.col0[i * 3 + 1] = c0.g;
    this.col0[i * 3 + 2] = c0.b;
    this.col1[i * 3] = c1.r;
    this.col1[i * 3 + 1] = c1.g;
    this.col1[i * 3 + 2] = c1.b;
    this.a0[i] = o.alpha ?? 1;
    this.a1[i] = o.alphaEnd ?? 0;
    this.grav[i] = o.gravity ?? 0;
    this.drag[i] = o.drag ?? 0;
    this.att[i] = o.attract ?? 0;
    this.ax[i] = o.ax ?? 0;
    this.ay[i] = o.ay ?? 0;
    this.az[i] = o.az ?? 0;
    this.swirl[i] = o.swirl ?? 0;
    this.shape.array[i] = o.shape ?? 0;
  }

  update(dt: number) {
    if (this.live === 0 && !this.pending) return;
    this.pending = false;
    let live = 0;
    let maxIndex = -1;
    const P = this.pos.array as Float32Array;
    const S = this.size.array as Float32Array;
    const A = this.alpha.array as Float32Array;
    const C = this.color.array as Float32Array;
    for (let i = 0; i < this.cap; i++) {
      const age = this.age[i] + dt;
      this.age[i] = age;
      const life = this.life[i];
      if (age < 0 || age >= life) {
        if (age < 0) live++; // delayed spawn: keep the pool awake
        A[i] = 0;
        S[i] = 0;
        continue;
      }
      live++;
      maxIndex = i;
      if (this.att[i] !== 0) {
        const dx = this.ax[i] - this.px[i];
        const dy = this.ay[i] - this.py[i];
        const dz = this.az[i] - this.pz[i];
        const d = Math.hypot(dx, dy, dz) + 0.05;
        const k = (this.att[i] * dt) / d;
        this.vx[i] += dx * k;
        this.vy[i] += dy * k;
        this.vz[i] += dz * k;
      }
      if (this.swirl[i] !== 0) {
        const rx = this.px[i] - this.ax[i];
        const rz = this.pz[i] - this.az[i];
        const w = this.swirl[i] * dt;
        this.px[i] = this.ax[i] + rx * Math.cos(w) - rz * Math.sin(w);
        this.pz[i] = this.az[i] + rx * Math.sin(w) + rz * Math.cos(w);
      }
      const drag = Math.max(0, 1 - this.drag[i] * dt);
      this.vx[i] *= drag;
      this.vy[i] = this.vy[i] * drag - this.grav[i] * dt;
      this.vz[i] *= drag;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      const k = age / life;
      P[i * 3] = this.px[i];
      P[i * 3 + 1] = this.py[i];
      P[i * 3 + 2] = this.pz[i];
      S[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * k;
      A[i] = this.a0[i] + (this.a1[i] - this.a0[i]) * k;
      for (let c = 0; c < 3; c++) C[i * 3 + c] = this.col0[i * 3 + c] + (this.col1[i * 3 + c] - this.col0[i * 3 + c]) * k;
    }
    this.live = live;
    this.points.geometry.setDrawRange(0, maxIndex + 1);
    // An empty pool is hidden so it costs no draw call (toggling visibility never recompiles shaders).
    this.points.visible = maxIndex >= 0;
    if (maxIndex >= 0) {
      this.pos.needsUpdate = true;
      this.size.needsUpdate = true;
      this.alpha.needsUpdate = true;
      this.color.needsUpdate = true;
      this.shape.needsUpdate = true;
    }
  }

  clear() {
    this.age.fill(1e9);
    this.live = 0;
    this.points.geometry.setDrawRange(0, 0);
    this.points.visible = false;
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
