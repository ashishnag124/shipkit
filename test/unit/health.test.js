// The checkup on reopening: lastCheckedAt is written by main only, what changed since the
// last check, and the offline guard (no checks, state and memory untouched).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withTempHome } from './home.js';

const { home, lib } = await withTempHome();
const { createApi } = await import('../../src/main/api.js');
const { createMock } = await import('../../src/main/core/mock.js');
const { changesSince, internetReachable } = await import('../../src/main/core/finish.js');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
async function finish(api) {
  await api.call('finish.run');
  for (let i = 0; i < 500 && (await api.call('job.get', { key: 'finish' })).state === 'running'; i++) await tick();
  return api.call('finish.result');
}
const memory = () => readFileSync(join(home, '.claude', 'CLAUDE.md'), 'utf8');

test('lastCheckedAt: the UI cannot set it; a finished "Check everything and save" does', async () => {
  const api = createApi({ mock: createMock({ scenario: 'happy', delayMs: 1 }) });
  const v = await api.call('state.patch', { patch: { plans: { data: 'none', ios: 'no' }, lastCheckedAt: '2020-01-01T00:00:00.000Z' } });
  assert.equal(v.state.lastCheckedAt, undefined);
  assert.equal(lib.readState().lastCheckedAt, undefined);
  assert.throws(() => lib.patchStateFromUi({ lastCheckedAt: 'x', bogus: 1 }), /Unknown setting "bogus"/);

  const before = Date.now();
  const first = await finish(api);
  assert.equal(first.previousCheckedAt, null);
  const at = lib.readState().lastCheckedAt;
  assert.ok(Date.parse(at) >= before - 1000 && Date.parse(at) <= Date.now());

  const second = await finish(api);
  assert.equal(second.previousCheckedAt, at);
});

test('changesSince: connected before and not now is "stopped" unless only waiting; failing before and passing now is "now working"', () => {
  const ok = { ok: true, at: 'x' }, no = { ok: false, at: 'x' };
  const before = { github: ok, cloudflare: ok, apple: no, expo: ok, railway: ok, domain: no };
  const list = ['github', 'cloudflare', 'apple', 'expo', 'domain', 'xcode'];
  assert.deepEqual(changesSince(before, list, ['cloudflare', 'apple'], ['expo', 'domain']), { stopped: ['github'], nowWorking: ['apple'] });
  // railway was connected but isn't chosen any more: not "stopped". Nothing recorded: no change.
  assert.deepEqual(changesSince({}, list, [], []), { stopped: [], nowWorking: [] });
  assert.deepEqual(changesSince(undefined, list, ['github'], []), { stopped: [], nowWorking: [] });
});

test('returning: the expired GitHub login shows as stopped since last time, with the date of the last check', async () => {
  const mock = createMock({ scenario: 'returning', delayMs: 1 });
  const api = createApi({ mock });
  const seeded = lib.readState().lastCheckedAt;
  assert.ok(Date.now() - Date.parse(seeded) > 13 * 86400e3);
  const r = await finish(api);
  assert.equal(r.previousCheckedAt, seeded);
  assert.deepEqual(r.stopped, ['github']);
  assert.deepEqual(r.nowWorking, []);
  assert.ok(r.notYet.includes('github'));
  assert.equal(lib.readState().status.github, 'recheck');

  // Reconnected: the next check shows GitHub working again, and nothing stopped.
  mock.world().loggedIn.add('github');
  const again = await finish(api);
  assert.deepEqual(again.stopped, []);
  assert.deepEqual(again.nowWorking, ['github']);
});

test('offline: finish.run runs no check and leaves state and Claude\'s memory exactly as they were', async () => {
  const mock = createMock({ scenario: 'returning-offline', delayMs: 1 });
  let checks = 0;
  const run = mock.edges.runChecks;
  mock.edges.runChecks = async (...a) => { checks++; return run(...a); };
  const api = createApi({ mock });
  const state = JSON.stringify(lib.readState());
  const md = memory();
  assert.match(md, /ai-builder:start/);
  assert.deepEqual(await api.call('finish.run'), { offline: true });
  assert.deepEqual(await api.call('finish.run'), { offline: true });
  assert.equal(checks, 0);
  assert.equal(JSON.stringify(lib.readState()), state);
  assert.equal(memory(), md);
  assert.equal((await api.call('job.get', { key: 'finish' })).state, 'none');
  assert.equal(await api.call('finish.result'), null);

  // Back online: the checks run.
  mock.world().offline = false;
  const r = await finish(api);
  assert.ok(checks > 0);
  assert.deepEqual(r.stopped, ['github']);
});

test('internetReachable: a lookup that answers is "online"', async () => {
  assert.equal(await internetReachable({ host: 'localhost' }), true);
});
