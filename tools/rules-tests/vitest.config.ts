import { defineConfig } from 'vitest/config';

// Firestore security-rules tests. They need the Firestore emulator, so they run under
// `pnpm test:emulator` (root), which starts it via `firebase emulators:exec`.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
