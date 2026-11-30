import { expect, test } from '@playwright/test';
import { createRoom, isDestroyer, joinByCode, newPlayer, phaseText, waitPlanning, type Player } from './helpers';

test.describe('real online multiplayer (independent browser contexts)', () => {
  test('two browsers create/join a room, play a full secret round and only the destroyer sees the destroyer UI', async ({ browser }) => {
    const a = await newPlayer(browser, 'Alice');
    const b = await newPlayer(browser, 'Bob');
    const code = await createRoom(a);
    await joinByCode(b, code);
    await expect(a.page.getByTestId('player-row')).toHaveCount(2);
    await expect(b.page.getByTestId('player-row')).toHaveCount(2);

    // Both ready -> the server starts automatically.
    await a.page.getByTestId('lobby-ready').click();
    await b.page.getByTestId('lobby-ready').click();
    await Promise.all([waitPlanning(a), waitPlanning(b)]);

    const roles = [await isDestroyer(a), await isDestroyer(b)];
    expect(roles.filter(Boolean)).toHaveLength(1);
    const destroyer = roles[0] ? a : b;
    const runner = roles[0] ? b : a;
    await expect(destroyer.page.getByTestId('destroyer-strip')).toBeVisible();
    await expect(runner.page.getByTestId('destroyer-strip')).toHaveCount(0);

    // Plan: runner moves with the keyboard, destroyer picks a target in target mode.
    await runner.page.keyboard.press('KeyD');
    await runner.page.keyboard.press('KeyS');
    await destroyer.page.keyboard.press('KeyT');
    await destroyer.page.keyboard.press('KeyW');
    await destroyer.page.waitForTimeout(300);
    const used = await runner.page.locator('[data-testid=pips] i.used').count();
    expect(used).toBeGreaterThanOrEqual(1);

    const lockStarted = Date.now();
    await runner.page.getByTestId('btn-ready').click();
    await destroyer.page.getByTestId('btn-ready').click();
    // Everyone ready -> no need to wait for the 12 s timer.
    await Promise.all([a, b].map((p) => expect(p.page.getByTestId('reveal-countdown')).toBeVisible({ timeout: 10_000 })));
    expect(Date.now() - lockStarted).toBeLessThan(9000);
    await Promise.all([a, b].map((p) => expect(p.page.getByTestId('round-result')).toBeVisible({ timeout: 30_000 })));

    // Security: the runner's browser never received the destroyer role or a target before destruction.
    const destructionAt = runner.frames.find((f) => f.data.includes('"phase":"DESTRUCTION"'))?.at ?? Infinity;
    for (const f of runner.frames) {
      expect(f.data).not.toContain('"role":"destroyer"');
      if (f.at < destructionAt) expect(f.data).not.toMatch(/"targets":\[\[/);
    }
    expect(destroyer.frames.some((f) => f.data.includes('"role":"destroyer"'))).toBe(true);

    // Both clients see the same synchronized round result (or game over).
    await Promise.all([a, b].map((p) => expect(phaseText(p)).not.toContainText('Plan your path', { timeout: 30_000 })));
    await a.close();
    await b.close();
  });

  test('invite links open the join dialog prefilled and refreshing keeps the player in the room', async ({ browser }) => {
    const host = await newPlayer(browser, 'Host');
    const code = await createRoom(host);
    const guest = await newPlayer(browser, 'Guest');
    await guest.page.goto(`./?room=${code}`);
    await expect(guest.page.getByTestId('join-code')).toHaveValue(code);
    await guest.page.getByTestId('join-submit').click();
    await expect(guest.page.getByTestId('lobby')).toBeVisible({ timeout: 30_000 });
    // Refresh: per-tab reconnect token resumes the same session.
    await guest.page.reload();
    await expect(guest.page.getByTestId('lobby')).toBeVisible({ timeout: 30_000 });
    await expect(host.page.getByTestId('player-row')).toHaveCount(2);
    await expect(guest.page.getByTestId('room-code')).toHaveText(code);
    await host.close();
    await guest.close();
  });

  test('ten browsers join one room and an eleventh is rejected', async ({ browser }) => {
    test.setTimeout(240_000);
    const players: Player[] = [];
    players.push(await newPlayer(browser, 'P1', { viewport: { width: 900, height: 640 } }));
    const code = await createRoom(players[0]);
    for (let i = 2; i <= 10; i++) {
      const p = await newPlayer(browser, `P${i}`, { viewport: { width: 900, height: 640 } });
      await joinByCode(p, code);
      players.push(p);
    }
    for (const p of players) await expect(p.page.getByTestId('player-row')).toHaveCount(10, { timeout: 30_000 });
    const late = await newPlayer(browser, 'P11', { viewport: { width: 900, height: 640 } });
    await late.page.getByTestId('btn-join').click();
    await late.page.getByTestId('join-code').fill(code);
    await late.page.getByTestId('join-submit').click();
    await expect(late.page.getByTestId('toast')).toContainText('full', { timeout: 20_000 });
    await expect(late.page.getByTestId('lobby')).toHaveCount(0);

    // Start the 10-player match: every browser reaches planning, exactly one destroyer.
    await players[0].page.getByTestId('start-match').click();
    for (const p of players) await waitPlanning(p);
    let destroyers = 0;
    for (const p of players) if (await isDestroyer(p)) destroyers++;
    expect(destroyers).toBe(1);
    for (const p of [...players, late]) await p.close();
  });
});
