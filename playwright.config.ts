import { defineConfig } from '@playwright/test';

/**
 * E2E tests run real, independent browser contexts against the PRODUCTION client build
 * (vite preview) and the bundled production server.
 * Set PW_CHROMIUM_PATH to use a preinstalled Chromium (otherwise `npx playwright install chromium`).
 */
const SERVER_PORT = 3199;
const CLIENT_PORT = 4199;
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: `http://127.0.0.1:${CLIENT_PORT}/block-betrayal/`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc', '--enable-precise-memory-info'],
    },
  },
  webServer: [
    {
      command: 'npm run build:server && node apps/server/dist/index.js',
      url: `http://127.0.0.1:${SERVER_PORT}/health`,
      env: { PORT: String(SERVER_PORT), BB_QUIET: '1', NODE_ENV: 'development' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npm run build -w @bb/client && npm run preview -w @bb/client -- --port ${CLIENT_PORT} --strictPort --host 127.0.0.1`,
      url: `http://127.0.0.1:${CLIENT_PORT}/block-betrayal/`,
      // VITE_POLISH_LAB: the test build includes the dev-only Polish Lab (tests/e2e/lab.spec.ts).
      // The GitHub Pages build does not (checked by scripts/check-no-lab.mjs in its workflow).
      env: { VITE_SERVER_URL: `http://127.0.0.1:${SERVER_PORT}`, VITE_POLISH_LAB: '1' },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
