import { describe, expect, it, vi } from 'vitest';
import { DESTRUCTION_EFFECTS, MAP_IDS, type Cell } from '@bb/shared';
import { DestructionEffectManager, victimDensity, type EffectSpec } from './DestructionEffectManager';
import { audio } from '../../audio/AudioManager';

/**
 * P14.4 block destruction (headless: the manager only builds scene objects). The visuals never decide anything: the
 * blocks vanish exactly at the break for every effect / quality, and crowds of blocks or simultaneous kill effects
 * thin the particles instead of flooding the screen.
 */
vi.spyOn(audio, 'synth').mockImplementation(() => undefined);
// Block textures are drawn on a 2D canvas: a no-op canvas is enough headless (no pixels are inspected here).
const ctx2d = new Proxy({}, { get: (_, k) => (k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => undefined), set: () => true });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {} }) };

function run(id: string, targets: Cell[], opts: { quality?: 'low' | 'medium' | 'high' | 'ultra'; victims?: number; seed?: number } = {}) {
  const m = new DestructionEffectManager(opts.quality ?? 'high', false);
  const start = 10_000;
  const spec: EffectSpec = { key: `${id}:${targets.length}:${opts.victims ?? 0}`, effect: { id: id as EffectSpec['effect']['id'], seed: opts.seed ?? 7 }, targets, shrink: [], size: 9, mapId: MAP_IDS[0], impactAt: start + 1200, victims: opts.victims };
  m.begin(spec);
  const visibleAt: { t: number; visible: boolean }[] = [];
  let peak = 0;
  for (let now = start; now <= start + 4500; now += 33) {
    m.update(now, 0.033, 40, 1280, 720);
    const r = (m as unknown as { running: { blocks: { group: { visible: boolean } }[] } | null }).running;
    if (r) visibleAt.push({ t: (now - spec.impactAt) / 1000, visible: r.blocks.every((b) => b.group.visible) });
    const p = m as unknown as { glow: { active: number }; smoke: { active: number }; debris: { active: number } };
    peak = Math.max(peak, p.glow.active + p.smoke.active + p.debris.active);
  }
  const end = m as unknown as { running: unknown };
  const out = { visibleAt, peak, stillRunning: !!end.running };
  m.dispose();
  return out;
}

const square: Cell[] = [[3, 3], [4, 3], [3, 4], [4, 4]];
const nine: Cell[] = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => [2 + i, 2 + j] as Cell));

describe('P14.4 block destruction effects', () => {
  it.each(DESTRUCTION_EFFECTS)('%s: target blocks stay visible until the break and vanish exactly at it; it cleans up', (id) => {
    for (const q of ['low', 'ultra'] as const) {
      const r = run(id, square, { quality: q });
      for (const f of r.visibleAt) {
        if (f.t < -0.001) expect(f.visible, `${id} ${q} t=${f.t}`).toBe(true);
        if (f.t >= 0) expect(f.visible, `${id} ${q} t=${f.t}`).toBe(false);
      }
      expect(r.stillRunning).toBe(false);
    }
  });

  it('many blocks share one effect: particles grow sub-linearly with the number of blocks', () => {
    for (const id of DESTRUCTION_EFFECTS) {
      const one = run(id, [[4, 4]]).peak;
      const many = run(id, nine).peak;
      expect(many, id).toBeLessThan(one * 4.5);
    }
  });

  it('kill effects at the same moment thin the block effect (readability), never below about half', () => {
    expect(victimDensity(0)).toBe(1);
    expect(victimDensity(3)).toBeLessThan(0.7);
    expect(victimDensity(10)).toBeGreaterThan(0.5);
    let thinner = 0;
    for (const id of DESTRUCTION_EFFECTS) {
      const alone = run(id, square).peak;
      const crowded = run(id, square, { victims: 4 }).peak;
      expect(crowded, id).toBeLessThanOrEqual(alone);
      if (crowded < alone * 0.85) thinner++;
    }
    expect(thinner).toBeGreaterThanOrEqual(8);
  });
});
