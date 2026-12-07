// finish.result details/untouchedDomain/waiting, step ✓ cleared by a failing check,
// and the mock's check wording (R3-4, R3-9, R3-13).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTempHome } from './home.js';

const { lib } = await withTempHome();
const { createApi, STEP_OF_SERVICE } = await import('../../src/main/api.js');
const { createMock } = await import('../../src/main/core/mock.js');
const { waitingOnly } = await import('../../src/main/core/finish.js');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
async function finish(api) {
  await api.call('finish.run');
  for (let i = 0; i < 500 && (await api.call('job.get', { key: 'finish' })).state === 'running'; i++) await tick();
  return api.call('finish.result');
}

test('finish.result: details per service, untouched domain named, waiting services listed', async () => {
  const mock = createMock({ scenario: 'waiting-apple', delayMs: 1 });
  const api = createApi({ mock });
  await api.call('state.patch', { patch: {
    plans: { data: 'none', ios: 'now', iosPath: 'native' },
    domain: { situation: 'elsewhere-live', dnsPlan: 'keep', name: 'example.com' },
  } });
  mock.world().loggedIn.add('github');
  const r = await finish(api);
  assert.equal(r.untouchedDomain, 'example.com');
  assert.ok(r.connected.includes('domain'));
  assert.deepEqual(r.details.github, { ok: true, items: [{ status: 'ok', text: 'GitHub: logged in as octo-test' }] });
  assert.equal(r.details.cloudflare.ok, false);
  assert.deepEqual(r.details.cloudflare.items, [{ status: 'bad', text: 'Cloudflare: not connected yet — click Connect Cloudflare' }]);
  assert.equal(r.details.apple.ok, false);
  assert.deepEqual(r.waiting, ['apple']);
  assert.deepEqual(Object.keys(r.details).sort(), [...r.connected, ...r.notYet].sort());
});

test('finish.result: a domain moving to Cloudflare whose nameservers are not active yet is waiting, with only that item', async () => {
  const mock = createMock({ scenario: 'fail-logins', delayMs: 1 });
  const api = createApi({ mock });
  await api.call('state.patch', { patch: { plans: { data: 'none', ios: 'no' }, domain: { situation: 'cloudflare', name: 'example.com' } } });
  const r = await finish(api);
  assert.equal(r.untouchedDomain, null);
  assert.equal(r.details.domain.items.length, 1);
  assert.match(r.details.domain.items[0].text, /^Domain example\.com: Cloudflare isn't active for it yet — change the nameservers/);
  assert.deepEqual(r.waiting, ['domain']);
});

test('waitingOnly needs every ❌ to be a waiting one', () => {
  const apple = (texts) => ({ ok: false, items: texts.map((text) => ({ status: 'bad', text })) });
  assert.equal(waitingOnly('apple', apple(["App Store Connect: Apple hasn't finished approving your developer account yet"])), true);
  assert.equal(waitingOnly('apple', apple(["Apple hasn't finished approving", 'Key file can be read by others'])), false);
  assert.equal(waitingOnly('apple', { ok: true, items: [] }), false);
  assert.equal(waitingOnly('github', apple(['not approved yet'])), false);
});

test('a failing check takes the owning step from done to pending (check.run and finish.run)', async () => {
  assert.deepEqual(STEP_OF_SERVICE, {
    prereqs: 'mac', github: 'github', cloudflare: 'cloudflare', domain: 'domain', railway: 'railway', apple: 'iphone', expo: 'iphone', xcode: 'iphone',
  });
  const mock = createMock({ scenario: 'happy', delayMs: 1 });
  const api = createApi({ mock });
  await api.call('state.patch', { patch: { plans: { data: 'none', ios: 'no' }, domain: { situation: 'none' }, status: { github: 'done', cloudflare: 'done', mac: 'done', iphone: 'done' } } });
  await api.call('check.run', { service: 'github' });
  assert.equal(lib.readState().status.github, 'pending');
  await api.call('check.run', { service: 'apple' });
  assert.equal(lib.readState().status.iphone, 'pending');
  // a passing check leaves done alone; an unset status stays unset
  mock.world().loggedIn.add('github');
  await api.call('state.patch', { patch: { status: { github: 'done' } } });
  await api.call('check.run', { service: 'github' });
  assert.equal(lib.readState().status.github, 'done');
  await api.call('check.run', { service: 'railway' });
  assert.equal(lib.readState().status.railway, undefined);
  await finish(api);
  assert.equal(lib.readState().status.cloudflare, 'pending');
  assert.equal(lib.readState().status.mac, 'done');
  assert.equal(lib.readState().status.github, 'done');
});

test('apple.setIds validates everything before saving anything', async () => {
  const api = createApi({ mock: createMock({ delayMs: 1 }) });
  const before = lib.secretPresence();
  await assert.rejects(api.call('apple.setIds', { issuerId: '57246542-96fe-1a63-e053-0824d011072a', teamId: 'nope' }), /Team ID is 10 letters/);
  assert.deepEqual(lib.secretPresence(), before);
  assert.equal(lib.secretPresence().ASC_ISSUER_ID, undefined);
  await assert.rejects(api.call('apple.setIds', { issuerId: 'bad', teamId: 'A1B2C3D4E5' }), /Issuer ID looks like/);
  assert.equal(lib.readState().apple?.teamId, undefined);
  const ok = await api.call('apple.setIds', { issuerId: '57246542-96fe-1a63-e053-0824d011072a', teamId: 'a1b2c3d4e5' });
  assert.equal(ok.issuer, true);
  assert.equal(ok.team, true);
  assert.equal(lib.readState().apple.teamId, 'A1B2C3D4E5');
});

test('mock check lines say what to do, and Cloudflare shows the recorded email', async () => {
  const mock = createMock({ scenario: 'fresh-mac', delayMs: 1 });
  await mock.edges.runChecks({ services: [] });
  const api = createApi({ mock });
  await api.call('state.patch', { patch: { plans: { data: 'railway', ios: 'now', iosPath: 'expo' }, domain: { situation: 'cloudflare', name: 'example.com' } } });
  const res = await mock.edges.runChecks({ services: ['prereqs', 'github', 'cloudflare', 'railway', 'domain', 'apple', 'expo', 'xcode'] });
  const bad = Object.values(res.services).flatMap((s) => s.lines).filter((l) => l.status === 'bad');
  assert.ok(bad.length > 8);
  for (const l of bad) {
    assert.match(l.text, / — /, l.text);
    assert.doesNotMatch(l.text, /Terminal/, l.text);
  }
  mock.world().loggedIn.add('cloudflare');
  const cf = await api.call('check.run', { service: 'cloudflare' });
  assert.deepEqual(cf.items, [{ status: 'ok', text: 'Cloudflare: logged in as linda@example.com' }]);
  assert.equal(lib.readState().cloudflare.email, 'linda@example.com');
  // happy domain: nameservers active, then the token and Zone ID are checked
  const d = (await api.call('check.run', { service: 'domain' })).items.map((i) => i.text);
  assert.deepEqual(d, ['Domain example.com: active on Cloudflare', 'Cloudflare DNS token: not saved yet — save it in the Domain step', 'Zone ID: not saved yet — get it in the Domain step']);
});
