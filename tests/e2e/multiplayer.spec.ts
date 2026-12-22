import { expect, test } from '@playwright/test';
import { createRoom, holdKeys, isDestroyer, joinByCode, myPos, newPlayer, recordTestIds, seenTestIds, walkInward, waitMovement, type Player } from './helpers';

test.describe('real online multiplayer (independent browser contexts)', () => {
  test('two browsers play a secret real-time round: WASD movement, destroyer target, synchronized reveal', async ({ browser }) => {
    const a = await newPlayer(browser, 'Alice');
    const b = await newPlayer(browser, 'Bob');
    const code = await createRoom(a);
    await joinByCode(b, code);
    await expect(a.page.getByTestId('player-row')).toHaveCount(2);
    await expect(b.page.getByTestId('player-row')).toHaveCount(2);
    // Experimental attack shapes on: the type is public, placement/rotation stay secret.
    await a.page.getByTestId('set-attack-mode').getByRole('button').nth(1).click();

    await a.page.getByTestId('lobby-ready').click();
    await b.page.getByTestId('lobby-ready').click();
    // Start positions of everyone are visible first, then the secret movement begins.
    await Promise.all([a, b].map((p) => expect(p.page.getByTestId('role-banner')).toBeVisible({ timeout: 30_000 })));
    await Promise.all([waitMovement(a), waitMovement(b)]);
    await Promise.all([a, b].map(recordTestIds));

    const roles = [await isDestroyer(a), await isDestroyer(b)];
    expect(roles.filter(Boolean)).toHaveLength(1);
    const destroyer = roles[0] ? a : b;
    const runner = roles[0] ? b : a;

    // Continuous movement while keys are held.
    const before = await myPos(runner);
    await walkInward(runner, 700);
    const after = await myPos(runner);
    expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeGreaterThan(0.5);
    // The destroyer hovers (preview), optionally rotates with R, then clicks (mouse is only for targeting).
    const type = await destroyer.page.getByTestId('attack-type').getAttribute('data-type');
    expect(await runner.page.getByTestId('attack-type').getAttribute('data-type')).toBe(type); // public to everyone
    await expect(runner.page.getByTestId('runner-panel')).toBeVisible();
    await expect(destroyer.page.getByTestId('target-status')).toHaveAttribute('data-set', 'false');
    const canvas = destroyer.page.locator('canvas');
    const box = (await canvas.boundingBox())!;
    const rotatable = (await destroyer.page.getByTestId('btn-rotate').count()) > 0;
    if (rotatable) {
      // R cycles the valid placements that contain the HOVERED block (Gameplay Refinement): hover first.
      await destroyer.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const chip = destroyer.page.locator('.attack-chip');
      await destroyer.page.waitForTimeout(250);
      const before = (await chip.textContent())!;
      if (before.includes('↻')) {
        await destroyer.page.keyboard.press('KeyR');
        await expect(chip).not.toHaveText(before);
      }
      // Flexible attacks: Z uses one block fewer (Q/E stay camera rotation), X one more.
      const capEl = destroyer.page.getByTestId('attack-capacity');
      const cap = Number(await capEl.getAttribute('data-cap'));
      await destroyer.page.keyboard.press('KeyZ');
      await expect(capEl).toHaveAttribute('data-count', String(cap - 1));
      await destroyer.page.keyboard.press('KeyX');
      await expect(capEl).toHaveAttribute('data-count', String(cap));
    }
    let placed = false;
    for (const [dx, dy] of [[0, 0], [0, 40], [30, -30], [-40, 20], [60, 60]]) {
      await destroyer.page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy);
      await destroyer.page.mouse.click(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy);
      if ((await destroyer.page.getByTestId('target-status').getAttribute('data-set')) === 'true') {
        placed = true;
        break;
      }
    }
    expect(placed).toBe(true);
    test.info().annotations.push({ type: 'attack', description: `${type} (rotatable: ${rotatable})` });
    await walkInward(destroyer, 400);

    // Time runs out → everyone is revealed at the same moment, then the block is destroyed.
    // (FREEZE / REVEAL flashes are recorded in the page: polling can miss a 450 ms banner under load.)
    await expect.poll(async () => (await Promise.all([a, b].map(seenTestIds))).every((s) => s.includes('freeze-flash') && s.includes('reveal-flash')), { timeout: 25_000 }).toBe(true);
    for (const p of [a, b]) {
      const s = await seenTestIds(p);
      expect(s.indexOf('freeze-flash')).toBeLessThan(s.indexOf('reveal-flash'));
    }
    await expect.poll(async () => (await Promise.all([a, b].map(seenTestIds))).every((s) => s.includes('round-result')), { timeout: 20_000 }).toBe(true);

    // Security: the runner's browser never received the destroyer role, a target before destruction,
    // or anybody else's live position (live snapshots only ever describe the receiver).
    const destructionAt = runner.frames.find((f) => f.data.includes('"phase":"DANGER"'))?.at ?? Infinity;
    const revealAt = runner.frames.find((f) => f.data.includes('"phase":"REVEAL"'))?.at ?? Infinity;
    const destroyerFinal = destroyer.frames.filter((f) => f.data.startsWith('42["player:move"')).pop();
    for (const f of runner.frames) {
      expect(f.data).not.toContain('"role":"destroyer"');
      if (f.at < destructionAt) {
        expect(f.data).not.toMatch(/"targets":\[\[/);
        expect(f.data).not.toMatch(/"anchor":\[/);
      }
      if (f.at < revealAt && destroyerFinal) {
        const m = JSON.parse(destroyerFinal.data.slice(2))[1];
        expect(f.data.includes(`"x":${m.x},"y":${m.y}`)).toBe(false);
      }
    }
    expect(destroyer.frames.some((f) => f.data.includes('"role":"destroyer"'))).toBe(true);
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
    test.setTimeout(420_000);
    // Small windows keep 10 software-rendered WebGL scenes affordable on 2-core CI runners.
    const SMALL = { viewport: { width: 480, height: 360 } };
    const players: Player[] = [];
    players.push(await newPlayer(browser, 'P1', SMALL));
    const code = await createRoom(players[0]);
    for (let i = 2; i <= 10; i++) {
      const p = await newPlayer(browser, `P${i}`, SMALL);
      await joinByCode(p, code);
      players.push(p);
    }
    for (const p of players) await expect(p.page.getByTestId('player-row')).toHaveCount(10, { timeout: 30_000 });
    const late = await newPlayer(browser, 'P11', SMALL);
    await late.page.getByTestId('btn-join').click();
    await late.page.getByTestId('join-code').fill(code);
    await late.page.getByTestId('join-submit').click();
    await expect(late.page.getByTestId('toast')).toContainText('full', { timeout: 20_000 });
    await expect(late.page.getByTestId('lobby')).toHaveCount(0);

    // Start the 10-player match: every browser reaches planning, exactly one destroyer.
    // 20 s secret phase: ten software-rendered pages are checked one after another, which can take longer
    // than the dynamic 12 s on a 2-core runner (the old flake: the phase ended before the last page was read).
    await players[0].page.getByTestId('set-move-seconds').selectOption('20');
    await expect(players[9].page.getByTestId('set-move-seconds')).toHaveValue('20', { timeout: 15_000 });
    await players[0].page.getByTestId('start-match').click();
    for (const p of players) await waitMovement(p);
    let destroyers = 0;
    for (const p of players) if (await isDestroyer(p)) destroyers++;
    expect(destroyers).toBe(1);
    // All ten move at the same time.
    const starts = await Promise.all(players.map((p) => myPos(p)));
    await Promise.all(players.map((p) => holdKeys(p, ['KeyD'], 400)));
    const ends = await Promise.all(players.map((p) => myPos(p)));
    expect(ends.filter((e, i) => e[0] !== starts[i][0]).length).toBe(10);
    for (const p of [...players, late]) await p.close();
  });
});

test.describe('victory ceremony (two real browsers)', () => {
  test('both browsers watch the winner ceremony before the results; Skip is local; the rematch waits for the server window', async ({ browser }) => {
    test.setTimeout(240_000);
    const a = await newPlayer(browser, 'Alice');
    const b = await newPlayer(browser, 'Bob');
    const code = await createRoom(a);
    await joinByCode(b, code);
    await a.page.getByTestId('start-match').click();
    await Promise.all([waitMovement(a), waitMovement(b)]);
    await Promise.all([a, b].map(recordTestIds));
    const runner = (await isDestroyer(a)) ? b : a;
    // The runner walks off the platform → the destroyer wins the 2-player match (no draw).
    await holdKeys(runner, ['KeyW'], 4500);
    await Promise.all([a, b].map((p) => expect(p.page.getByTestId('ceremony')).toBeVisible({ timeout: 60_000 })));
    for (const p of [a, b]) {
      await expect(p.page.getByTestId('ceremony-banner')).toBeVisible();
      await expect(p.page.getByTestId('game-over')).toHaveCount(0); // results wait for the ceremony
    }
    const ms = Number(await a.page.getByTestId('ceremony').getAttribute('data-ms'));
    expect(ms).toBeGreaterThanOrEqual(4300);
    // Alice (host) skips locally: her results open, Bob keeps watching.
    await a.page.getByTestId('ceremony-skip').click();
    await expect(a.page.getByTestId('game-over')).toBeVisible();
    // Bob keeps watching — unless his ceremony already ran out while Alice's results opened (slow machine): then it
    // must have been shown before his results (checked below with the recorded test ids).
    const bAttr = await b.page.getByTestId('ceremony').getAttribute('data-t', { timeout: 1500 }).catch(() => null);
    const bT = bAttr === null ? ms : Number(bAttr);
    if (bT < ms - 600) await expect(b.page.getByTestId('ceremony')).toBeVisible();
    // The host's rematch is held until the server's ceremony window is over (it can't cut Bob's).
    const again = a.page.getByTestId('play-again');
    await expect(again).toBeEnabled({ timeout: ms + 3000 });
    // Bob's results open by themselves at the end, never before his ceremony was shown.
    await expect(b.page.getByTestId('game-over')).toBeVisible({ timeout: ms + 3000 });
    const seen = await seenTestIds(b);
    expect(seen.indexOf('ceremony')).toBeGreaterThanOrEqual(0);
    expect(seen.indexOf('ceremony')).toBeLessThan(seen.indexOf('game-over'));
    await again.click();
    await Promise.all([a, b].map((p) => expect(p.page.getByTestId('ceremony')).toHaveCount(0)));
    await a.close();
    await b.close();
  });
});

