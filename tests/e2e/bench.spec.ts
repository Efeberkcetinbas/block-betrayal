import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * P14 benchmark (opt-in: `npm run bench -- <label>` → bench-results/bench-<label>.json). The same scenarios are run on two versions on the same
 * machine to compare them. Headless Chromium renders WebGL with SwiftShader (on the CPU): absolute FPS says
 * nothing about a real GPU; only the before/after difference on this machine is meaningful.
 *
 * Frame metrics come from a wrapper around requestAnimationFrame (installed before the app loads):
 *  - frame interval → avg FPS, 1 % low FPS (avg of the slowest 1 % of frames), p50 / p95 / p99 frame time
 *  - CPU frame time = time spent inside the app's animation-frame callbacks (JS + WebGL command submission)
 * Scene metrics come from window.__bbPerf (draw calls, triangles, programs, geometries, textures, JS heap).
 */
const LABEL = process.env.BB_BENCH_LABEL ?? 'run';
const enabled = !!process.env.BB_BENCH;
const WINDOW_MS = 4000;
const out: Record<string, unknown> = { label: LABEL, renderer: 'SwiftShader (CPU, headless Chromium)', date: new Date().toISOString() };

const FRAME_HOOK = () => {
  const raw = window.requestAnimationFrame.bind(window);
  const frames: [number, number][] = [];
  let curTs = -1;
  let curCpu = 0;
  window.requestAnimationFrame = (cb: FrameRequestCallback) =>
    raw((ts) => {
      const t0 = performance.now();
      try {
        cb(ts);
      } finally {
        const d = performance.now() - t0;
        if (ts !== curTs) {
          if (curTs >= 0) frames.push([curTs, curCpu]);
          curTs = ts;
          curCpu = 0;
        }
        curCpu += d;
        if (frames.length > 30000) frames.splice(0, 15000);
      }
    });
  (window as unknown as { __bbBench: unknown }).__bbBench = {
    mark() {
      frames.length = 0;
      curTs = -1;
      curCpu = 0;
    },
    read: () => frames.slice(),
  };
};

type Perf = Record<string, number | null>;
const perfOf = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __bbPerf: Record<string, number | null> }).__bbPerf }));
const mark = (page: Page) => page.evaluate(() => (window as unknown as { __bbBench: { mark(): void } }).__bbBench.mark());
const q = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0);
const r1 = (x: number) => Math.round(x * 10) / 10;

async function frameStats(page: Page) {
  const f = await page.evaluate(() => (window as unknown as { __bbBench: { read(): [number, number][] } }).__bbBench.read());
  const iv: number[] = [];
  for (let i = 1; i < f.length; i++) iv.push(f[i][0] - f[i - 1][0]);
  const cpu = f.map((x) => x[1]);
  const s = [...iv].sort((a, b) => a - b);
  const c = [...cpu].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / Math.max(1, s.length);
  const worst = s.slice(Math.floor(s.length * 0.99));
  const worstMean = worst.reduce((a, b) => a + b, 0) / Math.max(1, worst.length);
  return {
    frames: f.length,
    fpsAvg: r1(mean ? 1000 / mean : 0),
    fps1Low: r1(worstMean ? 1000 / worstMean : 0),
    frameP50Ms: r1(q(s, 0.5)),
    frameP95Ms: r1(q(s, 0.95)),
    frameP99Ms: r1(q(s, 0.99)),
    frameMaxMs: r1(s[s.length - 1] ?? 0),
    cpuAvgMs: r1(c.reduce((a, b) => a + b, 0) / Math.max(1, c.length)),
    cpuP95Ms: r1(q(c, 0.95)),
  };
}

/** Samples __bbPerf a few times during the window (max draw calls / triangles / particles). */
async function windowed(page: Page, ms: number, during?: (i: number) => Promise<void>) {
  const p0 = (await perfOf(page)) as Perf;
  await mark(page);
  const samples: Perf[] = [];
  const steps = Math.max(1, Math.round(ms / 250));
  for (let i = 0; i < steps; i++) {
    if (during) await during(i);
    else await page.waitForTimeout(250);
    samples.push((await perfOf(page)) as Perf);
  }
  const last = samples[samples.length - 1];
  const max = (k: string) => Math.max(...samples.map((s) => Number(s[k] ?? 0)));
  return {
    ...(await frameStats(page)),
    drawCallsMax: max('drawCalls'),
    trianglesMax: max('triangles'),
    particlesMax: max('particles'),
    programs: last.programs,
    programsCompiled: Number(last.programs ?? 0) - Number(p0.programs ?? 0),
    geometries: last.geometries,
    textures: last.textures,
    heapMB: last.heapMB,
  };
}

async function player(browser: Browser, quality = 'medium', viewport = { width: 1280, height: 720 }, extra: Record<string, unknown> = {}, settings: Record<string, unknown> = {}) {
  const ctx = await browser.newContext({ viewport, ...extra });
  await ctx.addInitScript(FRAME_HOOK);
  // Auto resolution (P14.13) is OFF for the before/after comparison (same pixels rendered); one scenario turns it on.
  await ctx.addInitScript(
    ([qq, extraSettings]) => {
      localStorage.setItem(
        'block-betrayal-settings',
        JSON.stringify({ state: { name: 'Bench', lang: 'en', master: 0, music: 0, sfx: 0, ambient: 0, quality: qq, shadows: null, particles: true, cameraFx: true, showFps: false, tutorialSeen: true, autoResolution: false, ...(extraSettings as object) }, version: 2 }),
      );
    },
    [quality, settings] as const,
  );
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return { ctx, page, errors };
}

async function practice(page: Page, bots: number) {
  await page.getByTestId('btn-practice').click();
  await page.getByTestId('practice-bots').fill(String(bots));
  await page.getByTestId('practice-start').click();
}
const inMovement = (page: Page) => expect(page.getByTestId('phase')).toHaveText(/Move in secret|Gizlice/, { timeout: 90_000 });

/** Merges into an existing result file, so single scenarios can be re-run (-g "…") without losing the others. */
function save() {
  mkdirSync('bench-results', { recursive: true }); // not test-results/: Playwright clears that folder on every run
  const file = `bench-results/bench-${LABEL}.json`;
  const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  writeFileSync(file, JSON.stringify({ ...old, ...out }, null, 2));
}

test.describe('P14 benchmark', () => {
  test.skip(!enabled, 'set BB_BENCH=1 (npm run bench -- <label>)');
  test.setTimeout(2_400_000);

  test('load + menu + studio + shop', async ({ browser }) => {
    const { ctx, page, errors } = await player(browser);
    const t0 = Date.now();
    await page.goto('./');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.waitForFunction(() => (window as unknown as { __bbBench: { read(): unknown[] } }).__bbBench.read().length > 2);
    const firstFrameWallMs = Date.now() - t0;
    const nav = await page.evaluate(() => {
      const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const js = res.filter((r) => r.name.endsWith('.js'));
      return { domContentLoadedMs: Math.round(n.domContentLoadedEventEnd), loadMs: Math.round(n.loadEventEnd), jsFiles: js.length, jsKB: Math.round(js.reduce((a, r) => a + (r.encodedBodySize || 0), 0) / 1024) };
    });
    out.load = { ...nav, firstFrameWallMs, note: 'local vite preview (no network latency)' };
    await page.waitForTimeout(1500);
    out.menu = await windowed(page, WINDOW_MS);
    await page.getByTestId('btn-studio').click();
    await page.waitForTimeout(2000);
    const box = await page.getByTestId('drag-rotate').boundingBox().catch(() => null);
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
    }
    out.studio = await windowed(page, WINDOW_MS, async (i) => {
      if (box) await page.mouse.move(box.x + box.width / 2 + i * 12, box.y + box.height / 2);
      await page.waitForTimeout(250);
    });
    if (box) await page.mouse.up();
    await page.getByTestId('royale-back').click();
    await page.getByTestId('btn-shop').click();
    await page.waitForTimeout(2000);
    out.shop = await windowed(page, WINDOW_MS, async () => {
      await page.mouse.move(640, 450);
      await page.mouse.wheel(0, 240);
      await page.waitForTimeout(250);
    });
    out.loadErrors = errors;
    save();
    await ctx.close();
  });

  for (const n of [2, 6, 10]) {
    test(`practice match ${n} players (medium)${n === 10 ? ' + reveal' : ''}`, async ({ browser }) => {
      const { ctx, page } = await player(browser);
      await page.goto('./');
      await practice(page, n - 1);
      await inMovement(page);
      await page.waitForTimeout(600);
      out[`match${n}`] = await windowed(page, WINDOW_MS);
      if (n === 10) {
        await expect(page.getByTestId('phase')).not.toHaveText(/Move in secret|Gizlice/, { timeout: 60_000 });
        out.reveal10 = await windowed(page, 5000);
      }
      save();
      await ctx.close();
    });
  }

  test('quality sweep: 10 players movement low / high / ultra', async ({ browser }) => {
    for (const quality of ['low', 'high', 'ultra']) {
      const { ctx, page } = await player(browser, quality);
      await page.goto('./');
      await practice(page, 9);
      await inMovement(page);
      await page.waitForTimeout(600);
      out[`match10_${quality}`] = await windowed(page, WINDOW_MS);
      save();
      await ctx.close();
    }
  });

  test('Auto resolution ON: 10 players movement (high)', async ({ browser }) => {
    const { ctx, page } = await player(browser, 'high', undefined, {}, { autoResolution: true });
    await page.goto('./');
    await practice(page, 9);
    // Let it adapt during round 1, then measure the secret movement of round 2 (same phase as match10_high).
    await inMovement(page);
    await expect(page.getByTestId('phase')).not.toHaveText(/Move in secret|Gizlice/, { timeout: 60_000 });
    await inMovement(page);
    await page.waitForTimeout(600);
    out.match10_high_autoRes = { ...(await windowed(page, WINDOW_MS)), resScale: (await perfOf(page)).resScale ?? null };
    save();
    await ctx.close();
  });

  test('Lab: multi destruction with 5 different kill effects, 10-player brawl, victory ceremony', async ({ browser }) => {
    const { ctx, page, errors } = await player(browser);
    await page.goto('./?lab');
    await page.getByTestId('lab-royale').waitFor();
    await page.getByTestId('lab-players').selectOption('10');
    await page.waitForTimeout(1500);
    await page.getByTestId('lab-kill-scenario').selectOption('stress');
    await page.locator('select[aria-label="victims"]').selectOption('5');
    await page.waitForTimeout(500);
    const kill = page.getByTestId('lab-multi-elim');
    const p = windowed(page, 7000);
    await kill.click();
    out.multiKill = await p;
    await page.waitForTimeout(1500);
    await page.getByTestId('lab-brawl-10').click();
    await page.waitForTimeout(1200);
    out.brawl10 = await windowed(page, WINDOW_MS, async () => {
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
    });
    await page.waitForTimeout(3000);
    await page.getByTestId('lab-players').selectOption('4');
    await page.waitForTimeout(1200);
    const c = windowed(page, 5200);
    await page.getByTestId('lab-ceremony').click();
    out.ceremony = await c;
    out.labErrors = errors;
    save();
    await ctx.close();
  });

  test('10 consecutive practice matches (3 players, low, 960×600): resources after each', async ({ browser }) => {
    const { ctx, page } = await player(browser, 'low', { width: 960, height: 600 });
    await page.goto('./');
    await practice(page, 2);
    const per: unknown[] = [];
    for (let m = 0; m < 10; m++) {
      const t0 = Date.now();
      await expect(page.getByTestId('game-over')).toBeVisible({ timeout: 600_000 });
      await page.waitForTimeout(800);
      await page.evaluate(() => (globalThis as unknown as { gc?: () => void }).gc?.());
      const s = (await perfOf(page)) as Perf;
      per.push({ match: m + 1, wallS: Math.round((Date.now() - t0) / 1000), geometries: s.geometries, textures: s.textures, programs: s.programs, heapMB: s.heapMB });
      out.matches10 = per;
      save();
      if (m < 9) {
        const again = page.getByTestId('play-again');
        await expect(again).toBeEnabled({ timeout: 15_000 });
        await again.click();
      }
    }
    await ctx.close();
  });

  test('shop ↔ match switching (6 cycles): resources after each', async ({ browser }) => {
    const { ctx, page } = await player(browser, 'low', { width: 960, height: 600 });
    await page.goto('./');
    const per: unknown[] = [];
    for (let i = 0; i < 6; i++) {
      await page.getByTestId('btn-shop').click();
      await page.waitForTimeout(1200);
      await page.getByTestId('royale-back').click();
      await practice(page, 3);
      await inMovement(page);
      await page.waitForTimeout(500);
      await page.getByTestId('game-leave').click();
      await expect(page.getByTestId('home')).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(600);
      await page.evaluate(() => (globalThis as unknown as { gc?: () => void }).gc?.());
      const s = (await perfOf(page)) as Perf;
      per.push({ cycle: i + 1, geometries: s.geometries, textures: s.textures, programs: s.programs, heapMB: s.heapMB });
    }
    out.shopSwitch = per;
    save();
    await ctx.close();
  });

  // ───────────── P15 game modes (practice matches through the mode screen; SwiftShader, not GPU numbers) ─────────────
  async function modePractice(page: Page, mode: string, bots: number, teamSize?: number) {
    await page.getByTestId('btn-play').click();
    await page.getByTestId(`mode-${mode}`).click();
    if (teamSize) await page.getByTestId('mode-team-size').getByRole('button', { name: `${teamSize}v${teamSize}` }).click();
    else if (await page.getByTestId('mode-bots').count()) await page.getByTestId('mode-bots').fill(String(bots));
    await page.getByTestId('mode-practice').click();
  }
  const dangerOrCollapse = (page: Page) => expect(page.getByTestId('danger-flash')).toBeVisible({ timeout: 120_000 });

  test('P15 modes: Chaos 10 (movement + three attacks with kill effects)', async ({ browser }) => {
    const { ctx, page } = await player(browser);
    await page.goto('./');
    await modePractice(page, 'chaos', 9);
    await inMovement(page);
    await page.waitForTimeout(600);
    out.chaos10 = await windowed(page, WINDOW_MS);
    await dangerOrCollapse(page);
    out.chaos10_break = await windowed(page, 3500);
    save();
    await ctx.close();
  });

  test('P15 modes: Brawl Royale 10 (arena)', async ({ browser }) => {
    const { ctx, page } = await player(browser);
    await page.goto('./');
    await modePractice(page, 'brawl_royale', 9);
    await expect(page.getByTestId('showdown')).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(3500);
    out.brawlRoyale10 = await windowed(page, WINDOW_MS, async () => {
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
    });
    save();
    await ctx.close();
  });

  test('P15 modes: Team 5v5 movement + reveal', async ({ browser }) => {
    const { ctx, page } = await player(browser);
    await page.goto('./');
    await modePractice(page, 'team', 9, 5);
    await inMovement(page);
    await page.waitForTimeout(600);
    out.team5v5 = await windowed(page, WINDOW_MS);
    await dangerOrCollapse(page);
    out.team5v5_break = await windowed(page, 3500);
    save();
    await ctx.close();
  });

  test('P15 modes: Speed 10, Power-Up 10, Madness 10, Infection 10 (one round each)', async ({ browser }) => {
    for (const mode of ['speed', 'powerup', 'madness', 'infection']) {
      const { ctx, page } = await player(browser);
      await page.goto('./');
      await modePractice(page, mode, 9);
      await inMovement(page);
      await page.waitForTimeout(400);
      out[`${mode}10`] = await windowed(page, Math.min(WINDOW_MS, 4000));
      save();
      await ctx.close();
    }
  });

  test('P15 modes: 10-match tournament (Lab, fast-forwarded local engine, low): resources after each match', async ({ browser }) => {
    const { ctx, page } = await player(browser, 'low', { width: 1280, height: 720 });
    await page.goto('./?lab');
    await page.getByTestId('polish-lab').waitFor();
    await page.getByTestId('lab-q-low').click();
    await page.getByTestId('lab-scn-tour10').click();
    const info = page.getByTestId('lab-mode-info');
    const per: unknown[] = [];
    let seen = '';
    const t0 = Date.now();
    while (Date.now() - t0 < 1_500_000) {
      const tour = (await info.getAttribute('data-tour').catch(() => '')) ?? '';
      const phase = (await info.getAttribute('data-phase').catch(() => '')) ?? '';
      if (phase === 'GAME_OVER' && tour && tour !== seen) {
        seen = tour;
        await page.waitForTimeout(600);
        await page.evaluate(() => (globalThis as unknown as { gc?: () => void }).gc?.());
        const s = (await perfOf(page)) as Perf;
        per.push({ match: per.length + 1, geometries: s.geometries, textures: s.textures, programs: s.programs, heapMB: s.heapMB });
        out.tournament10 = per;
        save();
        if (tour.endsWith('/done') || per.length >= 10) break;
      }
      await page.waitForTimeout(400);
    }
    expect(per.length).toBeGreaterThanOrEqual(10);
    await ctx.close();
  });

  test('emulated phone 390×844 (low): menu + 6-player match', async ({ browser }) => {
    const { ctx, page } = await player(browser, 'low', { width: 390, height: 844 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.goto('./');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.waitForTimeout(1500);
    out.phoneMenu = await windowed(page, WINDOW_MS);
    await practice(page, 5);
    await inMovement(page);
    await page.waitForTimeout(600);
    out.phoneMatch6 = await windowed(page, WINDOW_MS);
    save();
    await ctx.close();
  });
});
