// End-to-end tests (npm run e2e): Chromium against the dev server in mock mode. Each test
// starts its own dev server with a throwaway HOME (test/e2e/fixtures.js), so tests are
// independent and run in parallel; the smoke test also uses the shared server from
// test/e2e/global-setup.js. Not part of `npm test`.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e',
  testMatch: '**/*.spec.js',
  globalSetup: './test/e2e/global-setup.js',
  fullyParallel: true,
  workers: 4,
  timeout: 60_000,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
