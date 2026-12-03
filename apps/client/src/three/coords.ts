import type { Cell } from '@bb/shared';

/** Grid cell -> world position (block tops at y = 0, board centered on the origin). */
export const cellToWorld = (c: Cell | readonly [number, number], size: number): [number, number, number] => [
  c[0] - (size - 1) / 2,
  0,
  c[1] - (size - 1) / 2,
];

/** Mutable view info shared between the camera rig and keyboard controls (no re-renders). */
export const viewState = {
  forward: { x: -0.5, z: -0.87 },
  rotateRequest: 0,
  /** +1 zoom in / −1 zoom out (buttons); consumed by the camera rig. */
  zoomRequest: 0,
  fps: 0,
};

export const hash = (x: number, y: number) => {
  let h = (x * 374761393 + y * 668265263) >>> 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
};
