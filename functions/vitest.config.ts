import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const r = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

// Commit-gate tests: they call the REAL callables (via `.run`) against the Firestore emulator.
// Same aliases as esbuild.config.mjs, so the tests exercise exactly the code that gets bundled.
export default defineConfig({
  resolve: {
    alias: {
      '@mgs/scoring': r('../packages/scoring/src/index.ts'),
      '@mgs/config-types': r('../packages/config-types/src/index.ts'),
      '@mgs/season-data': r('../tools/seed/src/data.ts'),
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/emulator-guard.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
