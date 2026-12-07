import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { rmSync, writeFileSync, readFileSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { withTempHome } from './home.js';
import { SECRET_VECTORS } from '../fixtures/secret-vectors.js';

const { home, lib } = await withTempHome();
const secrets = await import('../../src/main/core/secrets.js');

beforeEach(() => rmSync(lib.SECRETS, { force: true }));

const readLines = () => readFileSync(lib.SECRETS, 'utf8').split('\n').filter(Boolean);

for (const v of SECRET_VECTORS) {
  test(`secret vector: ${v.why}`, () => {
    if (v.error) {
      assert.throws(() => lib.cleanSecret(v.name, v.input), (e) => {
        const inner = v.input.trim();
        assert.ok(inner.length < 3 || !e.message.includes(inner), 'error message must not echo the value');
        return true;
      });
      assert.throws(() => secrets.setSecret(v.name, v.input));
      assert.equal(existsSync(lib.SECRETS), false);
    } else {
      assert.equal(lib.cleanSecret(v.name, v.input), v.out);
      assert.deepEqual(secrets.setSecret(v.name, v.input), { name: v.name, length: [...v.out].length });
      assert.deepEqual(readLines(), [`${v.name}='${v.out}'`]);
    }
  });
}

test('cleanSecret matches set_secret.sh on multi-line pastes and leftover quotes', () => {
  // set_secret.sh trims each line and joins them; strips one of each quote kind per end, in order.
  assert.equal(lib.cleanSecret('RESEND_API_KEY', '  abc\n  def  \n'), 'abcdef');
  assert.equal(lib.cleanSecret('RESEND_API_KEY', 'ab\rcd'), 'abcd');
  assert.equal(lib.cleanSecret('RESEND_API_KEY', '"“abc”"'), 'abc');
  assert.equal(lib.cleanSecret('RESEND_API_KEY', 'OTHER=abc'), 'OTHER=abc');
  assert.throws(() => lib.cleanSecret('RESEND_API_KEY', 'a\tb'), /space in the middle/);
  // Unicode spaces count as spaces, as in bash/sed under a UTF-8 locale.
  assert.equal(lib.cleanSecret('RESEND_API_KEY', '\u00a0abc\u3000'), 'abc');
  assert.throws(() => lib.cleanSecret('RESEND_API_KEY', 'a\u00a0b'), /space in the middle/);
  assert.throws(() => lib.cleanSecret('bad name', 'abc'), /valid secret name/);
  assert.throws(() => lib.cleanSecret('RESEND_API_KEY', undefined), { message: lib.EMPTY_SECRET });
});

test('an empty value gets the app wording, not set_secret.sh\'s --clipboard hint', () => {
  assert.equal(lib.EMPTY_SECRET, 'Nothing to save yet — copy the token from the website, then paste it here.');
  for (const v of ['', '  \n', '""']) assert.throws(() => lib.cleanSecret('RESEND_API_KEY', v), { message: lib.EMPTY_SECRET });
});

test('setSecret only accepts known names and returns no value', () => {
  for (const name of ['GH_TOKEN', 'PATH', 'resend_api_key', '', undefined, '__proto__']) {
    assert.throws(() => secrets.setSecret(name, 'abcdefgh123'), /doesn't save/);
  }
  const r = secrets.setSecret('ANTHROPIC_API_KEY', 'sk-ant-abcdefghijklmnop');
  assert.deepEqual(Object.keys(r).sort(), ['length', 'name']);
  assert.equal(JSON.stringify(r).includes('sk-ant'), false);
});

test('setSecret: dir 700, file 600, replaces only that name, keeps other lines', () => {
  mkdirSync(lib.CFG, { recursive: true, mode: 0o755 });
  writeFileSync(lib.SECRETS, "# my note\nRESEND_API_KEY='old1234567'\nRESEND_API_KEY_OLD='keep'\nASC_KEY_ID='ABC123'", { mode: 0o644 });
  secrets.setSecret('RESEND_API_KEY', 'new1234567');
  secrets.setSecret('CLOUDFLARE_DNS_API_TOKEN', 'cf_token_value_1');
  secrets.setSecret('RESEND_API_KEY', 'newer123456');
  assert.deepEqual(readLines(), [
    '# my note', "RESEND_API_KEY_OLD='keep'", "ASC_KEY_ID='ABC123'",
    "CLOUDFLARE_DNS_API_TOKEN='cf_token_value_1'", "RESEND_API_KEY='newer123456'",
  ]);
  assert.equal(statSync(lib.SECRETS).mode & 0o777, 0o600);
  assert.equal(statSync(lib.CFG).mode & 0o777, 0o700);
});

test('secrets.env is parsed as text, never executed', () => {
  const marker = join(home, 'pwned');
  mkdirSync(lib.CFG, { recursive: true });
  writeFileSync(lib.SECRETS, [
    `EVIL=$(touch ${marker})`,
    `TICK=\`touch ${marker}\``,
    `touch ${marker}`,
    `export X=$(touch ${marker})`,
    "EMPTY=''",
    "RESEND_API_KEY='re_abcdefghijklmnopqrstuvwxyz'",
  ].join('\n') + '\n');
  assert.deepEqual(secrets.secretPresence(), { EVIL: true, TICK: true, RESEND_API_KEY: true });
  secrets.redact(`touch ${marker}`);
  lib.renderProfile({});
  secrets.setSecret('ASC_KEY_ID', 'ABCDEF1234');
  assert.equal(existsSync(marker), false);
  assert.ok(readFileSync(lib.SECRETS, 'utf8').includes(`EVIL=$(touch ${marker})`));
});

test('redact masks token-like strings', () => {
  const samples = [
    'ghp_' + 'a1B2'.repeat(9),
    'gho_' + 'Z'.repeat(36),
    'github_pat_11ABCDEFG0_' + 'x'.repeat(40),
    'sk-ant-api03-' + 'Ab_-'.repeat(10),
    'sk_live_' + '9'.repeat(24),
    'rk_live_' + 'q'.repeat(24),
    're_' + 'AbCd1234_'.repeat(4),
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    'AKIAABCDEFGHIJKLMNOP',
  ];
  for (const s of samples) {
    const out = secrets.redact(`before ${s} after`);
    assert.equal(out, `before ${lib.HIDDEN} after`, s);
  }
  const pem = '-----BEGIN PRIVATE KEY-----\nMIGTAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBHkwdwIBAQQg\n-----END PRIVATE KEY-----';
  assert.equal(secrets.redact(`key:\n${pem}\ndone`), `key:\n${lib.HIDDEN}\ndone`);
  assert.equal(secrets.redact('x -----BEGIN EC PRIVATE KEY-----\nMIGT trailing'), `x ${lib.HIDDEN}`);
});

test('redact masks exact stored values of 8+ characters only', () => {
  secrets.setSecret('CLOUDFLARE_DNS_API_TOKEN', 'Zq9xLm2PwR7tYv4KcN8bHj3D');
  secrets.setSecret('ASC_KEY_ID', 'K3Y1D4BCDE');
  secrets.setSecret('EXPO_APPLE_TEAM_TYPE', 'SHORT');
  const out = secrets.redact('tok=Zq9xLm2PwR7tYv4KcN8bHj3D id=K3Y1D4BCDE type=SHORT');
  assert.equal(out, `tok=${lib.HIDDEN} id=${lib.HIDDEN} type=SHORT`);
});

test('redact leaves ordinary output alone and never throws', () => {
  const plain = '✓ Logged in to github.com account linda (keyring)\nInstalling Python… 4 of 9\nre_try later; eyJ alone; sk-ant- short';
  assert.equal(secrets.redact(plain), plain);
  assert.equal(secrets.redact(undefined), '');
  assert.equal(secrets.redact(null), '');
  assert.equal(secrets.redact(42), '42');
  assert.equal(secrets.redact(Buffer.from('ghp_' + 'a'.repeat(30))), lib.HIDDEN);
  const evil = { toString() { throw new Error('boom'); } };
  assert.doesNotThrow(() => secrets.redact(evil));
  assert.equal(secrets.redact(evil).includes('boom'), false);
});
