import { defineConfig, devices } from '@playwright/test';


const serve = (app: string, port: number) => ({
  command: `node serve.mjs ../../apps/${app}/build-e2e ${port}`,
  url: `http://127.0.0.1:${port}/`,
  reuseExistingServer: !process.env.CI,
  timeout: 30_000,
});

export default defineConfig({
  testDir: 'specs',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1, // one shared emulator season: the specs run in order
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [serve('scoreboard', 5273), serve('admin', 5274), serve('entry', 5275)],
});
