import * as THREE from 'three';

/**
 * Lightweight runtime performance probe. Read by the FPS meter, the Polish Lab and the
 * automated measurements (window.__bbPerf). Costs a few array writes per frame.
 */
export interface PerfSnapshot {
  fps: number;
  frameAvgMs: number;
  frameP95Ms: number;
  frameMaxMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  heapMB: number | null;
  /** Active particles reported by effect systems. */
  particles: number;
  /** Destruction effects currently running. */
  effects: number;
  /** P14.13 Auto resolution: current render-scale factor (1 = the preset's pixel ratio). */
  resScale?: number;
}

const N = 240;
const frameMs = new Float32Array(N);
let head = 0;
let filled = 0;
let last = 0;

export const perfCounters = { particles: 0, effects: 0, personalParticles: 0, personalEffects: 0 };

export const perf: PerfSnapshot = {
  fps: 0,
  frameAvgMs: 0,
  frameP95Ms: 0,
  frameMaxMs: 0,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
  programs: 0,
  heapMB: null,
  particles: 0,
  effects: 0,
};

const sorted = new Float32Array(N);
let lastSummary = 0;

/** Call once per frame (before render) with the renderer. */
export function sampleFrame(gl: THREE.WebGLRenderer) {
  const now = performance.now();
  if (last) {
    frameMs[head] = now - last;
    head = (head + 1) % N;
    filled = Math.min(N, filled + 1);
  }
  last = now;
  // info.render holds the previous frame's numbers here (autoReset happens inside render()).
  perf.drawCalls = gl.info.render.calls;
  perf.triangles = gl.info.render.triangles;
  perf.particles = perfCounters.particles;
  perf.effects = perfCounters.effects;
  if (now - lastSummary < 250 || !filled) return;
  lastSummary = now;
  let sum = 0;
  let max = 0;
  for (let i = 0; i < filled; i++) {
    sorted[i] = frameMs[i];
    sum += frameMs[i];
    if (frameMs[i] > max) max = frameMs[i];
  }
  const view = sorted.subarray(0, filled).sort();
  perf.frameAvgMs = sum / filled;
  perf.frameP95Ms = view[Math.floor(filled * 0.95)] ?? 0;
  perf.frameMaxMs = max;
  // FPS over the last second.
  let acc = 0;
  let frames = 0;
  for (let i = 1; i <= filled && acc < 1000; i++) {
    acc += frameMs[(head - i + N) % N];
    frames++;
  }
  perf.fps = acc > 0 ? Math.round((frames * 1000) / acc) : 0;
  perf.geometries = gl.info.memory.geometries;
  perf.textures = gl.info.memory.textures;
  perf.programs = gl.info.programs?.length ?? 0;
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  perf.heapMB = mem ? Math.round((mem.usedJSHeapSize / 1048576) * 10) / 10 : null;
}

export function resetPerfWindow() {
  head = 0;
  filled = 0;
  last = 0;
}

if (typeof window !== 'undefined') (window as unknown as { __bbPerf: PerfSnapshot; __bbPerfReset: () => void }).__bbPerf = perf;
if (typeof window !== 'undefined') (window as unknown as { __bbPerfReset: () => void }).__bbPerfReset = resetPerfWindow;
