// Starts `devserver.js --temp-home` in mock mode and hands its URL to the tests via
// SHIPKIT_E2E_URL. Returns the teardown that stops it.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DEVSERVER = fileURLToPath(new URL('../../src/main/devserver.js', import.meta.url));

export default async function globalSetup() {
  const child = spawn(process.execPath, [DEVSERVER, '--temp-home'], {
    env: { ...process.env, SHIPKIT_MOCK: '1', SHIPKIT_MOCK_DELAY_MS: '50', PORT: process.env.SHIPKIT_E2E_PORT || '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const url = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`dev server did not start:\n${out}`)), 15_000);
    child.stdout.on('data', (b) => {
      out += b;
      const m = out.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[a-f0-9]+/);
      if (m) { clearTimeout(timer); resolve(m[0]); }
    });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`dev server exited (${code}):\n${out}`)); });
  });
  process.env.SHIPKIT_E2E_URL = url;
  return async () => { child.kill('SIGTERM'); };
}
