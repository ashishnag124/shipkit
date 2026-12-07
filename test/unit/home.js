// Every unit test runs against a fresh temporary HOME, set before the code under
// test is imported (lib.mjs computes its paths at import time).
import { mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';

export async function withTempHome() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'shipkit-unit-')));
  process.env.HOME = home;
  after(() => rmSync(home, { recursive: true, force: true }));
  const lib = await import('../../resources/scripts/lib.mjs');
  if (lib.HOME !== home) throw new Error('lib.mjs was imported before HOME was set; refusing to run against the real home folder');
  return { home, lib };
}
