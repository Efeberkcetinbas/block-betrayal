import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'apps/server/**/*.test.ts', 'tests/integration/**/*.test.ts', 'apps/client/src/game/**/*.test.ts', 'apps/client/src/three/effects/trails.test.ts', 'apps/client/src/three/gait.test.ts', 'apps/client/src/three/presentationSecurity.test.ts', 'apps/client/src/three/brawlVisual.test.ts', 'apps/client/src/three/victoryRig.test.ts', 'apps/client/src/three/effects/destruction.test.ts', 'apps/client/src/data/**/*.test.ts', 'apps/client/src/cosmetics/**/*.test.ts'],
    environment: 'node',
    testTimeout: 40_000,
    hookTimeout: 20_000,
    pool: 'forks',
  },
});
