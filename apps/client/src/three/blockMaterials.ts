import * as THREE from 'three';
import { WORLDS, type MapId } from '@bb/shared';
import { crackTexture, sideTexture, topTexture } from './textures';

/**
 * Shared, cached block materials per world. Board, destruction effects and the Polish Lab reuse the
 * same instances (material reuse: no per-round allocation, no shader recompiles). Never disposed
 * individually — the set is small (one per world) and lives for the whole session.
 */
export interface BlockMaterials {
  top: THREE.MeshStandardMaterial;
  body: THREE.MeshStandardMaterial;
  chunk: THREE.MeshStandardMaterial;
  dangerTop: THREE.MeshStandardMaterial;
  dangerBody: THREE.MeshStandardMaterial;
  shrinkTop: THREE.MeshStandardMaterial;
  shrinkBody: THREE.MeshStandardMaterial;
  crack: THREE.MeshBasicMaterial;
  edge: THREE.LineBasicMaterial;
  shrinkEdge: THREE.LineBasicMaterial;
}

const cache = new Map<MapId, BlockMaterials>();

export function blockMaterials(mapId: MapId): BlockMaterials {
  const hit = cache.get(mapId);
  if (hit) return hit;
  const world = WORLDS[mapId];
  const p = world.palette;
  const top = new THREE.MeshStandardMaterial({
    map: topTexture(world.blockStyle),
    roughness: world.blockStyle === 'ice' ? 0.25 : world.blockStyle === 'crystal' ? 0.35 : 0.85,
    metalness: world.blockStyle === 'neon' ? 0.35 : world.blockStyle === 'crystal' ? 0.2 : 0,
    emissive: new THREE.Color(p.emissive),
    emissiveIntensity: p.emissiveIntensity,
  });
  const body = new THREE.MeshStandardMaterial({
    map: sideTexture(world.blockStyle, p.side, p.sideDark, p.top[0], p.accent),
    roughness: world.blockStyle === 'ice' ? 0.3 : 0.9,
    emissive: new THREE.Color(p.emissive),
    emissiveIntensity: p.emissiveIntensity * 0.6,
  });
  const chunk = new THREE.MeshStandardMaterial({ color: p.sideDark, roughness: 1, flatShading: true });
  const dangerTop = top.clone();
  dangerTop.emissive = new THREE.Color('#ff1a1a');
  dangerTop.color = new THREE.Color('#ff5a5a'); // tint the texture so the blink reads RED on every world
  const dangerBody = body.clone();
  dangerBody.emissive = new THREE.Color('#ff1a1a');
  dangerBody.color = new THREE.Color('#d04040');
  const shrinkTop = top.clone();
  shrinkTop.emissive = new THREE.Color('#ff8a00');
  const shrinkBody = body.clone();
  shrinkBody.emissive = new THREE.Color('#ff8a00');
  const crack = new THREE.MeshBasicMaterial({ map: crackTexture(), transparent: true, opacity: 0, depthWrite: false });
  const edge = new THREE.LineBasicMaterial({ color: '#ff2a2a', transparent: true, opacity: 1, depthTest: false, toneMapped: false });
  const shrinkEdge = new THREE.LineBasicMaterial({ color: '#ff9a1a', transparent: true, opacity: 0.9, depthTest: false, toneMapped: false });
  const m = { top, body, chunk, dangerTop, dangerBody, shrinkTop, shrinkBody, crack, edge, shrinkEdge };
  cache.set(mapId, m);
  return m;
}

export const TOP_H = 0.2;
export const BODY_H = 0.9;
export const topGeo = new THREE.BoxGeometry(0.98, TOP_H, 0.98);
export const bodyGeo = new THREE.BoxGeometry(0.94, BODY_H, 0.94);
export const crackGeo = new THREE.PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2);
/** Outline of a whole block (top + body), drawn on top so targets stay readable under any effect. */
export const blockEdgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.0, TOP_H + BODY_H, 1.0)).translate(0, -(TOP_H + BODY_H) / 2, 0);
