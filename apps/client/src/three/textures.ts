/** Procedural pixel-art textures (generated at runtime, no external assets). */
import * as THREE from 'three';
import type { BlockStyle } from '@bb/shared';

const cache = new Map<string, THREE.Texture>();

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

function make(key: string, draw: (ctx: CanvasRenderingContext2D, r: () => number) => void, size = 32) {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  draw(ctx, seeded(key.length * 7919 + key.charCodeAt(0)));
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

const shade = (v: number) => `rgb(${v},${v},${v})`;

function speckle(ctx: CanvasRenderingContext2D, r: () => number, size: number, lo: number, hi: number, density = 1) {
  for (let y = 0; y < size; y += 2)
    for (let x = 0; x < size; x += 2) {
      if (r() > density) continue;
      ctx.fillStyle = shade(Math.round(lo + r() * (hi - lo)));
      ctx.fillRect(x, y, 2, 2);
    }
}

/** Grayscale top texture; per-instance color tints it. */
export function topTexture(style: BlockStyle) {
  return make(`top-${style}`, (ctx, r) => {
    const s = 32;
    ctx.fillStyle = shade(235);
    ctx.fillRect(0, 0, s, s);
    switch (style) {
      case 'grass':
        speckle(ctx, r, s, 195, 255);
        break;
      case 'rock':
        speckle(ctx, r, s, 170, 240);
        ctx.strokeStyle = shade(120);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(4, 26);
        ctx.lineTo(12, 18);
        ctx.lineTo(10, 10);
        ctx.moveTo(20, 30);
        ctx.lineTo(26, 20);
        ctx.stroke();
        break;
      case 'ice':
        speckle(ctx, r, s, 225, 255, 0.4);
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        for (let i = 0; i < 4; i++) ctx.fillRect(6 + i * 2, 20 - i * 4, 6, 2);
        break;
      case 'neon':
        ctx.fillStyle = shade(200);
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = shade(255);
        ctx.fillRect(0, 0, s, 2);
        ctx.fillRect(0, s - 2, s, 2);
        ctx.fillRect(0, 0, 2, s);
        ctx.fillRect(s - 2, 0, 2, s);
        ctx.fillStyle = shade(225);
        ctx.fillRect(14, 6, 4, 20);
        ctx.fillRect(6, 14, 20, 4);
        break;
      case 'sandstone':
        speckle(ctx, r, s, 210, 250);
        ctx.fillStyle = shade(175);
        ctx.fillRect(0, 15, s, 2);
        ctx.fillRect(15, 0, 2, 15);
        ctx.fillRect(7, 17, 2, 15);
        ctx.fillRect(24, 17, 2, 15);
        break;
      case 'crystal':
        speckle(ctx, r, s, 200, 255, 0.5);
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.moveTo(16, 3);
        ctx.lineTo(29, 16);
        ctx.lineTo(16, 29);
        ctx.lineTo(3, 16);
        ctx.closePath();
        ctx.globalAlpha = 0.35;
        ctx.fill();
        ctx.globalAlpha = 1;
        break;
    }
    // Pixel bevel for a crisp voxel edge.
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(0, 0, s, 2);
    ctx.fillRect(0, 0, 2, s);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, s - 2, s, 2);
    ctx.fillRect(s - 2, 0, 2, s);
  });
}

/** Colored side texture (dirt under grass, rock, ice, ...). */
export function sideTexture(style: BlockStyle, side: string, dark: string, top: string, accent: string) {
  return make(`side-${style}-${side}-${top}`, (ctx, r) => {
    const s = 32;
    ctx.fillStyle = side;
    ctx.fillRect(0, 0, s, s);
    const density = style === 'ice' || style === 'crystal' ? 0.25 : 0.55;
    for (let y = 0; y < s; y += 2)
      for (let x = 0; x < s; x += 2) {
        if (r() > density) continue;
        ctx.fillStyle = r() > 0.5 ? dark : 'rgba(255,255,255,0.12)';
        ctx.fillRect(x, y, 2, 2);
      }
    if (style === 'grass') {
      ctx.fillStyle = top;
      ctx.fillRect(0, 0, s, 6);
      for (let x = 0; x < s; x += 2) if (r() > 0.4) ctx.fillRect(x, 6, 2, 2 + Math.floor(r() * 3) * 2);
    }
    if (style === 'ice') {
      ctx.fillStyle = top;
      ctx.fillRect(0, 0, s, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(4, 8, 2, 14);
      ctx.fillRect(8, 10, 2, 6);
    }
    if (style === 'sandstone') {
      ctx.fillStyle = dark;
      for (let y = 7; y < s; y += 8) ctx.fillRect(0, y, s, 2);
      ctx.fillRect(10, 0, 2, 7);
      ctx.fillRect(24, 9, 2, 6);
      ctx.fillRect(6, 17, 2, 6);
    }
    if (style === 'neon' || style === 'crystal') {
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, s, 2);
      ctx.globalAlpha = 0.5;
      ctx.fillRect(0, 14, s, 1);
      ctx.globalAlpha = 1;
    }
    if (style === 'rock') {
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(6, 20, 2, 8);
      ctx.fillRect(8, 26, 6, 2);
      ctx.fillRect(22, 10, 2, 6);
      ctx.globalAlpha = 1;
    }
  });
}

export function crackTexture() {
  return make('crack', (ctx, r) => {
    const s = 64;
    ctx.clearRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(20,0,0,0.95)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      let x = 32;
      let y = 32;
      ctx.moveTo(x, y);
      const a = (i / 5) * Math.PI * 2 + r();
      for (let k = 0; k < 5; k++) {
        x += Math.cos(a + (r() - 0.5)) * 7;
        y += Math.sin(a + (r() - 0.5)) * 7;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }, 64);
}
