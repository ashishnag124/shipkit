import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { bash, cleanup, makeHome, stateSet, stub, verified } from './helpers.js';

let home;
beforeEach(() => { home = makeHome(); });
afterEach(() => cleanup(home));

test('--record marks services that pass', () => {
  const r = bash(home, 'check_setup.sh', ['--record', 'github', 'cloudflare']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const v = verified(home);
  assert.equal(v.github.ok, true);
  assert.equal(v.cloudflare.ok, true);
  assert.deepEqual(Object.keys(v).sort(), ['cloudflare', 'github']);
});

test('--record marks a failing login as ok:false', () => {
  stub(home, 'gh', 'exit 1');
  const r = bash(home, 'check_setup.sh', ['--record', 'github', 'cloudflare']);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /❌ GitHub: not connected yet/);
  const v = verified(home);
  assert.equal(v.github.ok, false);
  assert.equal(v.cloudflare.ok, true);
});

test('a ✅ does not outweigh a ❌ in the same service', () => {
  const r = bash(home, 'check_setup.sh', ['--record', 'github'], { env: { GH_TOKEN: 'x' } });
  assert.match(r.stdout, /✅ GitHub: logged in as octo-test/);
  assert.match(r.stdout, /❌ GH_TOKEN is set/);
  assert.equal(verified(home).github.ok, false);
});

test('a service with only ⚪ lines and no ✅ does not pass', () => {
  stub(home, 'railway', 'exit 1');
  stateSet(home, 'plans', { data: 'railway' });
  bash(home, 'check_setup.sh', ['--record', 'railway']);
  assert.equal(verified(home).railway.ok, false);
});

test('running all records chosen services only, never unchosen ones as failures', () => {
  stub(home, 'railway', 'exit 1');
  stub(home, 'eas', 'echo "Not logged in"; exit 1');
  const r = bash(home, 'check_setup.sh', ['--record']);
  assert.match(r.stdout, /⚪ Railway: not connected yet/);
  const v = verified(home);
  for (const s of ['railway', 'domain', 'apple', 'expo', 'xcode', 'memory']) assert.equal(v[s], undefined, s);
  assert.equal(v.github.ok, true);
  assert.equal(v.cloudflare.ok, true);
  assert.ok('prereqs' in v); // depends on this Mac's Homebrew, so only presence is checked
});

test('each service gets its own "== <name>" heading', () => {
  const r = bash(home, 'check_setup.sh', ['github', 'xcode']);
  assert.match(r.stdout, /^== github\n✅ GitHub/m);
  assert.match(r.stdout, /^== xcode\n✅ Xcode 99\.0/m);
});

test('never prints secret values and never executes secrets.env', () => {
  const secrets = {
    CLOUDFLARE_DNS_API_TOKEN: 'cfFAKEtok3nAAAAbbbbCCCCddddEEEEffff1234',
    RESEND_API_KEY: 're_FAKEtok3n_9f8e7d6c5b4a',
    ANTHROPIC_API_KEY: 'sk-ant-FAKE-0000aaaa1111bbbb2222',
    ASC_KEY_ID: 'FAKEKEY9Z8',
    ASC_ISSUER_ID: '00000000-fake-4000-8000-000000000000',
    ASC_KEY_PATH: join(home, 'nope', 'key.p8'),
  };
  const pwned = [join(home, 'pwned1'), join(home, 'pwned2'), join(home, 'pwned3'), join(home, 'pwned4')];
  const lines = Object.entries(secrets).map(([k, v]) => `${k}='${v}'`);
  lines.push(
    `EVIL_ONE=$(touch ${pwned[0]})`,
    `EVIL_TWO=\`touch ${pwned[1]}\``,
    `$(touch ${pwned[2]})`,
    `export EVIL_THREE="$(touch ${pwned[3]})"`,
  );
  const cfg = join(home, '.config', 'ai-builder');
  mkdirSync(cfg, { recursive: true, mode: 0o700 });
  writeFileSync(join(cfg, 'secrets.env'), lines.join('\n') + '\n', { mode: 0o600 });
  stateSet(home, 'domain', { name: 'example.test', situation: 'cloudflare' });
  stateSet(home, 'plans', { ios: 'now', data: 'railway' });

  const r = bash(home, 'check_setup.sh', ['--record']);
  const out = r.stdout + r.stderr;
  assert.match(out, /Cloudflare DNS token: active/); // the token was read and used
  assert.match(out, /App Store Connect/);
  for (const [k, v] of Object.entries(secrets)) {
    if (k === 'ASC_KEY_PATH') continue; // a file path, shown on purpose
    assert.ok(!out.includes(v), `${k} value leaked`);
  }
  for (const f of pwned) assert.equal(existsSync(f), false, `${f} was created`);
});

test('--record without a working node fails loudly and records nothing', () => {
  stub(home, 'node', 'exit 127');
  const r = bash(home, 'check_setup.sh', ['--record', 'github']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /❌ Can't record results: Node\.js not found/);
  assert.equal(r.stdout, '');
  assert.equal(existsSync(join(home, '.config', 'ai-builder', 'state.json')), false);
});

test('without node, checking still runs but says it is guessing the choices', () => {
  stub(home, 'node', 'exit 127');
  const r = bash(home, 'check_setup.sh', ['github']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /Node\.js not found: can't read your choices/);
  assert.match(r.stdout, /✅ GitHub: logged in as octo-test/);
});
