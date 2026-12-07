// End-to-end tests (npm run e2e): Chromium against the dev server in mock mode with a
// throwaway HOME (started in test/e2e/global-setup.js). Not part of `npm test`.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e',
  testMatch: '**/*.spec.js',
  globalSetup: './test/e2e/global-setup.js',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
