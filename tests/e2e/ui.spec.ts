import { devices, expect, test } from '@playwright/test';
import { myPos, newPlayer, waitMovement, walkInward } from './helpers';

test.describe('client UI', () => {
  test('main menu renders with all entries and switches language', async ({ browser }) => {
    const p = await newPlayer(browser, 'Menu');
    for (const id of ['btn-quickplay', 'btn-create', 'btn-join', 'btn-practice', 'btn-settings']) await expect(p.page.getByTestId(id)).toBeVisible();
    await p.page.getByRole('button', { name: 'TR', exact: true }).click();
    await expect(p.page.getByTestId('btn-quickplay')).toContainText('Hızlı Oyna');
    await expect(p.page.locator('canvas')).toBeVisible();
    await p.close();
  });

  test('offline practice: hold WASD to move continuously, Shift sprints and drains stamina', async ({ browser }) => {
    const p = await newPlayer(browser, 'Solo');
    await p.page.getByTestId('btn-practice').click();
    await p.page.getByTestId('practice-start').click();
    await waitMovement(p);
    const p0 = await myPos(p);
    await walkInward(p, 500);
    const p1 = await myPos(p);
    expect(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])).toBeGreaterThan(0.4);
    // Released → stops.
    await p.page.waitForTimeout(300);
    const p2 = await myPos(p);
    await p.page.waitForTimeout(300);
    expect(await myPos(p)).toEqual(p2);
    const s0 = Number(await p.page.getByTestId('stamina').getAttribute('data-value'));
    await p.page.keyboard.down('Shift');
    await walkInward(p, 600);
    await p.page.keyboard.up('Shift');
    const s1 = Number(await p.page.getByTestId('stamina').getAttribute('data-value'));
    expect(s1).toBeLessThan(s0);
    await expect(p.page.getByTestId('reveal-flash')).toBeVisible({ timeout: 30_000 });
    await expect(p.page.getByTestId('round-result')).toBeVisible({ timeout: 30_000 });
    await expect(p.page.getByText('BOT').first()).toBeVisible();
    await p.close();
  });

  test('mobile viewport: menu fits, the virtual joystick moves the character, no horizontal overflow', async ({ browser }) => {
    const { defaultBrowserType: _ignored, ...pixel } = devices['Pixel 7'];
    const p = await newPlayer(browser, 'Mobi', pixel);
    const overflow = await p.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await expect(p.page.getByTestId('btn-quickplay')).toBeInViewport();
    await p.page.getByTestId('btn-practice').click();
    await p.page.getByTestId('practice-start').click();
    await waitMovement(p);
    const joy = p.page.getByTestId('joystick');
    await expect(joy).toBeInViewport();
    await expect(p.page.getByTestId('sprint-btn')).toBeInViewport();
    const [x, y] = await myPos(p);
    const size = Number(await p.page.getByTestId('my-pos').getAttribute('data-size'));
    const c = (size - 1) / 2;
    const box = (await joy.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    // Push the stick toward the board center (right = +x, down = +y on screen ≈ board axes).
    const dx = x < c ? 1 : -1;
    const dy = y < c ? 1 : -1;
    await joy.dispatchEvent('pointerdown', { pointerId: 7, clientX: cx, clientY: cy, isPrimary: true, pointerType: 'touch' });
    await joy.dispatchEvent('pointermove', { pointerId: 7, clientX: cx + dx * box.width * 0.4, clientY: cy + dy * box.height * 0.4, isPrimary: true, pointerType: 'touch' });
    await p.page.waitForTimeout(600);
    await joy.dispatchEvent('pointerup', { pointerId: 7, isPrimary: true, pointerType: 'touch' });
    const [x1, y1] = await myPos(p);
    expect(Math.hypot(x1 - x, y1 - y)).toBeGreaterThan(0.4);
    await p.close();
  });
});
