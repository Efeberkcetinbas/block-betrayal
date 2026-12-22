import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

/**
 * P14.8 technical audio checks (offline rendering through the real mixing graph, Lab build). These are
 * measurements — peak / RMS / clipping / spectral balance — not a listening test.
 */
type S = { peakDb: number; rmsDb: number; clipped: number; centroidHz: number; hf5k: number; tailS: number };
type Report = { stats: Record<string, Record<string, S>>; voices: Record<string, number> };

test.describe('P14.8 audio measurements', () => {
  test.setTimeout(300_000);
  test('every sound renders without digital clipping; worst-case stacks stay under 0 dBFS; levels are within a sane window', async ({ page }) => {
    await page.goto('/block-betrayal/?lab');
    await page.waitForFunction(() => !!(window as unknown as { __bbMeasureAudio?: unknown }).__bbMeasureAudio, null, { timeout: 60_000 });
    const after = (await page.evaluate(() => (window as unknown as { __bbMeasureAudio: () => Promise<unknown> }).__bbMeasureAudio())) as Report;
    const before = (await page.evaluate(() => (window as unknown as { __bbMeasureAudio: (o: unknown) => Promise<unknown> }).__bbMeasureAudio({ clipper: false }))) as Report;
    mkdirSync('bench-results', { recursive: true });
    writeFileSync('bench-results/audio.json', JSON.stringify({ after, before }, null, 2));
    const all = Object.entries(after.stats).flatMap(([g, m]) => Object.entries(m).map(([k, v]) => [`${g}:${k}`, v] as const));
    expect(all.length).toBeGreaterThan(140);
    for (const [k, v] of all) {
      expect(v.clipped, k).toBe(0);
      expect(v.peakDb, k).toBeLessThan(0);
      expect(Number.isFinite(v.rmsDb), k).toBe(true);
    }
    // Nothing silent and nothing far louder than the rest (kill effects are heard together with the destruction).
    const kill = Object.values(after.stats.kill);
    expect(Math.min(...kill.map((v) => v.peakDb))).toBeGreaterThan(-40);
    expect(Math.max(...kill.map((v) => v.peakDb))).toBeLessThan(-1);
    // Levelled kill-effect sounds (P14.8): RMS spread narrowed from 18 dB to a window around −33 dB.
    const rms = kill.map((v) => v.rmsDb);
    expect(Math.max(...rms) - Math.min(...rms)).toBeLessThan(9);
    for (const v of Object.values(after.stats.stress)) expect(v.peakDb).toBeLessThan(-0.2);
    // P15.15 mode cues: present, audible, not louder than the existing announcer sounds.
    const mode = Object.entries(after.stats.mode ?? {});
    expect(mode.length).toBe(12);
    const announcerMax = Math.max(...['role', 'fight', 'showdown', 'winner'].map((k) => after.stats.sfx[k].peakDb));
    for (const [k, v] of mode) {
      expect(v.peakDb, k).toBeGreaterThan(-40);
      expect(v.peakDb, k).toBeLessThanOrEqual(announcerMax + 1);
    }
  });
});
