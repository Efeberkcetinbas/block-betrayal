import type * as THREE from 'three';
import { itemById, type Loadout } from '@bb/shared';
import { B, merge, shade, mix, type Part } from './voxel';
import { BACKS, BOTTOMS, FACES, FULL_MASKS, GLASSES, HAIR, HATS, MASKS, SHOES, TOPS, WINGS, type Sleeve } from './parts';
import { COSTUMES } from './costumes';

/**
 * Builds a character's geometry from a loadout: torso (body + head + face + hair + hat + glasses + mask +
 * back item, ONE merged geometry with vertex colours = one draw call), four limbs and optional wings.
 * Geometry is cached per look and shared by every character wearing it; an LRU cap disposes old ones.
 * Purely visual: dimensions of the body / limbs match the original character, hitboxes are untouched.
 */
export interface AvatarGeometry {
  key: string;
  torso: THREE.BufferGeometry;
  legL: THREE.BufferGeometry;
  legR: THREE.BufferGeometry;
  armL: THREE.BufferGeometry;
  armR: THREE.BufferGeometry;
  wingL: THREE.BufferGeometry | null;
  wingR: THREE.BufferGeometry | null;
}

const k = (id: string | null) => (id ? id.slice(id.indexOf('.') + 1) : '');
const dataColor = (id: string | null, field = 'color', def = '#888888') => String(itemById(id ?? '')?.data?.[field] ?? def);

/** The original look (no loadout): body in the player colour, lighter head/arms, darker legs. */
function classic(color: string): Omit<AvatarGeometry, 'key'> {
  const light = mix(color, '#ffffff', 0.35);
  const dark = shade(color, 0.55);
  const torso = merge([B(0.46, 0.46, 0.28, 0, 0.59, 0, color), B(0.47, 0.07, 0.29, 0, 0.4, 0, dark), B(0.44, 0.4, 0.42, 0, 1.02, 0, light), ...FACES.neutral().slice(0, 2)]);
  const leg = () => merge([B(0.17, 0.36, 0.19, 0, -0.18, 0, dark)]);
  const arm = () => merge([B(0.13, 0.4, 0.14, 0, -0.18, 0, light)]);
  return { torso, legL: leg(), legR: leg(), armL: arm(), armR: arm(), wingL: null, wingR: null };
}

function legParts(look: Loadout, skin: string): Part[] {
  const cos = look.costume ? COSTUMES[k(look.costume)] : undefined;
  if (cos?.leg) return cos.leg(skin);
  const shoeKey = cos?.shoes ?? k(look.shoes);
  const shoe = SHOES[shoeKey] ?? SHOES.sneakers;
  const shoeColor = cos?.shoesColor ?? dataColor(look.shoes, 'color', '#f2f2f2');
  const bottom = cos?.bottom ?? BOTTOMS[k(look.bottom)] ?? BOTTOMS.jeans;
  const pc = cos?.bottomColor ?? dataColor(look.bottom, 'color', '#34507e');
  const h = 0.36 - shoe.h;
  const out: Part[] = [];
  if (bottom.kind === 'pants') {
    out.push(B(0.17, h, 0.19, 0, -h / 2, 0, pc));
    if (bottom.stripes) for (let y = -0.05; y > -h; y -= 0.07) out.push(B(0.172, 0.018, 0.192, 0, y, 0, shade(pc, 0.7)));
    if (bottom.side) out.push(B(0.02, h, 0.192, 0.08, -h / 2, 0, bottom.side));
  } else if (bottom.kind === 'shorts') {
    out.push(B(0.175, 0.16, 0.195, 0, -0.08, 0, pc), B(0.16, h - 0.16, 0.18, 0, -0.16 - (h - 0.16) / 2, 0, skin));
  } else out.push(B(0.16, h, 0.18, 0, -h / 2, 0, skin));
  out.push(...shoe.parts(shoeColor, skin));
  return out;
}

function armParts(look: Loadout, skin: string, side: number): Part[] {
  const cos = look.costume ? COSTUMES[k(look.costume)] : undefined;
  if (cos?.arm) return cos.arm(skin, side);
  const top = TOPS[k(look.top)] ?? TOPS.tee;
  const c = cos?.topColor ?? dataColor(look.top, 'color', '#3f7bd6');
  const t = cos?.trimColor ?? dataColor(look.top, 'trim', shade(c, 0.8));
  const sleeve: Sleeve = cos?.sleeve ?? top.sleeve;
  const hand = cos?.handColor ?? skin;
  switch (sleeve) {
    case 'none':
      return [B(0.13, 0.4, 0.14, 0, -0.18, 0, skin)];
    case 'short':
      return [B(0.14, 0.15, 0.15, 0, -0.055, 0, c), B(0.13, 0.25, 0.14, 0, -0.255, 0, skin)];
    case 'thick':
      return [B(0.16, 0.33, 0.17, 0, -0.145, 0, c), B(0.165, 0.025, 0.175, 0, -0.1, 0, t), B(0.12, 0.08, 0.13, 0, -0.34, 0, hand)];
    default:
      return [B(0.13, 0.32, 0.14, 0, -0.14, 0, c), ...(top.cuff ? [B(0.136, 0.03, 0.146, 0, -0.285, 0, t)] : []), B(0.12, 0.08, 0.13, 0, -0.34, 0, hand)];
  }
}

function torsoParts(look: Loadout, color: string, skin: string): Part[] {
  const cos = look.costume ? COSTUMES[k(look.costume)] : undefined;
  const hatDef = look.hat ? HATS[k(look.hat)] : undefined;
  const maskKey = k(look.mask);
  const out: Part[] = [];
  if (cos) {
    out.push(...cos.torso(color, skin));
    if (!cos.head) out.push(B(0.44, 0.4, 0.42, 0, 1.02, 0, skin), ...(FACES[k(look.face)] ?? FACES.happy)());
    else out.push(...cos.head(skin, (FACES[k(look.face)] ?? FACES.happy)()));
  } else {
    const top = TOPS[k(look.top)] ?? TOPS.tee;
    const c = dataColor(look.top, 'color', '#3f7bd6');
    const t = dataColor(look.top, 'trim', shade(c, 0.8));
    if (top.body !== false) out.push(B(0.46, 0.46, 0.28, 0, 0.59, 0, c));
    out.push(...top.parts(c, t, skin));
    out.push(B(0.47, 0.07, 0.29, 0, 0.4, 0, color)); // belt in the player colour (identity in matches)
    const bottom = BOTTOMS[k(look.bottom)];
    if (bottom?.torso) out.push(...bottom.torso(dataColor(look.bottom)));
    out.push(B(0.44, 0.4, 0.42, 0, 1.02, 0, skin));
    if (!FULL_MASKS.has(maskKey)) out.push(...(FACES[k(look.face)] ?? FACES.happy)());
    const hair = HAIR[k(look.hair)] ?? HAIR.bald;
    out.push(...hair(dataColor(look.hairColor, 'color', '#5b3a24'), !!hatDef?.capsHair));
  }
  if (hatDef && !look.costume) out.push(...hatDef.parts());
  if (look.glasses && GLASSES[k(look.glasses)]) out.push(...GLASSES[k(look.glasses)]());
  if (look.mask && MASKS[maskKey]) out.push(...MASKS[maskKey]());
  if (look.back && BACKS[k(look.back)]) out.push(...BACKS[k(look.back)]());
  return out;
}

export function lookKey(look: Loadout | null | undefined, color: string) {
  if (!look) return `classic|${color}`;
  return [color, look.skin, look.hair, look.hairColor, look.face, look.top, look.bottom, look.shoes, look.hat, look.glasses, look.mask, look.back, look.wings, look.costume].join('|');
}

const cache = new Map<string, AvatarGeometry>();
const MAX_CACHED = 96;
export const avatarCacheStats = { built: 0, disposed: 0, size: () => cache.size };

export function avatarGeometry(look: Loadout | null | undefined, color: string): AvatarGeometry {
  const key = lookKey(look, color);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit); // LRU: most recent last
    return hit;
  }
  let g: AvatarGeometry;
  if (!look) g = { key, ...classic(color) };
  else {
    const cos = look.costume ? COSTUMES[k(look.costume)] : undefined;
    const skin = cos?.skin ?? dataColor(look.skin, 'color', '#f1c27d');
    const wing = look.wings ? WINGS[k(look.wings)] : undefined;
    g = {
      key,
      torso: merge(torsoParts(look, color, skin)),
      legL: merge(legParts(look, skin)),
      legR: merge(legParts(look, skin)),
      armL: merge(armParts(look, skin, -1)),
      armR: merge(armParts(look, skin, 1)),
      wingL: wing ? merge(wing(-1)) : null,
      wingR: wing ? merge(wing(1)) : null,
    };
  }
  avatarCacheStats.built++;
  cache.set(key, g);
  while (cache.size > MAX_CACHED) {
    const [oldKey, old] = cache.entries().next().value as [string, AvatarGeometry];
    cache.delete(oldKey);
    for (const x of [old.torso, old.legL, old.legR, old.armL, old.armR, old.wingL, old.wingR]) x?.dispose();
    avatarCacheStats.disposed++;
  }
  return g;
}

/** Look from a public player (`look` = list of item ids) — tolerant of unknown ids (other build). */
export function lookFromIds(ids: readonly string[] | undefined | null): Loadout | null {
  if (!ids || !ids.length) return null;
  const out = {} as Loadout;
  for (const s of ['skin', 'hair', 'hairColor', 'face', 'top', 'bottom', 'shoes', 'hat', 'glasses', 'mask', 'back', 'wings', 'costume', 'walk', 'run', 'push', 'trail', 'elimFx', 'victory', 'emote', 'title', 'banner'] as const) out[s] = null;
  for (const id of ids) {
    const item = itemById(id);
    if (item) out[item.slot] = id;
  }
  return out;
}
