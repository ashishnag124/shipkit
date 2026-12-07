import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync, writeFileSync, statSync, mkdirSync, symlinkSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTempHome } from './home.js';

const { home, lib } = await withTempHome();
const { installScripts } = await import('../../src/main/core/install.js');
const SRC = fileURLToPath(new URL('../../resources/scripts/', import.meta.url));

test('copies the bundled scripts to ~/.config/ai-builder/bin with owner-only modes', () => {
  mkdirSync(lib.BIN, { recursive: true, mode: 0o755 });
  writeFileSync(join(lib.BIN, 'check_setup.sh'), 'old copy', { mode: 0o755 });
  writeFileSync(join(lib.BIN, 'open_setup.sh'), 'legacy, not ours to delete');
  writeFileSync(join(lib.CFG, 'state.json'), '{"version":1}');
  const outside = join(home, 'outside.txt');
  writeFileSync(outside, 'untouched');
  symlinkSync(outside, join(lib.BIN, 'lib.mjs'));

  const installed = installScripts();
  const expected = readdirSync(SRC).filter((f) => !f.startsWith('.')).sort();
  assert.deepEqual(installed.sort(), expected);
  assert.ok(expected.includes('check_setup.sh') && expected.includes('lib.mjs'));

  assert.equal(statSync(lib.BIN).mode & 0o777, 0o700);
  for (const f of expected) {
    const p = join(lib.BIN, f);
    assert.equal(lstatSync(p).isFile(), true, f);
    assert.equal(readFileSync(p, 'utf8'), readFileSync(join(SRC, f), 'utf8'), f);
    assert.equal(statSync(p).mode & 0o777, f.endsWith('.sh') ? 0o700 : 0o600, f);
  }
  assert.equal(readFileSync(outside, 'utf8'), 'untouched');
  assert.equal(readFileSync(join(lib.BIN, 'open_setup.sh'), 'utf8'), 'legacy, not ours to delete');
  assert.equal(readFileSync(join(lib.CFG, 'state.json'), 'utf8'), '{"version":1}');
  assert.deepEqual(readdirSync(lib.BIN).filter((f) => f.endsWith('.tmp')), []);
});

test('accepts explicit from/to', () => {
  const from = join(home, 'src');
  const to = join(home, 'dest', 'bin');
  mkdirSync(from);
  writeFileSync(join(from, 'a.sh'), 'echo a');
  writeFileSync(join(from, 'b.mjs'), 'x');
  writeFileSync(join(from, '.DS_Store'), 'junk');
  mkdirSync(join(from, 'sub'));
  assert.deepEqual(installScripts({ from, to }).sort(), ['a.sh', 'b.mjs']);
  assert.deepEqual(readdirSync(to).sort(), ['a.sh', 'b.mjs']);
});

test('installSkill copies the thin skill to ~/.claude/skills/shipkit/SKILL.md inside HOME', async () => {
  const { installSkill } = await import('../../src/main/core/install.js');
  const from = fileURLToPath(new URL('../../resources/claude/SKILL.md', import.meta.url));
  const to = installSkill({ from });
  assert.equal(to, join(home, '.claude', 'skills', 'shipkit', 'SKILL.md'));
  assert.equal(readFileSync(to, 'utf8'), readFileSync(from, 'utf8'));
  assert.deepEqual(readdirSync(join(home, '.claude', 'skills', 'shipkit')), ['SKILL.md']);
});
