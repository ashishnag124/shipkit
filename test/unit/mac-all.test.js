// mac.start { action: 'all' }: one job that runs the whole Mac setup chain (R3-12), in mock mode.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTempHome } from './home.js';

await withTempHome();
const { createApi } = await import('../../src/main/api.js');
const { createMock } = await import('../../src/main/core/mock.js');
const { INTEL_HOMEBREW_REASON, WAITING, homebrewNeedsTerminal, toolIds } = await import('../../src/main/core/mac.js');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const setup = (opts = {}) => {
  const mock = createMock({ scenario: 'fresh-mac', delayMs: 2, ...opts });
  return { mock, api: createApi({ mock, macPollMs: 5 }) };
};
// Poll mac-all until it stops; returns the final view and every view seen.
async function follow(api, limit = 2000) {
  const seen = [];
  let v;
  for (let i = 0; i < limit && (v = await api.call('job.get', { key: 'mac-all' })).state === 'running'; i++) { seen.push(v); await tick(2); }
  return { v, seen };
}

test('fresh Mac: one job installs everything in order, waiting on Apple and Homebrew windows', async () => {
  const { api, mock } = setup();
  await api.call('state.patch', { patch: { plans: { ios: 'no', data: 'none' } } });
  const first = await api.call('mac.start', { action: 'all' });
  assert.equal(first.key, 'mac-all');
  assert.equal(first.state, 'running');
  const { v, seen } = await follow(api);
  assert.equal(v.state, 'done', v.tail);
  assert.equal(v.reason, null);
  assert.equal(v.waitingOn, null);
  const waits = new Set(seen.map((s) => s.waitingOn).filter(Boolean));
  assert.deepEqual([...waits], [WAITING.clt, WAITING.homebrew]);
  assert.match(WAITING.clt, /Install \(not Get Xcode\), then Agree\. Already clicked\? It’s downloading now — this can take 10 minutes or more\.$/);
  const total = 4 + 7;
  assert.deepEqual(v.progress, { done: total, total, label: 'All set' });
  const labels = seen.map((s) => s.progress?.label).filter(Boolean);
  assert.ok(labels.includes('Installing Apple’s developer tools…'));
  assert.ok(labels.includes('Installing Homebrew…'));
  assert.ok(labels.some((l) => /^Installing Python…$/.test(l)), labels.join(' | '));
  assert.ok(labels.includes('Installing Claude Code…'));
  // progress never goes backwards
  const dones = seen.map((s) => s.progress?.done ?? 0);
  for (let i = 1; i < dones.length; i++) assert.ok(dones[i] >= dones[i - 1], dones.join(','));
  for (const id of ['clt', 'homebrew', 'git', 'gh', 'node', 'python3', 'uv', 'jq', 'wrangler', 'claude']) assert.ok(mock.world().installed.has(id), id);
  assert.equal((await api.call('mac.status')).homebrewNeedsTerminal, false);
});

test('mock mac.status: shellenv is not ready before Homebrew, nor before its lines are written', async () => {
  const { api } = setup();
  assert.deepEqual((await api.call('mac.status')).items.shellenv, { state: 'missing', detail: 'needs Homebrew first' });
  await api.call('mac.start', { action: 'homebrew' });
  let st;
  for (let i = 0; i < 500 && (st = (await api.call('mac.status')).items).homebrew.state !== 'ok'; i++) await tick();
  assert.equal(st.shellenv.state, 'missing');
  await api.call('mac.start', { action: 'shellenv' });
  for (let i = 0; i < 500 && (await api.call('job.get', { key: 'mac-shellenv' })).state === 'running'; i++) await tick();
  assert.equal((await api.call('mac.status')).items.shellenv.state, 'ok');
  const happy = setup({ scenario: 'happy' }).api;
  assert.equal((await happy.call('mac.status')).items.shellenv.state, 'ok');
});

test('parts already done are skipped (nothing runs on a ready Mac)', async () => {
  const { api } = setup({ scenario: 'happy' });
  await api.call('mac.start', { action: 'all' });
  const { v, seen } = await follow(api);
  assert.equal(v.state, 'done');
  assert.equal(v.tail, '');
  assert.ok(seen.every((s) => s.waitingOn === null));
});

test('tools follow the saved choices (iPhone and Railway add their tools)', async () => {
  const { api, mock } = setup();
  await api.call('state.patch', { patch: { plans: { ios: 'now', data: 'railway' } } });
  assert.equal(toolIds({ plans: { ios: 'now', data: 'railway' } }).length, 11);
  await api.call('mac.start', { action: 'all' });
  const { v } = await follow(api);
  assert.equal(v.state, 'done', v.tail);
  assert.equal(v.progress.total, 4 + 11);
  for (const id of ['watchman', 'pod', 'eas', 'railway']) assert.ok(mock.world().installed.has(id), id);
  await api.call('state.patch', { patch: { plans: { ios: 'no', data: 'none' } } });
});

test('Intel Mac: stops before Homebrew with a reason, and mac.status says Homebrew needs Terminal', async () => {
  const { api, mock } = setup({ arch: 'x86_64' });
  const st = await api.call('mac.status');
  assert.equal(st.homebrewNeedsTerminal, true);
  assert.equal(st.items.homebrew.detail, 'x86_64');
  await api.call('mac.start', { action: 'all' });
  const { v } = await follow(api);
  assert.equal(v.state, 'failed');
  assert.equal(v.reason, INTEL_HOMEBREW_REASON);
  assert.ok(mock.world().installed.has('clt'));
  assert.ok(!mock.world().installed.has('homebrew'));
  // The single Homebrew job on Intel gives the same reason.
  await api.call('mac.start', { action: 'homebrew' });
  let h;
  for (let i = 0; i < 500 && (h = await api.call('job.get', { key: 'mac-homebrew' })).state === 'running'; i++) await tick();
  assert.equal(h.reason, INTEL_HOMEBREW_REASON);
});

test('homebrewNeedsTerminal only for a missing Homebrew on x86_64', () => {
  assert.equal(homebrewNeedsTerminal({ homebrew: { state: 'missing', detail: 'x86_64' } }), true);
  assert.equal(homebrewNeedsTerminal({ homebrew: { state: 'missing', detail: 'arm64' } }), false);
  assert.equal(homebrewNeedsTerminal({ homebrew: { state: 'ok', detail: '/usr/local/bin/brew' } }), false);
  assert.equal(homebrewNeedsTerminal({}), false);
});

test('cancel stops the chain while it waits for the person, and nothing more runs', async () => {
  const mock = createMock({ scenario: 'fresh-mac', delayMs: 100 }); // Apple's pop-up "finishes" after 400 ms
  const api = createApi({ mock, macPollMs: 5 });
  await api.call('mac.start', { action: 'all' });
  let v;
  for (let i = 0; i < 200 && !(v = await api.call('job.get', { key: 'mac-all' })).waitingOn; i++) await tick();
  assert.equal(v.waitingOn, WAITING.clt);
  v = await api.call('job.cancel', { key: 'mac-all' });
  for (let i = 0; i < 200 && (v = await api.call('job.get', { key: 'mac-all' })).state === 'running'; i++) await tick();
  assert.equal(v.state, 'failed');
  assert.equal(v.reason, 'You stopped this. Click Install everything to start again.');
  assert.equal(v.waitingOn, null);
  const tail = v.tail;
  await tick(700);
  assert.ok(!mock.world().installed.has('homebrew'));
  assert.equal((await api.call('job.get', { key: 'mac-all' })).tail, tail);
});

test('cancel during a running part kills it', async () => {
  const mock = createMock({ scenario: 'happy', delayMs: 50 });
  mock.world().installed.delete('claude');
  const api = createApi({ mock, macPollMs: 5 });
  await api.call('mac.start', { action: 'all' });
  let v;
  for (let i = 0; i < 200 && !/Downloading/.test((v = await api.call('job.get', { key: 'mac-all' })).tail); i++) await tick();
  await api.call('job.cancel', { key: 'mac-all' });
  for (let i = 0; i < 200 && (v = await api.call('job.get', { key: 'mac-all' })).state === 'running'; i++) await tick();
  assert.equal(v.state, 'failed');
  await tick(300);
  assert.ok(!mock.world().installed.has('claude'));
});
