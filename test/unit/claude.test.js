import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { rmSync, writeFileSync, readFileSync, existsSync, mkdirSync, lstatSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { withTempHome } from './home.js';

const { home } = await withTempHome();
const { mergeAllowRules, READONLY_RULES, claudeAppStatus } = await import('../../src/main/core/claude.js');

const dir = join(home, '.claude');
const settings = join(dir, 'settings.json');
const read = () => JSON.parse(readFileSync(settings, 'utf8'));

beforeEach(() => { rmSync(dir, { recursive: true, force: true }); rmSync(join(home, 'dotfiles'), { recursive: true, force: true }); });

test('default rules are a small list of Bash(...) rules', () => {
  assert.ok(READONLY_RULES.length > 0 && READONLY_RULES.length < 12);
  for (const r of READONLY_RULES) assert.match(r, /^Bash\(.+\)$/);
  assert.ok(READONLY_RULES.includes('Bash(bash ~/.config/ai-builder/bin/check_setup.sh:*)'));
});

test('creates settings.json when missing', () => {
  const r = mergeAllowRules(settings);
  assert.deepEqual(r.added, READONLY_RULES);
  assert.deepEqual(read(), { permissions: { allow: READONLY_RULES } });
  assert.equal(existsSync(settings + '.bak'), false);
});

test('merges without removing, reordering or duplicating; other keys untouched; .bak first', () => {
  mkdirSync(dir);
  const before = { model: 'opus', permissions: { allow: ['Bash(ls:*)', 'Bash(gh auth status:*)'], deny: ['Bash(rm:*)'], defaultMode: 'default' }, hooks: { x: [1] } };
  const beforeText = JSON.stringify(before);
  writeFileSync(settings, beforeText);
  const r = mergeAllowRules(settings, ['Bash(gh auth status:*)', 'Bash(a:*)', 'Bash(a:*)', 'Bash(b:*)']);
  assert.deepEqual(r.added, ['Bash(a:*)', 'Bash(b:*)']);
  assert.deepEqual(read(), { ...before, permissions: { ...before.permissions, allow: ['Bash(ls:*)', 'Bash(gh auth status:*)', 'Bash(a:*)', 'Bash(b:*)'] } });
  assert.equal(readFileSync(settings + '.bak', 'utf8'), beforeText);

  const after = readFileSync(settings, 'utf8');
  assert.deepEqual(mergeAllowRules(settings, ['Bash(a:*)']).added, []);
  assert.equal(readFileSync(settings, 'utf8'), after);
});

test('refuses invalid JSON or wrong shapes and leaves the file untouched', () => {
  mkdirSync(dir);
  for (const text of ['{"permissions": {', '', '[]', '"x"', '{"permissions": []}', '{"permissions": {"allow": "Bash(x)"}}']) {
    writeFileSync(settings, text);
    assert.throws(() => mergeAllowRules(settings), Error, JSON.stringify(text));
    assert.equal(readFileSync(settings, 'utf8'), text);
    assert.equal(existsSync(settings + '.bak'), false);
  }
});

test('rejects bad rule lists', () => {
  for (const bad of [null, 'Bash(x)', [''], [1], ['  ']]) assert.throws(() => mergeAllowRules(settings, bad));
  assert.equal(existsSync(settings), false);
});

test('a symlinked settings.json stays a symlink', () => {
  mkdirSync(dir);
  mkdirSync(join(home, 'dotfiles'));
  const real = join(home, 'dotfiles', 'settings.json');
  writeFileSync(real, '{"theme":"dark"}');
  symlinkSync(real, settings);
  mergeAllowRules(settings, ['Bash(a:*)']);
  assert.equal(lstatSync(settings).isSymbolicLink(), true);
  assert.deepEqual(JSON.parse(readFileSync(real, 'utf8')), { theme: 'dark', permissions: { allow: ['Bash(a:*)'] } });
});

test('claudeAppStatus: app in /Applications or ~/Applications, cli only as an executable on the child PATH', () => {
  const sys = join(home, 'sys-apps');
  const bin = join(home, 'some-bin');
  mkdirSync(sys, { recursive: true });
  mkdirSync(bin, { recursive: true });
  const env = { HOME: home, PATH: bin };
  const st = () => claudeAppStatus({ env, systemApps: sys });
  try {
    assert.deepEqual(st(), { app: false, cli: false });
    mkdirSync(join(sys, 'Claude.app'));
    assert.equal(st().app, true);
    rmSync(join(sys, 'Claude.app'), { recursive: true });
    mkdirSync(join(home, 'Applications', 'Claude.app'), { recursive: true });
    assert.equal(st().app, true);
    writeFileSync(join(bin, 'claude'), '#!/bin/sh\n', { mode: 0o644 });
    assert.equal(st().cli, false, 'not executable');
    rmSync(join(bin, 'claude'));
    writeFileSync(join(bin, 'claude'), '#!/bin/sh\n', { mode: 0o755 });
    assert.equal(st().cli, true);
    rmSync(join(bin, 'claude'));
    // ~/.local/bin (where Anthropic's installer puts it) is on the child PATH even if PATH lacks it.
    mkdirSync(join(home, '.local', 'bin'), { recursive: true });
    writeFileSync(join(home, '.local', 'bin', 'claude'), '#!/bin/sh\n', { mode: 0o755 });
    assert.equal(st().cli, true);
  } finally {
    for (const d of [sys, bin, join(home, 'Applications'), join(home, '.local')]) rmSync(d, { recursive: true, force: true });
  }
});
