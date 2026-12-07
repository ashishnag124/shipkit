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

test('finish.result: nameservers not active is "not working yet" until the person has pressed Check if it\'s switched, then waiting', async () => {
  const mock = createMock({ scenario: 'fail-logins', delayMs: 1 });
  const api = createApi({ mock });
  await api.call('state.patch', { patch: { plans: { data: 'none', ios: 'no' }, domain: { situation: 'cloudflare', name: 'example.com' } } });
  let r = await finish(api);
  assert.equal(r.untouchedDomain, null);
  assert.equal(r.details.domain.items.length, 1);
  assert.match(r.details.domain.items[0].text, /^Domain example\.com: Cloudflare isn't active for it yet — change the nameservers/);
  assert.equal(r.details.domain.items[0].waiting, undefined);
  assert.ok(!r.waiting.includes('domain'));
  assert.ok(r.notYet.includes('domain'));
  const c = await api.call('check.run', { service: 'domain' });
  assert.equal(c.items[0].waiting, undefined);

  await api.call('state.patch', { patch: { domain: { nsCheckedAt: new Date().toISOString() } } });
  r = await finish(api);
  assert.equal(r.details.domain.items[0].waiting, true);
  assert.deepEqual(r.waiting, ['domain']);
  assert.equal((await api.call('check.run', { service: 'domain' })).items[0].waiting, true);
});

test('waiting-apple: the wait line names whoever is being waited on and is flagged waiting', async () => {
  const mock = createMock({ scenario: 'waiting-apple', delayMs: 1 });
  const api = createApi({ mock });
  for (const [owner, re] of [['me', /Apple hasn't finished approving/], ['other', /the owner hasn't added you to their Apple team yet — nothing for you to do/], ['company', /company's Apple account isn't ready yet/]]) {
    await api.call('state.patch', { patch: { plans: { ios: 'now' }, apple: { owner } } });
    const r = await api.call('check.run', { service: 'apple' });
    assert.equal(r.ok, false);
    assert.equal(r.items.length, 1);
    assert.match(r.items[0].text, re);
    if (owner !== 'me') assert.doesNotMatch(r.items[0].text, /approving your developer account/);
    assert.equal(r.items[0].waiting, true);
  }
  // A real problem is never a wait.
  const happy = createApi({ mock: createMock({ scenario: 'happy', delayMs: 1 }) });
  await happy.call('state.patch', { patch: { plans: { ios: 'now' }, apple: { owner: 'me', approved: true } } });
  assert.equal((await happy.call('check.run', { service: 'apple' })).items[0].waiting, undefined);
});

test('R5-5: after "Not yet" (no key saved) the apple check is a wait in every scenario, like check_setup.sh', async () => {
  const mock = createMock({ scenario: 'happy', delayMs: 1 });
  const api = createApi({ mock });
  await api.call('state.patch', { patch: { plans: { data: 'none', ios: 'now', iosPath: 'native' }, apple: { owner: 'other', invited: false } } });
  const r = await finish(api);
  assert.ok(r.notYet.includes('apple'));
  assert.deepEqual(r.waiting, ['apple']);
  assert.match(r.details.apple.items[0].text, /the owner hasn't added you to their Apple team yet/);
  assert.equal(r.details.apple.items[0].waiting, true);
  // Once he says he's on the team, the missing key is his to do again: not a wait.
  await api.call('state.patch', { patch: { apple: { invited: true } } });
  const c = await api.call('check.run', { service: 'apple' });
  assert.equal(c.items[0].text, 'App Store Connect key: not saved yet — add it in the iPhone step');
  assert.equal(c.items[0].waiting, undefined);
});

test('waitingOnly needs every ❌ to be a waiting one', () => {
  const res = (...items) => ({ ok: false, items });
  const wait = { status: 'bad', text: 'x', waiting: true };
  assert.equal(waitingOnly(res(wait)), true);
  assert.equal(waitingOnly(res(wait, { status: 'bad', text: 'Key file can be read by others' })), false);
  assert.equal(waitingOnly(res(wait, { status: 'ok', text: 'fine' })), true);
  assert.equal(waitingOnly({ ok: true, items: [] }), false);
  assert.equal(waitingOnly(res({ status: 'bad', text: "Apple hasn't finished approving" })), false);
});

test('a failing check takes the owning step from done to recheck, never pending (check.run and finish.run)', async () => {
  assert.deepEqual(STEP_OF_SERVICE, {
    prereqs: 'mac', github: 'github', cloudflare: 'cloudflare', domain: 'domain', railway: 'railway', apple: 'iphone', expo: 'iphone', xcode: 'iphone', email: 'email',
  });
  const mock = createMock({ scenario: 'happy', delayMs: 1 });
  const api = createApi({ mock });
  await api.call('state.patch', { patch: { plans: { data: 'none', ios: 'no' }, domain: { situation: 'none' }, status: { github: 'done', cloudflare: 'done', mac: 'done', iphone: 'done' } } });
  await api.call('check.run', { service: 'github' });
  assert.equal(lib.readState().status.github, 'recheck');
  await api.call('check.run', { service: 'apple' });
  assert.equal(lib.readState().status.iphone, 'recheck');
  // a passing check leaves done alone; an unset status stays unset
  mock.world().loggedIn.add('github');
  await api.call('state.patch', { patch: { status: { github: 'done' } } });
  await api.call('check.run', { service: 'github' });
  assert.equal(lib.readState().status.github, 'done');
  await api.call('check.run', { service: 'railway' });
  assert.equal(lib.readState().status.railway, undefined);
  await finish(api);
  assert.equal(lib.readState().status.cloudflare, 'recheck');
  assert.equal(lib.readState().status.mac, 'done');
  assert.equal(lib.readState().status.github, 'done');
  // The person's own "Finish this later" stays pending; a recheck step is not done, so it stays recheck.
  await api.call('state.patch', { patch: { status: { github: 'pending' } } });
  mock.world().loggedIn.delete('github');
  await api.call('check.run', { service: 'github' });
  assert.equal(lib.readState().status.github, 'pending');
  await api.call('check.run', { service: 'cloudflare' });
  assert.equal(lib.readState().status.cloudflare, 'recheck');
});

test('domain: the registrar\'s own nameservers still there is something to do, not a wait', async () => {
  const mock = createMock({ scenario: 'fail-logins', delayMs: 1 });
  const godaddy = mock.edges.nameservers;
  let lookup = godaddy;
  mock.edges.nameservers = (d) => lookup(d);
  const api = createApi({ mock });
  await api.call('state.patch', { patch: { plans: { data: 'none', ios: 'no' }, domain: { situation: 'cloudflare', name: 'example.com', nsCheckedAt: new Date().toISOString() } } });
  const ns = await api.call('domain.nameservers', { domain: 'example.com' });
  assert.deepEqual(ns, { nameservers: ['ns07.domaincontrol.com', 'ns08.domaincontrol.com'], onCloudflare: false, registrarStill: true, registrar: 'GoDaddy' });
  assert.equal(lib.readState().domain.nsRegistrarStill, true);
  let r = await finish(api);
  assert.equal(r.details.domain.items[0].waiting, undefined);
  assert.ok(!r.waiting.includes('domain'));
  assert.equal((await api.call('check.run', { service: 'domain' })).items[0].waiting, undefined);
  // Once the lookup no longer shows the registrar's defaults, the same line is a wait.
  lookup = async () => ['ns1.example-dns.net', 'ns2.example-dns.net'];
  assert.deepEqual(await api.call('domain.nameservers', { domain: 'example.com' }), {
    nameservers: ['ns1.example-dns.net', 'ns2.example-dns.net'], onCloudflare: false, registrarStill: false, registrar: null,
  });
  assert.equal(lib.readState().domain.nsRegistrarStill, false);
  r = await finish(api);
  assert.deepEqual(r.waiting, ['domain']);
  assert.equal(r.details.domain.items[0].waiting, true);
});

test('<service>.connected: false when a check no longer shows the login, true after a pass or a finished login', async () => {
  const mock = createMock({ scenario: 'happy', delayMs: 1 });
  let checks = mock.edges.runChecks;
  mock.edges.runChecks = (o) => checks(o);
  const api = createApi({ mock });
  await api.call('state.patch', { patch: { plans: { data: 'railway', ios: 'now', iosPath: 'expo' }, github: { username: 'octo-test' } } });
  for (const svc of ['github', 'cloudflare', 'railway', 'expo']) {
    mock.world().loggedIn.add(svc);
    assert.equal((await api.call('check.run', { service: svc })).ok, true, svc);
    assert.equal(lib.readState()[svc].connected, true, svc);
    mock.world().loggedIn.delete(svc);
    assert.equal((await api.call('check.run', { service: svc })).ok, false, svc);
    assert.equal(lib.readState()[svc].connected, false, svc);
  }
  assert.equal(lib.readState().github.username, 'octo-test');
  // Logged in but another item fails (git name/email): still connected.
  checks = async () => ({ services: { github: { pass: false, lines: [
    { status: 'ok', text: 'GitHub: logged in as octo-test' }, { status: 'bad', text: 'Name and email for your work not set yet — click Set it now in the GitHub step' },
  ] } } });
  await api.call('check.run', { service: 'github' });
  assert.equal(lib.readState().github.connected, true);
  // A finished login sets it back (cloudflare-device counts as cloudflare).
  await api.call('login.start', { service: 'cloudflare-device' });
  for (let i = 0; i < 500 && (await api.call('job.get', { key: 'login-cloudflare-device' })).state === 'running'; i++) await tick();
  assert.equal(lib.readState().cloudflare.connected, true);
  // Other services never get the key.
  assert.equal(lib.readState().domain?.connected, undefined);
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
  assert.deepEqual(cf.items, [{ status: 'ok', text: 'Cloudflare: logged in as you@example.com' }]);
  assert.equal(lib.readState().cloudflare.email, 'you@example.com');
  // happy domain: nameservers active, then the token and Zone ID are checked
  const d = (await api.call('check.run', { service: 'domain' })).items.map((i) => i.text);
  assert.deepEqual(d, ['Domain example.com: active on Cloudflare', 'Cloudflare DNS token: not saved yet — save it in the Domain step', "ShipKit hasn't found your domain on Cloudflare yet — open the Domain step and click Look again"]);
});
