import { expect, test } from '@playwright/test';
import { DESTRUCTION_EFFECTS } from '../../packages/shared/src/presentation';
import { newPlayer } from './helpers';

/**
 * Polish Lab (dev-only, included in the test build): every destruction effect plays on one block and
 * on several blocks without errors, and every effect cleans up after itself (no leftover particles,
 * debris, rings, owned objects or GPU resources). Runs on a LOCAL fake room — no server involved.
 */
test.describe('Polish Lab — destruction effects', () => {
  test('all 11 effects run on single and multi-block targets, then clean up completely', async ({ browser }) => {
    test.setTimeout(600_000);
    const p = await newPlayer(browser, 'Lab', { viewport: { width: 1100, height: 700 } });
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./?lab');
    await expect(p.page.getByTestId('polish-lab')).toBeVisible();
    for (const layout of ['single', 'square'] as const) {
      await p.page.getByTestId(`lab-layout-${layout}`).click();
      for (const fx of DESTRUCTION_EFFECTS) {
        await p.page.getByTestId(`lab-fx-${fx}`).click();
        await p.page.getByTestId('lab-play').click();
        // Running: the effect is active and spawns particles at the break.
        await expect.poll(() => p.page.getByTestId('lab-stats').getAttribute('data-effects'), { timeout: 5000 }).toBe('1');
        await expect.poll(async () => Number(await p.page.getByTestId('lab-stats').getAttribute('data-particles')), { timeout: 6000 }).toBeGreaterThan(0);
        // …and everything is released again.
        await expect.poll(() => p.page.getByTestId('lab-stats').getAttribute('data-effects'), { timeout: 12_000 }).toBe('0');
      }
    }
    await p.page.getByTestId('lab-cleanup').click();
    await expect(p.page.getByTestId('lab-cleanup-result')).toContainText('clean', { timeout: 20_000 });
    expect(errors).toEqual([]);
    await p.close();
  });

  test('reveal sequence and victory scene play through the real game scene', async ({ browser }) => {
    const p = await newPlayer(browser, 'Lab2', { viewport: { width: 1100, height: 700 } });
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./?lab');
    // FREEZE lasts ~0.45 s: polling with back-off can step over it on a loaded machine (the old flake).
    // Record every flash that appears, in the page, and assert on the record instead.
    await p.page.evaluate(() => {
      const w = window as unknown as { __seen: string[] };
      w.__seen = [];
      const note = (n: Node) => {
        if (!(n instanceof HTMLElement)) return;
        for (const el of [n, ...n.querySelectorAll('[data-testid]')]) {
          const id = (el as HTMLElement).dataset?.testid;
          if (id && !w.__seen.includes(id)) w.__seen.push(id);
        }
      };
      new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(note))).observe(document.body, { childList: true, subtree: true });
    });
    await p.page.getByTestId('lab-reveal').click();
    await expect(p.page.getByTestId('round-result')).toBeVisible({ timeout: 12_000 });
    const seen = await p.page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
    expect(seen).toContain('freeze-flash');
    expect(seen).toContain('reveal-flash');
    expect(seen.indexOf('freeze-flash')).toBeLessThan(seen.indexOf('reveal-flash'));
    await p.page.getByTestId('lab-victory').click();
    await expect.poll(async () => Number(await p.page.getByTestId('lab-stats').getAttribute('data-particles')), { timeout: 8000 }).toBeGreaterThan(0); // confetti
    expect(errors).toEqual([]);
    await p.close();
  });

  test('Final Showdown (real duel model): SPACE counts once per press, holding / auto-repeat adds nothing, result shows', async ({ browser }) => {
    const p = await newPlayer(browser, 'Lab', { viewport: { width: 1100, height: 700 } });
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./?lab');
    await p.page.getByTestId('lab-opp-rate').selectOption('0');
    await p.page.getByTestId('lab-showdown').click();
    await expect(p.page.getByTestId('showdown')).toHaveAttribute('data-phase', 'FINAL_COUNTDOWN');
    await expect(p.page.getByTestId('showdown-count')).toBeVisible({ timeout: 6000 });
    await expect(p.page.getByTestId('showdown')).toHaveAttribute('data-phase', 'FINAL_DUEL', { timeout: 6000 });
    await expect(p.page.getByTestId('showdown-fight')).toBeVisible();
    const a = p.page.getByTestId('presses-a');
    // 5 separate presses → 5.
    for (let i = 0; i < 5; i++) {
      await p.page.keyboard.press('Space');
      await p.page.waitForTimeout(110);
    }
    await expect(a).toHaveText('5', { timeout: 2000 });
    // Holding SPACE for 1.2 s (the browser sends auto-repeat keydowns) counts as ONE press.
    await p.page.keyboard.down('Space');
    for (let i = 0; i < 20; i++) await p.page.dispatchEvent('body', 'keydown', { code: 'Space', key: ' ', repeat: true });
    await p.page.waitForTimeout(1200);
    await p.page.keyboard.up('Space');
    await expect(a).toHaveText('6', { timeout: 2000 });
    // Pressing faster than the cap: never more than maxPressRate (15) per second get through.
    const before = Number(await a.textContent());
    const t0 = Date.now();
    for (let i = 0; i < 40; i++) await p.page.keyboard.press('Space');
    const secs = (Date.now() - t0) / 1000;
    await p.page.waitForTimeout(500);
    const gained = Number(await a.textContent()) - before;
    expect(gained).toBeLessThan(40);
    expect(gained).toBeLessThanOrEqual(Math.ceil((secs + 1) * 15));
    // Keep pushing until the rival is pushed off → result.
    for (let i = 0; i < 40 && !(await p.page.getByTestId('showdown-result').count()); i++) {
      await p.page.keyboard.press('Space');
      await p.page.waitForTimeout(80);
    }
    await expect(p.page.getByTestId('showdown-result')).toHaveAttribute('data-reason', 'push', { timeout: 5000 });
    await expect(p.page.getByTestId('showdown-result')).toHaveAttribute('data-winner', 'me');
    expect(errors).toEqual([]);
    await p.close();
  });

  test('Block Brawl (real shared model): 6 fighters in a ring, list + next-elimination timer, interval falls, switch to the duel, result', async ({ browser }) => {
    test.setTimeout(90_000);
    const p = await newPlayer(browser, 'LabB', { viewport: { width: 1100, height: 700 } });
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./?lab');
    await p.page.getByTestId('lab-opp-rate').selectOption('0'); // rivals 0…3 presses/s (spread), I press faster
    await p.page.getByTestId('lab-brawl-6').click();
    const hud = p.page.getByTestId('showdown');
    await expect(hud).toHaveAttribute('data-phase', 'FINAL_COUNTDOWN');
    await expect(hud).toHaveAttribute('data-fighters', '6');
    await expect(hud).toHaveAttribute('data-final', '1');
    await expect(p.page.getByTestId('brawl-title')).toBeVisible();
    await expect(hud).toHaveAttribute('data-phase', 'FINAL_DUEL', { timeout: 8000 });
    await expect(p.page.getByTestId('brawl-fighter')).toHaveCount(6);
    await expect(p.page.getByTestId('brawl-next')).toBeVisible();
    // Press hard (one press per key press) so I am never the weakest; rivals fall one by one.
    const mine = p.page.locator('[data-testid="brawl-fighter"][data-id="me"]');
    for (let i = 0; i < 12; i++) {
      await p.page.keyboard.press('Space');
      await p.page.waitForTimeout(75);
    }
    await expect.poll(async () => Number(await mine.getAttribute('data-presses')), { timeout: 3000 }).toBeGreaterThan(0);
    // Keep pushing until the ring is down to the last two (duel meter) or the brawl is over.
    for (let i = 0; i < 400 && (await hud.getAttribute('data-stage')) === 'ring' && !(await p.page.getByTestId('showdown-result').count()); i++) {
      await p.page.keyboard.press('Space');
      await p.page.waitForTimeout(70);
    }
    if (!(await p.page.getByTestId('showdown-result').count())) {
      // Ring → duel: four rivals are out (pushed off or interval-weakest), the classic duel meter takes over.
      await expect(hud).toHaveAttribute('data-stage', 'duel');
      await expect(p.page.getByTestId('advantage')).toBeVisible();
    }
    for (let i = 0; i < 400 && !(await p.page.getByTestId('showdown-result').count()); i++) {
      await p.page.keyboard.press('Space');
      await p.page.waitForTimeout(70);
    }
    const res = p.page.getByTestId('showdown-result');
    await expect(res).toBeVisible({ timeout: 10_000 });
    await expect(res).toHaveAttribute('data-winner', 'me');
    expect(errors).toEqual([]);
    await p.close();
  });

  test('Block Brawl local ×4 tie preset: tie-break window shows, then an announced server draw leaves exactly one survivor', async ({ browser }) => {
    test.setTimeout(90_000);
    const p = await newPlayer(browser, 'LabT', { viewport: { width: 1100, height: 700 } });
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./?lab');
    await p.page.getByTestId('lab-brawl-tie').click();
    const hud = p.page.getByTestId('showdown');
    await expect(hud).toHaveAttribute('data-final', '0');
    await expect(p.page.getByTestId('brawl-tiebreak')).toBeVisible({ timeout: 15_000 });
    await expect(p.page.locator('[data-testid="brawl-fighter"][data-out="random"]').first()).toBeVisible({ timeout: 15_000 });
    const res = p.page.getByTestId('showdown-result');
    await expect(res).toBeVisible({ timeout: 40_000 });
    expect(await res.getAttribute('data-winner')).not.toBe('');
    expect(errors).toEqual([]);
    await p.close();
  });

  test('Final Showdown on a phone: big PUSH button, one tap = one press, joystick/sprint hidden', async ({ browser }) => {
    const p = await newPlayer(browser, 'LabM', { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
    await p.page.goto('./?lab');
    await p.page.getByTestId('lab-opp-rate').selectOption('0');
    await p.page.getByTestId('lab-showdown-duel').click({ force: true });
    const btn = p.page.getByTestId('push-btn');
    await expect(btn).toBeVisible();
    await expect(p.page.getByTestId('joystick')).toHaveCount(0);
    await expect(p.page.getByTestId('sprint-btn')).toHaveCount(0);
    const box = (await btn.boundingBox())!;
    for (let i = 0; i < 6; i++) {
      await p.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await p.page.waitForTimeout(120);
    }
    await expect(p.page.getByTestId('presses-a')).toHaveText('6', { timeout: 2000 });
    expect(await p.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await p.close();
  });

  test('world trails: every world, none when idle, density walk < run < sprint, setting OFF = none, nothing over the void', async ({ browser }) => {
    test.setTimeout(240_000);
    const p = await newPlayer(browser, 'LabT', { viewport: { width: 1100, height: 700 } });
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./?lab');
    const rate = async (anim: string) => {
      await p.page.getByTestId(`lab-anim-${anim}`).click();
      await p.page.waitForTimeout(2300); // two measurement windows
      return Number(await p.page.getByTestId('lab-trail-rate').getAttribute('data-rate'));
    };
    const rows: string[] = [];
    for (const world of ['grass', 'lava', 'frozen', 'cyber', 'desert', 'space']) {
      await p.page.getByTestId('lab-world').selectOption(world);
      const idle = await rate('idle');
      const walk = await rate('walk');
      const run = await rate('run');
      const sprint = await rate('sprint');
      rows.push(`${world}: idle ${idle} walk ${walk} run ${run} sprint ${sprint}`);
      expect(idle).toBe(0);
      expect(walk).toBeGreaterThan(0);
      expect(run).toBeGreaterThan(walk);
      expect(sprint).toBeGreaterThan(run);
    }
    test.info().annotations.push({ type: 'trail rates (particles/s, Low quality)', description: rows.join(' | ') });
    console.log('TRAIL_RATES', rows.join(' | '));
    await p.page.getByTestId('lab-trails-toggle').click(); // OFF
    expect(await rate('sprint')).toBe(0);
    await p.page.getByTestId('lab-trails-toggle').click(); // back ON
    expect(Number(await p.page.getByTestId('lab-trail-rate').getAttribute('data-void'))).toBe(0);
    expect(errors).toEqual([]);
    await p.close();
  });

  test('Lab tools: Edge Falling ON/OFF on the shared physics, flexible targeting with holes + rotation + capacity, role simulation, mobile preview', async ({ browser }) => {
    test.setTimeout(180_000);
    const p = await newPlayer(browser, 'LabX', { viewport: { width: 1100, height: 700 } });
    await p.page.goto('./?lab');
    await p.page.getByTestId('lab-edge-on').click();
    await expect(p.page.getByTestId('lab-edge-result')).toContainText('fell off the edge ✓', { timeout: 6000 });
    await p.page.getByTestId('lab-edge-off').click();
    await expect(p.page.getByTestId('lab-edge-result')).toContainText('stopped at the barrier ✓', { timeout: 6000 });

    // Double strike on a board with 35 % of the blocks removed: every confirmed target has exactly 2 cells.
    await p.page.getByTestId('lab-atk-double').click();
    const canvas = p.page.locator('canvas');
    const box = (await canvas.boundingBox())!;
    let confirmed = 0;
    for (let round = 0; round < 3; round++) {
      await p.page.getByTestId(round === 0 ? 'lab-target' : 'lab-target-holes').click();
      for (const [dx, dy] of [[0, 0], [40, 20], [-50, 30], [30, -40], [-20, -20], [70, 10]]) {
        await p.page.mouse.move(box.x + box.width * 0.45 + dx, box.y + box.height * 0.55 + dy);
        await p.page.mouse.click(box.x + box.width * 0.45 + dx, box.y + box.height * 0.55 + dy);
        const info = p.page.getByTestId('lab-target-info');
        await expect(info).not.toHaveAttribute('data-sync', 'pending', { timeout: 2000 });
        const cells = Number(await info.getAttribute('data-cells'));
        const sync = await info.getAttribute('data-sync');
        // Flexible attacks: 1 or 2 blocks (an isolated block is a 1-block double); never rejected,
        // and the server holds exactly the blocks the preview showed.
        expect(sync).not.toBe('error');
        expect([0, 1, 2]).toContain(cells);
        if (cells > 0) {
          confirmed++;
          await expect.poll(async () => (await info.getAttribute('data-server')) === (await info.getAttribute('data-draft')), { timeout: 3000 }).toBe(true);
        }
      }
    }
    expect(confirmed).toBeGreaterThan(0);
    // Rotation cycles the placement options of the hovered block.
    await p.page.getByTestId('lab-target').click();
    await p.page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.55);
    const info = p.page.getByTestId('lab-target-info');
    await expect(info).toContainText('option 1/', { timeout: 3000 });
    await p.page.keyboard.press('KeyR');
    await expect(info).toContainText('option 2/', { timeout: 3000 });

    // Capacity: triple on a full board, Z → 1 block, X → 2 blocks; the server gets exactly that many.
    await p.page.getByTestId('lab-atk-triple').click();
    await p.page.getByTestId('lab-target').click();
    const cx = box.x + box.width * 0.45;
    const cy = box.y + box.height * 0.55;
    await p.page.mouse.move(cx, cy);
    for (const [k, n] of [['KeyZ', 2], ['KeyZ', 1], ['KeyX', 2], ['KeyX', 3]] as const) {
      await p.page.keyboard.press(k);
      await p.page.mouse.click(cx, cy);
      await expect(info).toHaveAttribute('data-sync', 'ok', { timeout: 3000 });
      await expect(info).toHaveAttribute('data-cells', String(n));
      await expect.poll(async () => (await info.getAttribute('data-server')) === (await info.getAttribute('data-draft')), { timeout: 3000 }).toBe(true);
    }

    await p.page.getByTestId('lab-roles-3').click();
    await expect(p.page.getByTestId('lab-roles-result')).toContainText('max in a row 2');
    await p.page.getByTestId('lab-touch').click();
    await expect(p.page.getByTestId('joystick')).toBeVisible();
    await expect(p.page.getByTestId('sprint-btn')).toBeVisible();
    await p.close();
  });
});

test.describe('Polish Lab — Party Royale tools', () => {
  test('demo economy tools, Kill Effect scenarios (attack / self-hit / edge / stress), the 12 victory ceremonies and all 81 kill effects (80 + Emerald Druid signature) in the real game scene', async ({ browser }) => {
    test.setTimeout(1_200_000);
    const p = await newPlayer(browser, 'LabRoyale', { viewport: { width: 1100, height: 700 } });
    const errors: string[] = [];
    p.page.on('pageerror', (e) => errors.push(String(e)));
    await p.page.goto('./?lab');
    await expect(p.page.getByTestId('lab-royale')).toBeVisible();
    const save = () => p.page.evaluate(() => JSON.parse(localStorage.getItem('bb-demo-save')!));
    const c0 = (await save()).wallet.coins;
    await p.page.getByTestId('lab-coins').click();
    await expect.poll(async () => (await save()).wallet.coins).toBe(c0 + 1000);
    await p.page.getByTestId('lab-unlock-all').click();
    await expect.poll(async () => Object.keys((await save()).inventory.owned).length).toBeGreaterThan(250);
    await p.page.getByTestId('lab-reset-inv').click();
    await expect.poll(async () => Object.keys((await save()).inventory.owned).length).toBe(0);

    // Kill Effects with the real attribution rules (attacker "You" + targets):
    const totals = () => p.page.evaluate(() => (window as unknown as { __bbPersonalFx: { total: number; classic: number } }).__bbPersonalFx);
    const killRun = async (scenario: string, victims: string, waitMs = 9000) => {
      const t0 = await totals();
      await p.page.getByTestId('lab-kill-scenario').selectOption(scenario);
      await p.page.locator('select[aria-label="victims"]').selectOption(victims);
      await p.page.getByTestId('lab-multi-elim').click();
      await p.page.waitForTimeout(waitMs);
      const t = await totals();
      return { played: t.total - t0.total, classic: t.classic - t0.classic };
    };
    await p.page.getByTestId('lab-players').selectOption('10');
    await p.page.getByTestId('lab-pfx').selectOption('elimFx.alien_abduction');
    // Several rivals eliminated by ONE attack: all get the attacker's effect (budget permitting).
    const multi = await killRun('attack', '5');
    expect(multi.played + multi.classic).toBe(5);
    expect(multi.played).toBeGreaterThanOrEqual(4); // medium/low budget ≥ 4
    // Self-hit and an edge fall: the standard fall, no kill effect at all.
    expect((await killRun('self', '3')).played).toBe(0);
    expect((await killRun('edge', '1', 6000)).played).toBe(0);
    // Stress (not a real-game case): five different effects at once.
    const stress = await killRun('stress', '5');
    expect(stress.played + stress.classic).toBe(5);

    // The 12 victory animations as full ceremonies → results (never early).
    await p.page.getByTestId('lab-players').selectOption('4');
    await p.page.getByTestId('lab-ceremony-all').click();
    const cer = p.page.getByTestId('lab-ceremony-result');
    await expect(cer).toHaveAttribute('data-done', '12', { timeout: 240_000 });
    const cerRows = await p.page.evaluate(() => (window as unknown as { __bbLabCeremonies: { victory: string; ms: number; resultsAt: number; earlyResults: boolean; bannerSeen: boolean; errors: number }[] }).__bbLabCeremonies);
    expect(cerRows).toHaveLength(12);
    expect(cerRows.filter((r) => r.earlyResults || r.resultsAt < 0 || !r.bannerSeen || r.errors > 0)).toEqual([]);
    await expect(cer).toHaveAttribute('data-bad', '0');

    // All 81 (80 collection effects + the Emerald Druid signature effect), one after another, 3 dummies each.
    await p.page.getByTestId('lab-players').selectOption('4');
    await p.page.getByTestId('lab-fx-cycle').click();
    const res = p.page.getByTestId('lab-fx-cycle-result');
    await expect(res).toHaveAttribute('data-done', '81', { timeout: 800_000 });
    const rows = await p.page.evaluate(() => (window as unknown as { __bbLabFxCycle: { id: string; played: number; classic: number; errors: number; maxParticles: number }[] }).__bbLabFxCycle);
    expect(rows.filter((r) => r.played !== 3 || r.errors > 0)).toEqual([]);
    await expect(res).toHaveAttribute('data-bad', '0');
    expect(rows).toHaveLength(81);
    expect(new Set(rows.map((r) => r.id)).size).toBe(81);
    expect(rows.map((r) => r.id)).toContain('elimFx.emerald_spirit');
    expect(rows.every((r) => r.played === 3)).toBe(true);
    expect(errors).toEqual([]);
    await p.close();
  });
});
