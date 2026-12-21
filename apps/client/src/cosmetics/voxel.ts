import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Tiny voxel DSL: boxes with baked vertex colours, merged into one geometry (one draw call). */
export type Part = THREE.BufferGeometry;
const tmp = new THREE.Color();

export function paint(g: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  tmp.set(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) tmp.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Box of size (w,h,d) centred at (x,y,z). Optional rotation (radians, XYZ). */
export function B(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, rx = 0, ry = 0, rz = 0): Part {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return paint(flat(g), color);
}

/** Cylinder (low poly) centred at (x,y,z), axis Y unless rotated. */
export function C(rTop: number, rBot: number, h: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, seg = 8, rx = 0, ry = 0, rz = 0): Part {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return paint(flat(g), color);
}

/** Torus (rings, halos) centred at (x,y,z), lying flat unless rotated. */
export function T(r: number, tube: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, rx = Math.PI / 2, seg = 16): Part {
  const g = new THREE.TorusGeometry(r, tube, 6, seg);
  g.applyMatrix4(new THREE.Matrix4().makeRotationX(rx));
  g.translate(x, y, z);
  return paint(flat(g), color);
}

/** Sphere-ish (icosahedron) — bubbles, pom-poms, noses. */
export function S(r: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, detail = 1): Part {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.translate(x, y, z);
  return paint(flat(g), color);
}

/** Stepped voxel cone (party / wizard hats): `steps` boxes shrinking upward. */
export function stepCone(base: number, height: number, steps: number, x: number, y: number, z: number, color: THREE.ColorRepresentation | ((i: number) => THREE.ColorRepresentation), lean = 0): Part[] {
  const out: Part[] = [];
  const h = height / steps;
  for (let i = 0; i < steps; i++) {
    const w = base * (1 - i / steps) + 0.02;
    out.push(B(w, h, w, x + lean * i * h, y + h * (i + 0.5), z, typeof color === 'function' ? color(i) : color));
  }
  return out;
}

/** Non-indexed copy for flat voxel shading; the indexed source is freed right away. */
function flat(g: THREE.BufferGeometry) {
  if (!g.index) return g;
  const out = g.toNonIndexed();
  g.dispose();
  return out;
}

export function merge(parts: Part[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}

export const shade = (c: string, k: number) => '#' + new THREE.Color(c).multiplyScalar(k).getHexString();
export const mix = (a: string, b: string, k: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();
