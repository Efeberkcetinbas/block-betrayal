import * as THREE from 'three';

/**
 * Pooled block fragments: one InstancedMesh per material kind (solid / glowing / glass), so any
 * number of fragments costs three draw calls. Fragments are purely visual: no collisions, no
 * influence on players or blocks.
 */
export type DebrisKind = 'solid' | 'glow' | 'glass';

export interface DebrisSpawn {
  kind: DebrisKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Fragment size (x, y, z). */
  sx: number;
  sy: number;
  sz: number;
  color: THREE.ColorRepresentation;
  life: number;
  gravity?: number;
  spin?: number;
  /** Pull toward a point (vortex / portal), with optional swirl. */
  attract?: number;
  ax?: number;
  ay?: number;
  az?: number;
  swirl?: number;
  /** Shrink to nothing over the last part of life (default true). */
  shrink?: boolean;
  delay?: number;
}

interface Slot {
  alive: boolean;
  age: number;
  life: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  w: THREE.Vector3;
  s: THREE.Vector3;
  g: number;
  att: number;
  a: THREE.Vector3;
  swirl: number;
  shrink: boolean;
}

const tmp = new THREE.Object3D();
const col = new THREE.Color();
const unit = new THREE.BoxGeometry(1, 1, 1);

class DebrisPool {
  readonly mesh: THREE.InstancedMesh;
  private slots: Slot[];
  private head = 0;
  live = 0;
  private dirty = false;

  constructor(
    cap: number,
    material: THREE.Material,
    readonly kind: DebrisKind,
  ) {
    this.mesh = new THREE.InstancedMesh(unit, material, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.slots = Array.from({ length: cap }, () => ({
      alive: false,
      age: 0,
      life: 1,
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      r: new THREE.Euler(),
      w: new THREE.Vector3(),
      s: new THREE.Vector3(1, 1, 1),
      g: 9.8,
      att: 0,
      a: new THREE.Vector3(),
      swirl: 0,
      shrink: true,
    }));
    for (let i = 0; i < cap; i++) this.mesh.setColorAt(i, col.set('#ffffff'));
  }

  spawn(o: DebrisSpawn, rand: () => number) {
    const i = this.head;
    this.head = (this.head + 1) % this.slots.length;
    const s = this.slots[i];
    s.alive = true;
    s.age = -(o.delay ?? 0);
    s.life = o.life;
    s.p.set(o.x, o.y, o.z);
    s.v.set(o.vx, o.vy, o.vz);
    s.r.set(rand() * 6, rand() * 6, rand() * 6);
    const spin = o.spin ?? 6;
    s.w.set((rand() - 0.5) * spin, (rand() - 0.5) * spin, (rand() - 0.5) * spin);
    s.s.set(o.sx, o.sy, o.sz);
    s.g = o.gravity ?? 9.8;
    s.att = o.attract ?? 0;
    s.a.set(o.ax ?? 0, o.ay ?? 0, o.az ?? 0);
    s.swirl = o.swirl ?? 0;
    s.shrink = o.shrink ?? true;
    this.mesh.setColorAt(i, col.set(o.color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.dirty = true;
  }

  update(dt: number) {
    if (!this.dirty && this.live === 0) return;
    this.dirty = false;
    let live = 0;
    let maxIndex = -1;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.alive = false;
        tmp.scale.setScalar(0);
        tmp.updateMatrix();
        this.mesh.setMatrixAt(i, tmp.matrix);
        continue;
      }
      live++;
      maxIndex = Math.max(maxIndex, i);
      if (s.age < 0) {
        tmp.scale.setScalar(0);
        tmp.updateMatrix();
        this.mesh.setMatrixAt(i, tmp.matrix);
        continue;
      }
      if (s.att) {
        const dx = s.a.x - s.p.x;
        const dy = s.a.y - s.p.y;
        const dz = s.a.z - s.p.z;
        const d = Math.hypot(dx, dy, dz) + 0.05;
        s.v.x += (dx / d) * s.att * dt;
        s.v.y += (dy / d) * s.att * dt;
        s.v.z += (dz / d) * s.att * dt;
        s.v.multiplyScalar(Math.max(0, 1 - 1.5 * dt));
      }
      if (s.swirl) {
        const rx = s.p.x - s.a.x;
        const rz = s.p.z - s.a.z;
        const w = s.swirl * dt;
        s.p.x = s.a.x + rx * Math.cos(w) - rz * Math.sin(w);
        s.p.z = s.a.z + rx * Math.sin(w) + rz * Math.cos(w);
      }
      s.v.y -= s.g * dt;
      s.p.addScaledVector(s.v, dt);
      s.r.x += s.w.x * dt;
      s.r.y += s.w.y * dt;
      s.r.z += s.w.z * dt;
      const k = s.age / s.life;
      const scale = s.shrink && k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
      tmp.position.copy(s.p);
      tmp.rotation.copy(s.r);
      tmp.scale.copy(s.s).multiplyScalar(Math.max(0.0001, scale));
      tmp.updateMatrix();
      this.mesh.setMatrixAt(i, tmp.matrix);
    }
    this.live = live;
    this.mesh.count = maxIndex + 1;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    for (const s of this.slots) s.alive = false;
    this.live = 0;
    this.mesh.count = 0;
  }
}

export class DebrisSystem {
  readonly group = new THREE.Group();
  private pools: Record<DebrisKind, DebrisPool>;
  private materials: THREE.Material[];

  constructor(cap: number, shadows: boolean) {
    const solid = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
    const glow = new THREE.MeshBasicMaterial({ toneMapped: false });
    const glass = new THREE.MeshStandardMaterial({ roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.75, emissive: '#5fb7ff', emissiveIntensity: 0.35 });
    this.materials = [solid, glow, glass];
    this.pools = {
      solid: new DebrisPool(cap, solid, 'solid'),
      glow: new DebrisPool(Math.ceil(cap * 0.6), glow, 'glow'),
      glass: new DebrisPool(Math.ceil(cap * 0.5), glass, 'glass'),
    };
    this.pools.solid.mesh.castShadow = shadows;
    for (const p of Object.values(this.pools)) this.group.add(p.mesh);
  }

  get active() {
    return this.pools.solid.live + this.pools.glow.live + this.pools.glass.live;
  }

  spawn(o: DebrisSpawn, rand: () => number) {
    this.pools[o.kind].spawn(o, rand);
  }

  update(dt: number) {
    for (const p of Object.values(this.pools)) p.update(dt);
  }

  clear() {
    for (const p of Object.values(this.pools)) p.clear();
  }

  dispose() {
    for (const p of Object.values(this.pools)) p.mesh.dispose();
    this.materials.forEach((m) => m.dispose());
  }
}
