import { devices, expect, test, type Locator } from '@playwright/test';
import { createRoom, isDestroyer, joinByCode, myPos, newPlayer, waitMovement, type Player } from './helpers';

const { defaultBrowserType: _ignored, ...pixel } = devices['Pixel 7'];
const landscape = { ...pixel, viewport: { width: 915, height: 412 }, screen: { width: 915, height: 412 } };

async function joyMove(p: Player, joy: Locator, id: number, dx: number, dy: number) {
  const box = (await joy.boundingBox())!;
  const cx = box.x + box.width * 0.6;
  const cy = box.y + box.height * 0.6;
  await joy.dispatchEvent('pointerdown', { pointerId: id, clientX: cx, clientY: cy, isPrimary: true, pointerType: 'touch' });
  await joy.dispatchEvent('pointermove', { pointerId: id, clientX: cx + dx * 70, clientY: cy + dy * 70, isPrimary: true, pointerType: 'touch' });
}

/** Direction (screen) that points toward the board center from my spawn. */
async function inward(p: Player): Promise<[number, number]> {
  const [x, y] = await myPos(p);
  const c = (Number(await p.page.getByTestId('my-pos').getAttribute('data-size')) - 1) / 2;
  return [x < c ? 1 : -1, y < c ? 1 : -1];
}

test.describe('Mobile Controls 2.0', () => {
  test('landscape layout: joystick zone bottom-right, sprint bottom-left, stop on release / cancel / blur, sprint state', async ({ browser }) => {
    const p = await newPlayer(browser, 'Thumb', landscape);
    await p.page.getByTestId('btn-practice').click();
    await p.page.getByTestId('practice-start').click();
    await waitMovement(p);
    const vw = 915;
    const joy = p.page.getByTestId('joystick');
    const sprint = p.page.getByTestId('sprint-btn');
    const jb = (await joy.boundingBox())!;
    const sb = (await sprint.boundingBox())!;
    expect(jb.x + jb.width / 2).toBeGreaterThan(vw / 2);
    expect(jb.width * jb.height).toBeGreaterThan(200 * 150); // large touch area
    expect(sb.x + sb.width / 2).toBeLessThan(vw / 2);
    expect(await p.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    // Destroyer-only controls never show for a runner/practice runner without a multi-block attack.
    if (!(await isDestroyer(p))) await expect(p.page.getByTestId('touch-rotate')).toHaveCount(0);

    // Hold + sprint → moving, sprint button shows active.
    const [dx, dy] = await inward(p);
    const start = await myPos(p);
    await joyMove(p, joy, 11, dx, dy);
    await sprint.dispatchEvent('pointerdown', { pointerId: 12, isPrimary: false, pointerType: 'touch' });
    await expect(sprint).toHaveAttribute('data-sprinting', 'true', { timeout: 2000 });
    await sprint.dispatchEvent('pointerup', { pointerId: 12, pointerType: 'touch' });
    await expect(sprint).toHaveAttribute('data-sprinting', 'false', { timeout: 2000 });
    // pointercancel (e.g. system gesture) stops immediately.
    await joy.dispatchEvent('pointercancel', { pointerId: 11, pointerType: 'touch' });
    await p.page.waitForTimeout(250);
    const a = await myPos(p);
    expect(Math.hypot(a[0] - start[0], a[1] - start[1])).toBeGreaterThan(0.2);
    await p.page.waitForTimeout(300);
    expect(await myPos(p)).toEqual(a);
    // Window blur while the thumb is down also stops (no stuck input).
    await joyMove(p, joy, 13, -dx, -dy);
    await p.page.waitForTimeout(150);
    await p.page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await p.page.waitForTimeout(250);
    const b = await myPos(p);
    await p.page.waitForTimeout(300);
    expect(await myPos(p)).toEqual(b);
    await joy.dispatchEvent('pointerup', { pointerId: 13, pointerType: 'touch' });
    await p.close();
  });

  test('two phones online: the destroyer TAPS a block while holding the joystick (multi-touch); server confirms', async ({ browser }) => {
    const a = await newPlayer(browser, 'PhoneA', landscape);
    const b = await newPlayer(browser, 'PhoneB', landscape);
    const code = await createRoom(a);
    await joinByCode(b, code);
    await a.page.getByTestId('set-attack-mode').getByRole('button').nth(1).click();
    await a.page.getByTestId('lobby-ready').click();
    await b.page.getByTestId('lobby-ready').click();
    await Promise.all([waitMovement(a), waitMovement(b)]);
    const destroyer = (await isDestroyer(a)) ? a : b;
    const runner = destroyer === a ? b : a;
    await expect(runner.page.getByTestId('touch-rotate')).toHaveCount(0);
    await expect(runner.page.getByTestId('target-status')).toHaveCount(0);
    const type = await destroyer.page.getByTestId('attack-type').getAttribute('data-type');
    if (type !== 'single') {
      await expect(destroyer.page.getByTestId('touch-rotate')).toBeVisible();
      // Flexible attacks: − / + choose how many blocks of the capacity to use.
      const count = destroyer.page.getByTestId('touch-cap-count');
      const [n0, cap] = (await count.textContent())!.split('/').map(Number);
      expect(n0).toBe(cap);
      await destroyer.page.getByTestId('touch-cap-minus').dispatchEvent('pointerdown', { pointerType: 'touch' });
      await expect(count).toHaveText(`${cap - 1}/${cap}`);
      await expect(destroyer.page.getByTestId('attack-capacity')).toHaveAttribute('data-count', String(cap - 1));
    }

    // Thumb on the joystick (pointer 21) while another finger taps the board.
    const joy = destroyer.page.getByTestId('joystick');
    await joyMove(destroyer, joy, 21, 0, 0.05);
    await destroyer.page.screenshot({ path: test.info().outputPath('destroyer-landscape.png') });
    const canvas = destroyer.page.locator('canvas');
    const box = (await canvas.boundingBox())!;
    let placed = false;
    for (const [ox, oy] of [[0, 0], [0, 30], [25, -25], [-35, 15], [50, 40]]) {
      await destroyer.page.touchscreen.tap(box.x + box.width / 2 + ox, box.y + box.height / 2 + oy);
      await expect(destroyer.page.getByTestId('target-status')).not.toHaveAttribute('data-sync', 'pending', { timeout: 3000 });
      if ((await destroyer.page.getByTestId('target-status').getAttribute('data-set')) === 'true') {
        placed = true;
        break;
      }
    }
    await joy.dispatchEvent('pointerup', { pointerId: 21, pointerType: 'touch' });
    expect(placed).toBe(true);
    await expect(destroyer.page.getByTestId('target-status')).toHaveAttribute('data-sync', 'ok');
    // The selected count never exceeds the chosen count.
    const capEl = destroyer.page.getByTestId('attack-capacity');
    expect(Number(await capEl.getAttribute('data-selected'))).toBeLessThanOrEqual(Number(await capEl.getAttribute('data-count')));
    // A tap inside the joystick zone never targets.
    const before = await destroyer.page.locator('.attack-chip').textContent();
    const jb = (await joy.boundingBox())!;
    await destroyer.page.touchscreen.tap(jb.x + jb.width * 0.5, jb.y + jb.height * 0.5);
    await destroyer.page.waitForTimeout(300);
    expect(await destroyer.page.locator('.attack-chip').textContent()).toBe(before);
    test.info().annotations.push({ type: 'attack', description: type ?? '' });
    await a.close();
    await b.close();
  });
});
