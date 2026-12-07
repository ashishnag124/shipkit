import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { withTempHome } from './home.js';

const { home, lib } = await withTempHome();
const { createApi, GENERIC_ERROR } = await import('../../src/main/api.js');
const { createMock } = await import('../../src/main/core/mock.js');

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const INVALID = /That request wasn't valid/;
const mockApi = (extra = {}) => {
  const mock = createMock({ scenario: 'happy', delayMs: 1 });
  return { mock, api: createApi({ mock, appVersion: '9.9.9', ...extra }) };
};

// Bad arguments for every method. Every method must appear here.
const BAD = {
  'view.get': [{ x: 1 }, 'str', [1]],
  'state.patch': [{}, { patch: 'x' }, { patch: [] }, { patch: {}, y: 1 }],
  'secret.set': [{ name: 'NOPE', value: 'x' }, { name: 'RESEND_API_KEY' }, { name: 'RESEND_API_KEY', value: 5 }, { name: 'RESEND_API_KEY', value: 'a'.repeat(5000) }],
  'check.run': [{}, { service: 'bad' }, { service: 1 }, { service: 'github', x: 1 }],
  'mac.status': [{ x: 1 }],
  'mac.start': [{}, { action: 'rm' }, { action: 'tools', extra: 1 }, { action: ['tools'] }, { action: 'everything' }],
  'login.start': [{}, { service: 'gitlab' }, { service: 'github', restart: 'yes' }],
  'job.get': [{}, { key: '../x' }, { key: 'A' }, { key: 'x'.repeat(50) }, { key: 5 }],
  'job.cancel': [{}, { key: '../x' }, { key: 'x y' }],
  'git.identity': [{ apply: 'yes' }, { x: 1 }],
  'apple.pickKey': [{ filename: 1, content: 'x' }, { filename: 'a', content: 'b', x: 1 }, { filename: 'x'.repeat(300), content: 'a' }, { filename: 'AuthKey_ABCDEFGH12.p8', content: 'x'.repeat(5000) }],
  'apple.setIds': [{ teamType: 'X' }, { issuerId: 5 }, { x: 1 }, { teamId: 'x'.repeat(100) }],
  'domain.whois': [{}, { domain: 5 }, { domain: 'x'.repeat(300) }, { domain: '' }],
  'domain.nameservers': [{}, { domain: 5 }],
  'domain.zone': [{ x: 1 }, { domain: 'example.com' }],
  'dns.snapshot': [{}, { domain: null }],
  'dns.compare': [{ domain: 'example.com' }, { ns: 'a.ns.cloudflare.com' }, { domain: 'example.com', ns: 7 }],
  'claude.allowChecks': [{ x: 1 }],
  'claude.appStatus': [{ x: 1 }, 'str'],
  'finish.run': [{ x: 1 }],
  'finish.result': [{ x: 1 }],
  'testPage.start': [{ restart: 'yes' }, { x: 1 }, 'str'],
  'profile.get': [{ x: 1 }],
  'calendar.railwayReminder': [{ x: 1 }],
  'external.open': [{}, { url: 5 }, { url: 'x'.repeat(3000) }],
  'diagnostics.get': [{ x: 1 }],
  'email.domain': [{ x: 1 }, { domain: 'example.com' }, 'str'],
  'email.setupDomain': [{}, { confirmed: false }, { confirmed: 'yes' }, { confirmed: true, x: 1 }, { confirmed: true, restart: 1 }],
  'email.test': [{}, { to: 5 }, { to: 'not an address' }, { to: 'a@b' }, { to: 'you@example.com', from: 'x@y.com' }, { to: `${'a'.repeat(250)}@example.com` }],
};

test('the validation table covers every method and only those', () => {
  const { api } = mockApi();
  assert.deepEqual(Object.keys(BAD).sort(), [...api.names].sort());
});

for (const [name, cases] of Object.entries(BAD)) {
  test(`${name} rejects bad arguments`, async () => {
    const { api } = mockApi();
    for (const args of cases) {
      await assert.rejects(api.call(name, args), INVALID, `${name} ${JSON.stringify(args)?.slice(0, 80)}`);
    }
  });
}

test('unknown and odd method names are rejected', async () => {
  const { api } = mockApi();
  for (const name of ['nope', '__proto__', 'constructor', 'toString', 'hasOwnProperty', '', null, 5, { a: 1 }, 'view.get ']) {
    await assert.rejects(api.call(name, {}), /doesn't know that request/, String(name));
  }
});

test('unexpected errors become a generic plain message and are logged redacted', async () => {
  const logged = [];
  const mock = createMock({ delayMs: 1 });
  mock.edges.whois = async () => { throw new TypeError('boom ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'); };
  const api = createApi({ mock, log: { info() {}, warn() {}, error: (m) => logged.push(m) } });
  await assert.rejects(api.call('domain.whois', { domain: 'example.com' }), (e) => e.message === GENERIC_ERROR);
  assert.equal(logged.length, 1);
  assert.doesNotMatch(logged[0], /ghp_/);
});

test('plain errors from the core pass through', async () => {
  const { api } = mockApi();
  await assert.rejects(api.call('domain.whois', { domain: 'not a domain' }), /Type your domain first/);
  await assert.rejects(api.call('secret.set', { name: 'RESEND_API_KEY', value: 'has space inside' }), /space in the middle/);
  await assert.rejects(api.call('secret.set', { name: 'RESEND_API_KEY', value: ' ' }), (e) => e.message === lib.EMPTY_SECRET && !/clipboard/.test(e.message));
  await assert.rejects(api.call('state.patch', { patch: { bogus: 1 } }), /Unknown setting/);
});

test('view.get returns the View shape and no secret values', async () => {
  const { api } = mockApi();
  await api.call('secret.set', { name: 'RESEND_API_KEY', value: 're_abcdefghijklmnopqrstuvwxyz' });
  const v = await api.call('view.get');
  assert.deepEqual(Object.keys(v).sort(), ['appVersion', 'arch', 'jobs', 'platform', 'secrets', 'services', 'snapshot', 'state', 'verified']);
  assert.deepEqual(v.secrets, { RESEND_API_KEY: true });
  assert.doesNotMatch(JSON.stringify(v), /re_abcdef/);
});

test('state.patch can never set verified', async () => {
  const { api } = mockApi();
  const v = await api.call('state.patch', { patch: { name: 'Ada', verified: { github: { ok: true } } } });
  assert.equal(v.state.name, 'Ada');
  assert.equal(v.verified.github, undefined);
  assert.equal(lib.readState().verified?.github, undefined);
});

test('check.run in mock mode records a truthful result through recordVerified', async () => {
  const { api } = mockApi();
  let r = await api.call('check.run', { service: 'github' });
  assert.equal(r.ok, false);
  assert.equal(lib.readState().verified.github.ok, false);
  await api.call('login.start', { service: 'github' });
  for (let i = 0; i < 100 && (await api.call('job.get', { key: 'login-github' })).state === 'running'; i++) await tick();
  const job = await api.call('job.get', { key: 'login-github' });
  assert.equal(job.state, 'done');
  assert.equal(job.code, 'MOCK-1234');
  r = await api.call('check.run', { service: 'github' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.items, [{ status: 'ok', text: 'GitHub: logged in as octo-test' }]);
  assert.equal(lib.readState().verified.github.ok, true);
});

test('fail-logins: the login fails and so does its check', async () => {
  const mock = createMock({ scenario: 'fail-logins', delayMs: 1 });
  const api = createApi({ mock });
  await api.call('login.start', { service: 'cloudflare' });
  for (let i = 0; i < 100 && (await api.call('job.get', { key: 'login-cloudflare' })).state === 'running'; i++) await tick();
  assert.equal((await api.call('job.get', { key: 'login-cloudflare' })).state, 'failed');
  assert.equal((await api.call('check.run', { service: 'cloudflare' })).ok, false);
});

test('external.open: allowlisted https only', async () => {
  const { api, mock } = mockApi();
  assert.deepEqual(await api.call('external.open', { url: 'https://github.com/login/device' }), { opened: true });
  for (const url of ['https://evil.example/', 'http://github.com/', 'javascript:alert(1)', 'file:///etc/passwd', 'https://github.com.evil.example/']) {
    await assert.rejects(api.call('external.open', { url }), /known websites/, url);
  }
  assert.deepEqual(mock.world().opened, ['https://github.com/login/device']);
});

const PEM = '-----BEGIN PRIVATE KEY-----\nTUlHVEFnRUFNQk1HQnlxR1NNNDlBZ0VHQ0NxR1NNNDlBd0VIQkhrd2R3SUJBUVFn\n-----END PRIVATE KEY-----\n';

test('apple.pickKey (browser mode) validates the name and the PEM shape', async () => {
  const api = createApi({});
  for (const filename of ['key.p8', 'AuthKey_abc.p8', 'AuthKey_ABCDEFGH12.p8.txt', '../AuthKey_ABCDEFGH12.p8', 'x/AuthKey_ABCDEFGH12.p8']) {
    await assert.rejects(api.call('apple.pickKey', { filename, content: PEM }), /AuthKey_ABC123XYZ9\.p8/, filename);
  }
  for (const content of ['hello', '-----BEGIN PRIVATE KEY-----\n-----END PRIVATE KEY-----', '-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----', `-----BEGIN PRIVATE KEY-----\n${'A'.repeat(2100)}\n-----END PRIVATE KEY-----`, `-----BEGIN PRIVATE KEY-----\nAA$(rm -rf ~)AA\n-----END PRIVATE KEY-----`]) {
    await assert.rejects(api.call('apple.pickKey', { filename: 'AuthKey_ABCDEFGH12.p8', content }), /doesn't look like an App Store Connect key/);
  }
  await assert.rejects(api.call('apple.pickKey', {}), INVALID);
});

test('apple.pickKey stores the key privately and sets the ASC and Expo secrets', async () => {
  const api = createApi({});
  const r = await api.call('apple.pickKey', { filename: 'AuthKey_ABCDEFGH12.p8', content: PEM });
  assert.equal(r.keyId, 'ABCDEFGH12');
  const file = join(home, '.appstoreconnect', 'private_keys', 'AuthKey_ABCDEFGH12.p8');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(join(home, '.appstoreconnect', 'private_keys')).mode & 0o777, 0o700);
  assert.equal(readFileSync(file, 'utf8'), PEM);
  for (const n of ['ASC_KEY_ID', 'ASC_KEY_PATH', 'EXPO_ASC_KEY_ID', 'EXPO_ASC_API_KEY_PATH']) assert.equal(r.secrets[n], true, n);
  assert.doesNotMatch(JSON.stringify(r), /BEGIN/);
});

test('apple.pickKey (Electron) takes no arguments and handles cancel', async () => {
  let picked = null;
  const api = createApi({ pickKeyFile: async () => picked });
  assert.deepEqual(await api.call('apple.pickKey'), { cancelled: true });
  await assert.rejects(api.call('apple.pickKey', { filename: 'AuthKey_ABCDEFGH12.p8', content: PEM }), INVALID);
  picked = { filename: 'AuthKey_ZYXWVUTS98.p8', content: PEM };
  assert.equal((await api.call('apple.pickKey')).keyId, 'ZYXWVUTS98');
  picked = { filename: 'AuthKey_ZYXWVUTS98.p8', content: 'nope' };
  await assert.rejects(api.call('apple.pickKey'), /doesn't look like/);
});

test('apple.setIds validates and stores IDs', async () => {
  const { api } = mockApi();
  await assert.rejects(api.call('apple.setIds', { issuerId: 'abc' }), /Issuer ID looks like/);
  await assert.rejects(api.call('apple.setIds', { teamId: 'abc' }), /10 letters and numbers/);
  const r = await api.call('apple.setIds', { issuerId: '57246542-96fe-1a63-e053-0824d011072a', teamId: 'a1b2c3d4e5', teamType: 'COMPANY_OR_ORGANIZATION' });
  assert.equal(r.issuer, true);
  assert.equal(r.team, true);
  assert.equal(r.state.apple.teamId, 'A1B2C3D4E5');
  assert.equal(r.secrets.EXPO_APPLE_TEAM_TYPE, true);
});

test('mac.start tools takes ios/railway from state, never from the caller', async () => {
  const { api } = mockApi();
  await api.call('state.patch', { patch: { plans: { ios: 'now', data: 'railway' } } });
  await api.call('mac.start', { action: 'tools' });
  let v;
  for (let i = 0; i < 300 && (v = await api.call('job.get', { key: 'mac-tools' })).state === 'running'; i++) await tick();
  assert.equal(v.state, 'done');
  assert.deepEqual(v.progress, { done: 11, total: 11, label: '' }); // 6 base + watchman, cocoapods, railway + wrangler, eas-cli
  await api.call('state.patch', { patch: { plans: { ios: 'no', data: 'none' } } });
});

test('finish.run in mock mode writes a profile where only passing services are Connected', async () => {
  const { api, mock } = mockApi();
  await api.call('state.patch', { patch: { name: 'Ada', plans: { data: 'none', ios: 'no' }, projectsDir: '~/Projects' } });
  mock.world().loggedIn.add('github'); // GitHub connected; Cloudflare not
  const started = await api.call('finish.run');
  assert.equal(started.key, 'finish');
  let v;
  for (let i = 0; i < 300 && (v = await api.call('job.get', { key: 'finish' })).state === 'running'; i++) await tick();
  assert.equal(v.state, 'done');
  const r = await api.call('finish.result');
  assert.deepEqual(r.connected, ['prereqs', 'github']);
  assert.deepEqual(r.notYet, ['cloudflare']);
  assert.ok(r.files.includes('~/.claude/CLAUDE.md'));
  assert.equal(statSync(join(home, 'Projects')).isDirectory(), true);
  const md = readFileSync(join(home, '.claude', 'CLAUDE.md'), 'utf8');
  const connected = md.split('## Connected')[1].split('\n## ')[0];
  const notYet = md.split("## Not set up yet — don't assume these work")[1].split('\n## ')[0];
  assert.match(connected, /Code — GitHub/);
  assert.doesNotMatch(connected, /Websites — Cloudflare/);
  assert.match(notYet, /Cloudflare/);
  assert.doesNotMatch(notYet, /GitHub/);
  assert.match((await api.call('profile.get')).text, /My build stack — Ada/);
});

test('finish.run does not create a projects folder outside HOME', async () => {
  const { api } = mockApi();
  await api.call('state.patch', { patch: { projectsDir: '/tmp/../etc/shipkit-nope' } });
  await api.call('finish.run');
  let v;
  for (let i = 0; i < 300 && (v = await api.call('job.get', { key: 'finish' })).state === 'running'; i++) await tick();
  assert.match(v.tail, /inside your home folder/);
  assert.equal((await api.call('finish.result')).projectsDir, null);
  await api.call('state.patch', { patch: { projectsDir: '~/Projects' } });
});

test('claude.allowChecks merges rules into a temp ~/.claude/settings.json', async () => {
  const { api } = mockApi();
  const r = await api.call('claude.allowChecks');
  const s = JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8'));
  assert.deepEqual(s.permissions.allow, r.added);
  assert.deepEqual((await api.call('claude.allowChecks')).added, []);
});

test('calendar.railwayReminder writes an .ics for trial day 25', async () => {
  const { api, mock } = mockApi();
  await api.call('state.patch', { patch: { railway: { trialStarted: '2026-12-01' } } });
  const { path } = await api.call('calendar.railwayReminder');
  const ics = readFileSync(path, 'utf8');
  assert.match(ics, /DTSTART;VALUE=DATE:20261226/);
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.deepEqual(mock.world().opened, [path]);
});

test('domain and DNS lookups go through the mock and return the documented shapes', async () => {
  const { api } = mockApi();
  assert.deepEqual(await api.call('domain.whois', { domain: 'Example.com' }), { raw: 'GoDaddy.com, LLC', registrar: 'GoDaddy' });
  const ns = await api.call('domain.nameservers', { domain: 'example.com' });
  assert.deepEqual(ns, { nameservers: ['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com'], onCloudflare: true, registrarStill: false, registrar: null });
  const { snapshot } = await api.call('dns.snapshot', { domain: 'example.com' });
  assert.equal(snapshot.records.length, 7);
  const cmp = await api.call('dns.compare', { domain: 'example.com', ns: 'ada.ns.cloudflare.com' });
  assert.equal(cmp.rows.length, 7);
  await assert.rejects(api.call('dns.compare', { domain: 'example.com', ns: 'ns1.evil.example' }), /Cloudflare nameservers/);
});

test('claude.appStatus: both in happy, no desktop app on a fresh Mac', async () => {
  assert.deepEqual(await mockApi().api.call('claude.appStatus'), { app: true, cli: true });
  const fresh = createApi({ mock: createMock({ scenario: 'fresh-mac', delayMs: 1 }) });
  assert.deepEqual(await fresh.call('claude.appStatus'), { app: false, cli: false });
});

test('diagnostics.get has app version and check output, never a secret', async () => {
  const { api } = mockApi();
  await api.call('secret.set', { name: 'ANTHROPIC_API_KEY', value: 'sk-ant-api03-abcdefghijklmnop' });
  const { text } = await api.call('diagnostics.get');
  assert.match(text, /App version: 9\.9\.9/);
  assert.match(text, /== github/);
  assert.doesNotMatch(text, /sk-ant/);
});

test('git.identity in mock mode proposes the noreply address after GitHub login', async () => {
  const { api, mock } = mockApi();
  assert.equal((await api.call('git.identity')).proposed, null);
  mock.world().loggedIn.add('github');
  const r = await api.call('git.identity', { apply: true });
  assert.equal(r.applied, true);
  assert.equal(r.current.email, '1234567+octo-test@users.noreply.github.com');
});

const waitJob = async (api, key) => {
  let v;
  for (let i = 0; i < 200 && (v = await api.call('job.get', { key })).state === 'running'; i++) await tick();
  return v;
};

test('apple.setIds with only a Team ID keeps the saved team type', async () => {
  const { api } = mockApi();
  await api.call('apple.setIds', { teamId: 'A1B2C3D4E5', teamType: 'COMPANY_OR_ORGANIZATION' });
  const r = await api.call('apple.setIds', { teamId: 'Z9Y8X7W6V5' });
  assert.equal(r.state.apple.teamId, 'Z9Y8X7W6V5');
  assert.equal(r.state.apple.teamType, 'COMPANY_OR_ORGANIZATION');
});

test('mock dns.compare: first compare needs fixing, the next one is clean', async () => {
  const { api, mock } = mockApi();
  await api.call('dns.snapshot', { domain: 'example.com' });
  const first = await api.call('dns.compare', { domain: 'example.com', ns: 'ada.ns.cloudflare.com' });
  const by = Object.fromEntries(first.rows.map((r) => [r.label, r.result]));
  assert.equal(by['Google email signature (DKIM)'], 'missing');
  assert.equal(by['Main site address (A)'], 'proxied?');
  assert.equal(by['www (A)'], 'proxied?');
  assert.equal(first.problems, 1);
  const second = await api.call('dns.compare', { domain: 'example.com', ns: 'ada.ns.cloudflare.com' });
  assert.equal(second.problems, 0);
  assert.ok(second.rows.every((r) => r.result === 'same' || r.result === 'none'));
  mock.setScenario('happy'); // a new session starts broken again
  assert.equal((await api.call('dns.compare', { domain: 'example.com', ns: 'ada.ns.cloudflare.com' })).problems, 1);
});

test('mock dns.compare: fail-logins never matches', async () => {
  const mock = createMock({ scenario: 'fail-logins', delayMs: 1 });
  const api = createApi({ mock });
  await api.call('dns.snapshot', { domain: 'example.com' });
  for (let i = 0; i < 3; i++) {
    const cmp = await api.call('dns.compare', { domain: 'example.com', ns: 'ada.ns.cloudflare.com' });
    assert.equal(cmp.problems, 1);
    assert.ok(cmp.rows.some((r) => r.result === 'proxied?'));
  }
});

test('a successful login records who the person is logged in as', async () => {
  const { api } = mockApi();
  for (const service of ['cloudflare-device', 'railway', 'expo']) {
    await api.call('login.start', { service });
    assert.equal((await waitJob(api, `login-${service}`)).state, 'done');
  }
  const s = lib.readState();
  assert.equal(s.cloudflare.email, 'you@example.com');
  assert.equal(s.railway.email, 'you@example.com');
  assert.equal(s.expo.username, 'your-name');
});

test('a passing check records the account; a failing one records nothing', async () => {
  const { mock } = mockApi();
  let asked = 0;
  mock.edges.whoami = async (svc) => { asked++; return svc === 'railway' ? 'rw2@example.com' : null; };
  const api = createApi({ mock });
  assert.equal((await api.call('check.run', { service: 'railway' })).ok, false);
  assert.equal(asked, 0);
  mock.world().loggedIn.add('railway');
  assert.equal((await api.call('check.run', { service: 'railway' })).ok, true);
  assert.equal(lib.readState().railway.email, 'rw2@example.com');
});

test('a whoami failure never fails the login, and fail-logins records nothing', async () => {
  const before = lib.readState().expo?.username;
  const mock = createMock({ scenario: 'happy', delayMs: 1 });
  const warned = [];
  mock.edges.whoami = async () => { throw new Error('whoami exploded'); };
  const api = createApi({ mock, log: { info() {}, warn: (m) => warned.push(m), error() {} } });
  await api.call('login.start', { service: 'expo' });
  const v = await waitJob(api, 'login-expo');
  assert.equal(v.state, 'done');
  assert.doesNotMatch(v.tail, /follow-up/);
  assert.equal(warned.length, 1);

  const failing = createMock({ scenario: 'fail-logins', delayMs: 1 });
  const api2 = createApi({ mock: failing });
  await api2.call('login.start', { service: 'expo' });
  assert.equal((await waitJob(api2, 'login-expo')).state, 'failed');
  assert.equal(lib.readState().expo?.username, before);
});

test('hasRunningJobs is true only while a job runs', async () => {
  const { api } = mockApi();
  assert.equal(api.hasRunningJobs(), false);
  await api.call('login.start', { service: 'github' });
  assert.equal(api.hasRunningJobs(), true);
  await waitJob(api, 'login-github');
  assert.equal(api.hasRunningJobs(), false);
});
