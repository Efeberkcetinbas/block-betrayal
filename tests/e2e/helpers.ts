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
        JSON.stringify({ state: { name: n, lang: l, master: 0, music: 0, sfx: 0, ambient: 0, quality: 'low', shadows: null, particles: true, cameraFx: true, showFps: false, tutorialSeen: true }, version: 2 }),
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

export async function waitMovement(p: Player) {
  await expect(p.page.getByTestId('move-controls')).toBeVisible({ timeout: 30_000 });
  await expect(phaseText(p)).toContainText('Move in secret', { timeout: 30_000 });
}

export async function isDestroyer(p: Player) {
  return (await p.page.getByTestId('destroyer-strip').count()) > 0;
}

/** My own predicted position (exposed only for my own character). */
export async function myPos(p: Player): Promise<[number, number]> {
  const el = p.page.getByTestId('my-pos');
  return [Number(await el.getAttribute('data-x')), Number(await el.getAttribute('data-y'))];
}

/** Hold keys for a duration (continuous movement). */
export async function holdKeys(p: Player, keys: string[], ms: number) {
  for (const k of keys) await p.page.keyboard.down(k);
  await p.page.waitForTimeout(ms);
  for (const k of [...keys].reverse()) await p.page.keyboard.up(k);
}

/** Moves toward the board center for a while, whatever the spawn (never walks off the edge). */
export async function walkInward(p: Player, ms = 600) {
  const [x, y] = await myPos(p);
  const size = Number(await p.page.getByTestId('my-pos').getAttribute('data-size')) || 7;
  const c = (size - 1) / 2;
  // The default camera looks roughly along -z: W = -y, S = +y, A = -x, D = +x.
  const keys = [x < c ? 'KeyD' : 'KeyA', y < c ? 'KeyS' : 'KeyW'];
  await holdKeys(p, keys, ms);
}
