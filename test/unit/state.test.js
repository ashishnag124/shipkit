import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { rmSync, writeFileSync, statSync, readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { withTempHome } from './home.js';

const { home, lib } = await withTempHome();
const state = await import('../../src/main/core/state.js');
const STATE_CLI = fileURLToPath(new URL('../../resources/scripts/state.mjs', import.meta.url));

beforeEach(() => rmSync(lib.STATE, { force: true }));

test('missing or unreadable state reads as {version: 1}', () => {
  assert.deepEqual(lib.readState(), { version: 1 });
  mkdirSync(lib.CFG, { recursive: true });
  writeFileSync(lib.STATE, '{not json');
  assert.deepEqual(lib.readState(), { version: 1 });
});

test('patchState deep-merges objects, replaces arrays and scalars, drops unknown keys', () => {
  lib.patchState({ name: 'Linda', plans: { data: 'cloudflare', tools: ['codex', 'cursor'] }, bogus: 1 });
  const s = lib.patchState({ plans: { ios: 'now', tools: ['gemini'] }, name: 'Lin' });
  assert.equal(s.name, 'Lin');
  assert.deepEqual(s.plans, { data: 'cloudflare', ios: 'now', tools: ['gemini'] });
  assert.equal('bogus' in s, false);
  assert.equal(s.version, 1);
  assert.match(s.updated, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual(lib.readState(), s);
  assert.equal(statSync(lib.STATE).mode & 0o777, 0o600);
  assert.equal(statSync(lib.CFG).mode & 0o777, 0o700);
});

test('patchState (CLI path) still accepts verified', () => {
  const s = lib.patchState({ verified: { github: { ok: true, at: 'x' } } });
  assert.equal(s.verified.github.ok, true);
});

test('patchStateFromUi drops verified and keeps the rest', () => {
  lib.recordVerified({ github: false });
  const s = state.patchStateFromUi({ name: 'Ana', verified: { github: { ok: true }, cloudflare: { ok: true } } });
  assert.equal(s.name, 'Ana');
  assert.equal(s.verified.github.ok, false);
  assert.equal('cloudflare' in s.verified, false);
});

test('patchStateFromUi rejects bad shapes without writing', () => {
  for (const bad of [null, undefined, 'x', 1, [], [{ name: 'a' }], new Date(), { bogus: 1 }, { name: 'ok', other: 2 }]) {
    assert.throws(() => state.patchStateFromUi(bad), Error, String(bad));
  }
  assert.throws(() => state.patchStateFromUi({ notes: ['x'.repeat(lib.UI_PATCH_MAX_BYTES)] }), /too large/);
  assert.throws(() => state.patchStateFromUi(JSON.parse('{"plans": {"__proto__": {"polluted": true}}}')), /isn't allowed/);
  assert.throws(() => state.patchStateFromUi({ plans: { constructor: 1 } }), /isn't allowed/);
  assert.equal({}.polluted, undefined);
  assert.deepEqual(lib.readState(), { version: 1 });
});

test('recordVerified stores ok flags with a timestamp', () => {
  const s = state.recordVerified({ github: true, cloudflare: 0 });
  assert.equal(s.verified.github.ok, true);
  assert.equal(s.verified.cloudflare.ok, false);
  assert.match(s.verified.github.at, /^\d{4}-/);
  assert.throws(() => state.recordVerified('github'));
});

test('services() for the plan combinations', () => {
  const cases = [
    [{}, ['prereqs', 'github', 'cloudflare']],
    [{ plans: { data: 'railway' } }, ['prereqs', 'github', 'cloudflare', 'railway']],
    [{ plans: { data: 'cloudflare' } }, ['prereqs', 'github', 'cloudflare']],
    [{ domain: { situation: 'none' } }, ['prereqs', 'github', 'cloudflare']],
    [{ domain: { situation: 'elsewhere-live' } }, ['prereqs', 'github', 'cloudflare', 'domain']],
    [{ plans: { ios: 'later' } }, ['prereqs', 'github', 'cloudflare']],
    [{ plans: { ios: 'now' } }, ['prereqs', 'github', 'cloudflare', 'apple', 'xcode', 'expo']],
    [{ plans: { ios: 'now', iosPath: 'expo' } }, ['prereqs', 'github', 'cloudflare', 'apple', 'xcode', 'expo']],
    [{ plans: { ios: 'now', iosPath: 'native' } }, ['prereqs', 'github', 'cloudflare', 'apple', 'xcode']],
    [{ plans: { data: 'railway', ios: 'now', iosPath: 'native' }, domain: { situation: 'buy' } },
      ['prereqs', 'github', 'cloudflare', 'railway', 'domain', 'apple', 'xcode']],
  ];
  for (const [s, want] of cases) assert.deepEqual(state.services(s), want, JSON.stringify(s));
  lib.patchState({ plans: { data: 'railway' } });
  assert.deepEqual(state.chosenServices(), ['prereqs', 'github', 'cloudflare', 'railway']);
});

test('dnsOnCloudflare per domain situation', () => {
  const on = (domain) => state.dnsOnCloudflare({ domain });
  assert.equal(on({ situation: 'buy' }), true);
  assert.equal(on({ situation: 'cloudflare' }), true);
  assert.equal(on({ situation: 'elsewhere-empty' }), true);
  assert.equal(on({ situation: 'elsewhere-live', dnsPlan: 'cloudflare' }), true);
  assert.equal(on({ situation: 'elsewhere-live', dnsPlan: 'keep' }), false);
  assert.equal(on({ situation: 'none' }), false);
});

test('state.mjs CLI: set, get, services, verify keep working', () => {
  const cli = (...args) => execFileSync(process.execPath, [STATE_CLI, ...args], { env: { ...process.env, HOME: home }, encoding: 'utf8' });
  assert.equal(cli('set', 'plans.data', 'railway'), 'set plans.data\n');
  assert.equal(cli('get', 'plans.data'), 'railway\n');
  assert.equal(cli('services'), 'prereqs github cloudflare railway\n');
  cli('verify', '{"github":true,"railway":false}');
  const s = JSON.parse(readFileSync(lib.STATE, 'utf8'));
  assert.equal(s.verified.github.ok, true);
  assert.equal(s.verified.railway.ok, false);
});
