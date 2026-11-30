import { expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';

export interface Player {
  page: Page;
  name: string;
  /** Every WebSocket frame this browser received (to prove secrets never arrive). */
  frames: { at: number; data: string }[];
  close(): Promise<void>;
}

export async function newPlayer(browser: Browser, name: string, opts: BrowserContextOptions = {}, lang: 'en' | 'tr' = 'en'): Promise<Player> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  await context.addInitScript(
    ([n, l]) => {
      localStorage.setItem(
        'block-betrayal-settings',
        JSON.stringify({ state: { name: n, lang: l, master: 0, music: 0, sfx: 0, ambient: 0, quality: 'low', tutorialSeen: true }, version: 1 }),
      );
    },
    [name, lang],
  );
  const page = await context.newPage();
  const frames: Player['frames'] = [];
  page.on('websocket', (ws) => {
    ws.on('framereceived', (f) => frames.push({ at: Date.now(), data: typeof f.payload === 'string' ? f.payload : f.payload.toString() }));
  });
  await page.goto('./');
  return { page, name, frames, close: () => context.close() };
}

export async function createRoom(p: Player): Promise<string> {
  await p.page.getByTestId('btn-create').click();
  await expect(p.page.getByTestId('lobby')).toBeVisible({ timeout: 70_000 });
  const code = (await p.page.getByTestId('room-code').textContent())!.trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  return code;
}

export async function joinByCode(p: Player, code: string) {
  await p.page.getByTestId('btn-join').click();
  await p.page.getByTestId('join-code').fill(code);
  await p.page.getByTestId('join-submit').click();
  await expect(p.page.getByTestId('lobby')).toBeVisible({ timeout: 70_000 });
}

export const phaseText = (p: Player) => p.page.getByTestId('phase');

export async function waitPlanning(p: Player) {
  await expect(p.page.getByTestId('plan-controls')).toBeVisible({ timeout: 30_000 });
  await expect(phaseText(p)).toContainText('Plan your path', { timeout: 30_000 });
}

export async function isDestroyer(p: Player) {
  return (await p.page.getByTestId('btn-target').count()) > 0;
}

/** Plans one valid step: tries every direction (spawns on the edge make some directions invalid). */
export async function planOneStep(p: Player) {
  for (const key of ['KeyD', 'KeyS', 'KeyA', 'KeyW']) {
    await p.page.keyboard.press(key);
    await p.page.waitForTimeout(150);
    if ((await p.page.locator('[data-testid=pips] i.used').count()) > 0) return;
  }
  throw new Error(`${p.name}: no valid move found`);
}
