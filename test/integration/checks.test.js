import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { macStatus, parseCheckOutput, parseMacStatus, runChecks, validateServices } from '../../src/main/core/checks.js';
import { cleanup, makeHome, stub, testEnv, verified } from './helpers.js';

let home;
beforeEach(() => { home = makeHome(); });
afterEach(() => cleanup(home));

test('validateServices accepts known names and "all" alone', () => {
  assert.deepEqual(validateServices([]), []);
  assert.deepEqual(validateServices(['all']), []);
  assert.deepEqual(validateServices(['github', 'xcode', 'github']), ['github', 'xcode']);
});

test('validateServices rejects everything else', () => {
  for (const bad of [['all', 'github'], ['--record'], ['github;rm -rf ~'], ['../x'], ['GitHub'], [''], [1], 'github', null, undefined]) {
    assert.throws(() => validateServices(bad), undefined, JSON.stringify(bad));
  }
});

test('runChecks rejects bad names before running anything', async () => {
  await assert.rejects(runChecks({ services: ['github', '$(id)'] }), RangeError);
});

test('parseCheckOutput groups lines and applies the pass rule', () => {
  const out = [
    '', '== github', '✅ GitHub: logged in as a', '❌ GH_TOKEN is set',
    '', '== cloudflare', '✅ Cloudflare: logged in',
    '', '== railway', '⚪ Railway tool not installed yet',
    '', '2 item(s) need fixing (❌).',
  ].join('\n');
  assert.deepEqual(parseCheckOutput(out), {
    github: { pass: false, lines: [{ status: 'ok', text: 'GitHub: logged in as a' }, { status: 'bad', text: 'GH_TOKEN is set' }] },
    cloudflare: { pass: true, lines: [{ status: 'ok', text: 'Cloudflare: logged in' }] },
    railway: { pass: false, lines: [{ status: 'skip', text: 'Railway tool not installed yet' }] },
  });
});

test('runChecks runs the real script and returns per-service results', async () => {
  stub(home, 'wrangler', 'echo "You are not authenticated. Please run wrangler login."');
  const r = await runChecks({ services: ['github', 'cloudflare'], env: testEnv(home) });
  assert.equal(r.code, 1);
  assert.equal(r.timedOut, false);
  assert.equal(r.services.github.pass, true);
  assert.deepEqual(r.services.cloudflare, { pass: false, lines: [{ status: 'bad', text: 'Cloudflare: not connected yet — click Connect Cloudflare' }] });
});

test('runChecks with record saves results', async () => {
  const r = await runChecks({ services: ['github'], record: true, env: testEnv(home) });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(verified(home).github.ok, true);
});

test('parseMacStatus reads "<id> <state> <detail>" lines', () => {
  const out = 'clt ok /Library/Developer/CommandLineTools\nhomebrew missing arm64\nuv missing \nxcode not-selected installed; choose it\n';
  assert.deepEqual(parseMacStatus(out), { clt: 'ok', homebrew: 'missing', uv: 'missing', xcode: 'not-selected' });
});

test('macStatus parses mac_setup.sh status into the expected keys', async () => {
  const s = await macStatus({ env: testEnv(home) });
  const keys = ['clt', 'homebrew', 'git', 'gh', 'node', 'python3', 'uv', 'jq', 'wrangler', 'watchman', 'pod', 'eas', 'railway', 'xcode', 'claude', 'shellenv'];
  assert.deepEqual(Object.keys(s).sort(), [...keys].sort());
  for (const k of ['clt', 'git', 'gh', 'node', 'python3', 'uv', 'jq', 'wrangler', 'watchman', 'pod', 'eas', 'railway']) assert.equal(s[k], 'ok', k);
  // Real Homebrew and /Applications/Xcode.app on this Mac decide these two.
  assert.ok(['ok', 'missing'].includes(s.homebrew));
  assert.ok(['ok', 'missing', 'not-selected'].includes(s.xcode));
});

test('macStatus does not count ShipKit\'s own Electron as installed Node', async () => {
  stub(home, 'node', `case "$*" in *electron*) echo 45.6.1;; *) exec "${process.execPath}" "$@";; esac`);
  const s = await macStatus({ env: testEnv(home) });
  assert.equal(s.node, 'missing');
});
