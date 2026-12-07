// Per-test dev server: every test gets its own `devserver.js --temp-home` (fresh mkdtemp
// HOME, fresh mock world), so state never leaks between tests. Startup is well under a
// second, so this is cheaper than resetting shared state. The real home folder is never used.
//
//   test.use({ scenario: 'fail-logins' });   // optional: mockDelay: 500
//   test('…', async ({ page, server }) => { await page.goto(server.url); … });
import { test as base, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEVSERVER = fileURLToPath(new URL('../../src/main/devserver.js', import.meta.url));

export async function startServer(scenario, delayMs = 40) {
  const child = spawn(process.execPath, [DEVSERVER, '--temp-home'], {
    env: { ...process.env, SHIPKIT_MOCK: '1', SHIPKIT_MOCK_SCENARIO: scenario, SHIPKIT_MOCK_DELAY_MS: String(delayMs), PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stderr.on('data', (b) => { out += b; });
  const { url, home } = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`dev server did not start:\n${out}`)), 15_000);
    child.stdout.on('data', (b) => {
      out += b;
      const u = out.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[a-f0-9]+/);
      const h = out.match(/^HOME: (\S+)/m);
      if (u && h) { clearTimeout(timer); resolve({ url: u[0], home: h[1] }); }
    });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`dev server exited (${code}):\n${out}`)); });
  });
  // Belt and braces: the HOME must be a throwaway folder, never the real one.
  if (home === homedir() || !home.includes('shipkit-dev-')) throw new Error(`unexpected HOME ${home}`);
  const origin = new URL(url).origin;
  const token = new URL(url).searchParams.get('t');
  const post = async (path, body) => {
    const r = await fetch(origin + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-ShipKit-Token': token }, body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
  return {
    url, origin, token, home, child,
    // Straight to the API (the same one the page uses).
    call: async (name, args = {}) => {
      const r = await post('/api/call', { name, args });
      if (r.status !== 200) throw new Error(`${name}: ${r.body.error}`);
      return r.body.result;
    },
    post,
    readFile: (rel) => readFileSync(join(home, rel), 'utf8'),
    stop: () => new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once('exit', () => resolve());
      child.kill('SIGTERM');
    }),
  };
}

export const test = base.extend({
  scenario: ['happy', { option: true }],
  // Mock step delay in ms; slower runs leave long enough windows to see "Waiting for you".
  mockDelay: [40, { option: true }],
  server: async ({ scenario, mockDelay }, use) => {
    const s = await startServer(scenario, mockDelay);
    await use(s);
    await s.stop();
  },
});

export { expect };
