import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { SECRET_VECTORS } from '../fixtures/secret-vectors.js';
import { bash, cleanup, makeHome } from './helpers.js';

let home;
beforeEach(() => { home = makeHome(); });
afterEach(() => cleanup(home));

const file = () => join(home, '.config', 'ai-builder', 'secrets.env');

// Values as stored: NAME='value' per line.
function stored() {
  const out = {};
  for (const line of readFileSync(file(), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z][A-Z0-9_]*)='(.*)'$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

for (const v of SECRET_VECTORS) {
  test(`set_secret.sh: ${v.why}`, () => {
    const r = bash(home, 'set_secret.sh', [v.name], { input: v.input });
    const output = r.stdout + r.stderr;
    if (v.error) {
      assert.notEqual(r.code, 0, output);
      assert.equal(existsSync(file()), false);
      const shown = v.input.trim();
      if (shown.length >= 3) assert.ok(!output.includes(shown), 'value appeared in output');
      return;
    }
    assert.equal(r.code, 0, output);
    assert.deepEqual(stored(), { [v.name]: v.out });
    assert.ok(!output.includes(v.out), 'value appeared in output');
    assert.equal(statSync(file()).mode & 0o777, 0o600);
    assert.equal(statSync(join(home, '.config', 'ai-builder')).mode & 0o777, 0o700);
    assert.equal(existsSync(join(home, 'pwned')), false);
  });
}

test('set_secret.sh: replacing a name keeps the other names', () => {
  for (const [name, value] of [['RESEND_API_KEY', 'first1'], ['ANTHROPIC_API_KEY', 'other2'], ['RESEND_API_KEY', 'second3']]) {
    assert.equal(bash(home, 'set_secret.sh', [name], { input: value }).code, 0);
  }
  assert.deepEqual(stored(), { ANTHROPIC_API_KEY: 'other2', RESEND_API_KEY: 'second3' });
  assert.equal(readFileSync(file(), 'utf8').match(/^RESEND_API_KEY=/gm).length, 1);
  assert.equal(statSync(file()).mode & 0o777, 0o600);
});

test('set_secret.sh: a refused value leaves the existing file untouched', () => {
  assert.equal(bash(home, 'set_secret.sh', ['RESEND_API_KEY'], { input: 'good1' }).code, 0);
  assert.notEqual(bash(home, 'set_secret.sh', ['RESEND_API_KEY'], { input: 'bad value' }).code, 0);
  assert.deepEqual(stored(), { RESEND_API_KEY: 'good1' });
});

test('set_secret.sh: rejects a bad name', () => {
  const r = bash(home, 'set_secret.sh', ['bad-name'], { input: 'x' });
  assert.equal(r.code, 2);
  assert.equal(existsSync(file()), false);
});
