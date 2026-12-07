import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { childEnv, ensureNodeShim } from '../../src/main/core/env.js';
import { cleanup, makeHome } from './helpers.js';

let home;
beforeEach(() => { home = makeHome(); });
afterEach(() => cleanup(home));

test('childEnv puts tool folders first and the shim last', () => {
  const env = childEnv({ shimDir: '/shim', base: { HOME: '/h', PATH: '/usr/bin:/bin', KEEP: '1' } });
  assert.equal(env.PATH, '/h/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/shim');
  assert.equal(env.KEEP, '1');
  assert.equal(childEnv({ base: { HOME: '/h', PATH: '' } }).PATH, '/h/.local/bin:/opt/homebrew/bin:/usr/local/bin');
});

test('node shim runs this binary as Node, with ELECTRON_RUN_AS_NODE set', () => {
  const shim = ensureNodeShim(join(home, 'shim'));
  assert.equal(statSync(shim).mode & 0o777, 0o700);
  const r = spawnSync(shim, ['-e', 'console.log(process.env.ELECTRON_RUN_AS_NODE, 6 * 7, process.argv[1])', 'arg one'], { encoding: 'utf8' });
  assert.equal(r.stdout.trim(), '1 42 arg one');
});

test('node shim quotes awkward paths safely', () => {
  const odd = join(home, `it's $(touch pwned) dir`);
  mkdirSync(odd);
  symlinkSync(process.execPath, join(odd, 'node bin'));
  const dir = join(home, 'shim2');
  ensureNodeShim(dir, join(odd, 'node bin'));
  ensureNodeShim(dir, join(odd, 'node bin')); // idempotent
  const env = childEnv({ shimDir: dir, base: { HOME: home, PATH: '/usr/bin:/bin' } });
  const r = spawnSync(join(dir, 'node'), ['-p', '"ok"'], { encoding: 'utf8', cwd: home, env });
  assert.equal(r.stdout.trim(), 'ok');
  assert.equal(spawnSync('/bin/test', ['-e', join(home, 'pwned')]).status, 1);
  assert.ok(env.PATH.endsWith(`:${dir}`));
});
