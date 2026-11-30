/**
 * Data-driven world definitions. Gameplay rules are identical across worlds;
 * worlds differ cosmetically (and in platform layout). New worlds or special
 * block types can be added here without touching the engine.
 */
import type { MapId } from './types';

export type LayoutKind = 'square' | 'cutCorners' | 'notched';
export type SeaKind = 'clouds' | 'lava' | 'ice' | 'grid' | 'sand' | 'void';
export type ParticleKind = 'leaves' | 'embers' | 'snow' | 'data' | 'dust' | 'stars';
export type AmbientKind = 'wind' | 'rumble' | 'chill' | 'hum' | 'desert' | 'space';
export type BlockStyle = 'grass' | 'rock' | 'ice' | 'neon' | 'sandstone' | 'crystal';

export interface WorldDef {
  id: MapId;
  name: { tr: string; en: string };
  layout: LayoutKind;
  blockStyle: BlockStyle;
  palette: {
    /** Top-face color variants (picked per block deterministically). */
    top: string[];
    side: string;
    sideDark: string;
    accent: string;
    emissive: string;
    emissiveIntensity: number;
  };
  sky: { top: string; bottom: string };
  fog: { color: string; near: number; far: number };
  light: { ambient: number; sun: number; sunColor: string; hemiSky: string; hemiGround: string };
  sea: { kind: SeaKind; color: string; emissive: string; y: number };
  particles: { kind: ParticleKind; color: string; count: number };
  debrisColor: string;
  ambient: { kind: AmbientKind; baseFreq: number };
}

export const WORLDS: Record<MapId, WorldDef> = {
  grass: {
    id: 'grass',
    name: { tr: 'Çimen Dünyası', en: 'Grass World' },
    layout: 'square',
    blockStyle: 'grass',
    palette: { top: ['#5fcf4b', '#55c043', '#6ad957', '#4fb83e'], side: '#8a5a35', sideDark: '#6b4428', accent: '#9cff6b', emissive: '#000000', emissiveIntensity: 0 },
    sky: { top: '#3d7fd9', bottom: '#bfe8ff' },
    fog: { color: '#a8d8ff', near: 22, far: 60 },
    light: { ambient: 0.55, sun: 1.5, sunColor: '#fff4dc', hemiSky: '#cdeaff', hemiGround: '#4a7a3a' },
    sea: { kind: 'clouds', color: '#ffffff', emissive: '#000000', y: -6 },
    particles: { kind: 'leaves', color: '#b6ff7a', count: 60 },
    debrisColor: '#7a5030',
    ambient: { kind: 'wind', baseFreq: 400 },
  },
  lava: {
    id: 'lava',
    name: { tr: 'Lav Dünyası', en: 'Lava World' },
    layout: 'cutCorners',
    blockStyle: 'rock',
    palette: { top: ['#3b3238', '#463a40', '#33292f', '#4d3f44'], side: '#2a2024', sideDark: '#1b1417', accent: '#ff6a1a', emissive: '#ff4400', emissiveIntensity: 0.12 },
    sky: { top: '#1a0507', bottom: '#5a1408' },
    fog: { color: '#3a0d06', near: 16, far: 48 },
    light: { ambient: 0.35, sun: 1.1, sunColor: '#ffb27a', hemiSky: '#ff8a4a', hemiGround: '#ff3a00' },
    sea: { kind: 'lava', color: '#ff4a00', emissive: '#ff2a00', y: -3.5 },
    particles: { kind: 'embers', color: '#ffae42', count: 120 },
    debrisColor: '#ff5a1a',
    ambient: { kind: 'rumble', baseFreq: 70 },
  },
  frozen: {
    id: 'frozen',
    name: { tr: 'Donmuş Dünya', en: 'Frozen World' },
    layout: 'square',
    blockStyle: 'ice',
    palette: { top: ['#f4fbff', '#e6f5ff', '#ffffff', '#dff1fb'], side: '#8fd3f4', sideDark: '#5fb4de', accent: '#bff0ff', emissive: '#7fdcff', emissiveIntensity: 0.05 },
    sky: { top: '#5b8bc4', bottom: '#e7f6ff' },
    fog: { color: '#d5ecfa', near: 18, far: 55 },
    light: { ambient: 0.65, sun: 1.25, sunColor: '#eaf6ff', hemiSky: '#ffffff', hemiGround: '#7fb8d8' },
    sea: { kind: 'ice', color: '#9fd8f0', emissive: '#000000', y: -4 },
    particles: { kind: 'snow', color: '#ffffff', count: 160 },
    debrisColor: '#bfe9ff',
    ambient: { kind: 'chill', baseFreq: 900 },
  },
  cyber: {
    id: 'cyber',
    name: { tr: 'Siber Dünya', en: 'Cyber World' },
    layout: 'notched',
    blockStyle: 'neon',
    palette: { top: ['#1b1f3a', '#20254a', '#181b33', '#232a52'], side: '#121428', sideDark: '#0b0c1a', accent: '#21f6ff', emissive: '#b14cff', emissiveIntensity: 0.25 },
    sky: { top: '#05030f', bottom: '#2a0a4a' },
    fog: { color: '#12062a', near: 18, far: 52 },
    light: { ambient: 0.35, sun: 0.9, sunColor: '#b9a7ff', hemiSky: '#21f6ff', hemiGround: '#ff2bd6' },
    sea: { kind: 'grid', color: '#ff2bd6', emissive: '#ff2bd6', y: -4 },
    particles: { kind: 'data', color: '#21f6ff', count: 90 },
    debrisColor: '#21f6ff',
    ambient: { kind: 'hum', baseFreq: 55 },
  },
  desert: {
    id: 'desert',
    name: { tr: 'Çöl Dünyası', en: 'Desert World' },
    layout: 'square',
    blockStyle: 'sandstone',
    palette: { top: ['#e8c27a', '#e0b86c', '#efcb88', '#d9ae60'], side: '#b9884a', sideDark: '#946a35', accent: '#ffd98a', emissive: '#000000', emissiveIntensity: 0 },
    sky: { top: '#e08a3c', bottom: '#ffe3b0' },
    fog: { color: '#f3cf9a', near: 18, far: 55 },
    light: { ambient: 0.55, sun: 1.6, sunColor: '#ffe0a8', hemiSky: '#ffd29a', hemiGround: '#a8743a' },
    sea: { kind: 'sand', color: '#d9a55c', emissive: '#000000', y: -7 },
    particles: { kind: 'dust', color: '#ffe2a8', count: 80 },
    debrisColor: '#c9965a',
    ambient: { kind: 'desert', baseFreq: 250 },
  },
  space: {
    id: 'space',
    name: { tr: 'Uzay Dünyası', en: 'Space World' },
    layout: 'cutCorners',
    blockStyle: 'crystal',
    palette: { top: ['#6b5cff', '#5a4be0', '#7d6bff', '#4f43c9'], side: '#2c2470', sideDark: '#1c1750', accent: '#c2b6ff', emissive: '#6b5cff', emissiveIntensity: 0.18 },
    sky: { top: '#02020a', bottom: '#1a0f3a' },
    fog: { color: '#0a0620', near: 24, far: 70 },
    light: { ambient: 0.45, sun: 1.2, sunColor: '#d9d2ff', hemiSky: '#8a7dff', hemiGround: '#200a40' },
    sea: { kind: 'void', color: '#000000', emissive: '#000000', y: -10 },
    particles: { kind: 'stars', color: '#ffffff', count: 140 },
    debrisColor: '#9d8cff',
    ambient: { kind: 'space', baseFreq: 110 },
  },
};

export const MAP_IDS = Object.keys(WORLDS) as MapId[];

/** Cells that are not part of the platform layout at the start of a match. */
export function layoutHoles(layout: LayoutKind, size: number): Set<string> {
  const holes = new Set<string>();
  const last = size - 1;
  if (layout === 'cutCorners') {
    for (const [x, y] of [
      [0, 0],
      [last, 0],
      [0, last],
      [last, last],
    ])
      holes.add(`${x},${y}`);
  } else if (layout === 'notched' && size >= 6) {
    // Notches in the middle of each edge keep the board connected but add shape.
    const mid = Math.floor(size / 2);
    holes.add(`${mid},0`);
    holes.add(`${mid},${last}`);
    holes.add(`0,${mid}`);
    holes.add(`${last},${mid}`);
  }
  return holes;
}
