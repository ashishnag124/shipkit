// Email sending with Resend: service wiring, what the page can't set, the domain job (only
// Resend's sending records, stop on a clash), waiting vs verified, the test email, memory text,
// and that the key never leaves main. No real network: fake fetch and mock mode only.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { withTempHome } from './home.js';

const { lib } = await withTempHome();
const { createApi } = await import('../../src/main/api.js');
const { createMock, MOCK_RESEND_ACCOUNT } = await import('../../src/main/core/mock.js');
const { setupEmailDomain, sendTestEmail, lookupEmailDomain, EMAIL_RECORDS, normRecords } = await import('../../src/main/core/email.js');
const { EMAIL_RECORDS: SHOWN } = await import('../../src/renderer/copy.js');

const KEY = 're_FAKE1234_abcdefghijklmnopqrstuvwx'; // fake, mock-shaped
const CF_TOKEN = 'cfFAKEtok3nAAAAbbbbCCCCddddEEEEffff1234';
const ZONE = '023e105f4ecef8ad9ca31a8372d0c353';
const ok = { ok: true, at: new Date().toISOString() };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function reset(extra = {}) {
  lib.patchState({ plans: null, domain: null, email: null, verified: null, status: null });
  lib.patchState({ plans: { data: 'none', ios: 'no', email: 'yes' }, ...extra });
}
async function waitJob(api, key) {
  for (let i = 0; i < 1000; i++) {
    const j = await api.call('job.get', { key });
    if (j.state !== 'running') return j;
    await tick(2);
  }
  throw new Error('job did not end');
}
const cfReady = () => ({ domain: { situation: 'cloudflare', name: 'example.com', zoneId: ZONE }, verified: { domain: ok, email: ok } });
function mockApi(scenario = 'happy') {
  const mock = createMock({ scenario, delayMs: 1 });
  const logged = [];
  const log = { info: (m) => logged.push(m), warn: (m) => logged.push(m), error: (m) => logged.push(m) };
  return { mock, logged, api: createApi({ mock, log, emailPollMs: 5, emailPollTries: 4 }) };
}

// A fake task for setupEmailDomain outside the jobs runner.
const fakeTask = () => ({ lines: [], line(t) { this.lines.push(t); }, progress() {}, cancelled: () => false, sleep: () => tick(1) });

// A scripted Resend + Cloudflare. `records` is what Resend returns; `existing` Cloudflare's records.
function fakeHttp({ records, existing = [], status = 'pending' } = {}) {
  const calls = [];
  const res = (s, body) => ({ status: s, json: async () => body });
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    calls.push({ method, host: u.hostname, path: u.pathname, query: u.search, body: init.body ? JSON.parse(init.body) : null, auth: init.headers?.Authorization });
    if (u.hostname === 'api.resend.com') {
      if (u.pathname === '/domains' && method === 'GET') return res(200, { object: 'list', data: [] });
      if (u.pathname === '/domains' && method === 'POST') return res(200, { id: 'd91cd9bd-1176-453e-8fc1-35364d380206', name: 'example.com', status: 'not_started', records });
      if (u.pathname.endsWith('/verify')) return res(200, { object: 'domain', id: 'd91cd9bd-1176-453e-8fc1-35364d380206' });
      if (u.pathname.startsWith('/domains/')) return res(200, { object: 'domain', id: 'd91cd9bd-1176-453e-8fc1-35364d380206', name: 'example.com', status, records });
    }
    if (u.hostname === 'api.cloudflare.com') {
      if (method === 'GET') return res(200, { success: true, errors: [], result: existing.filter((r) => r.name === u.searchParams.get('name.exact')) });
      if (method === 'POST') return res(200, { success: true, errors: [], result: { id: 'new' } });
    }
    return res(404, { name: 'not_found' });
  };
  return { fetchImpl, calls };
}
const RESEND_RECORDS = [
  { record: 'DKIM', name: 'resend._domainkey', type: 'TXT', ttl: 'Auto', status: 'not_started', value: 'p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADmock' },
  { record: 'SPF', name: 'send', type: 'MX', ttl: 'Auto', status: 'not_started', value: 'feedback-smtp.us-east-1.amazonses.com', priority: 10 },
  { record: 'SPF', name: 'send', type: 'TXT', ttl: 'Auto', status: 'not_started', value: '"v=spf1 include:amazonses.com ~all"' },
  { record: 'Tracking', name: 'links', type: 'CNAME', ttl: 'Auto', status: 'not_started', value: 'links1.resend-dns.com' },
];

test('the email services appear only when chosen; sending from a domain only once a domain is registered at Resend', () => {
  assert.ok(!lib.services({ plans: {} }).includes('email'));
  assert.ok(!lib.services({ plans: { email: 'no' } }).includes('email'));
  assert.deepEqual(lib.services({ plans: { email: 'yes' } }).filter((x) => x.startsWith('email')), ['email']);
  assert.deepEqual(lib.services({ plans: { email: 'yes' }, email: { domainId: 'abc' } }).filter((x) => x.startsWith('email')), ['email', 'emaildomain']);
  assert.ok(!lib.services({ plans: { email: 'no' }, email: { domainId: 'abc' } }).includes('emaildomain'));
});

test('the page can never set email.* (domain id, status, records added) or verified', async () => {
  reset();
  const { api } = mockApi();
  await api.call('state.patch', { patch: { email: { domainId: 'x', domainStatus: 'verified', recordsAdded: true }, verified: { email: ok, emaildomain: ok }, plans: { email: 'yes' } } });
  const s = lib.readState();
  assert.equal(s.email, null);
  assert.equal(s.verified, null);
  assert.equal(s.plans.email, 'yes');
});

test('the confirmation screen lists exactly the records main is allowed to add', () => {
  assert.deepEqual(SHOWN.map(({ name, type }) => ({ name, type })), EMAIL_RECORDS);
});

test('the Resend key never appears in the view, results, logs, job output, diagnostics or memory; the redaction pattern covers it', async () => {
  reset(cfReady());
  const { api, logged } = mockApi();
  await api.call('secret.set', { name: 'RESEND_API_KEY', value: ` ${KEY} ` });
  await api.call('secret.set', { name: 'CLOUDFLARE_DNS_API_TOKEN', value: CF_TOKEN });
  const out = [];
  out.push(await api.call('view.get'), await api.call('check.run', { service: 'email' }));
  await api.call('email.setupDomain', { confirmed: true });
  out.push(await waitJob(api, 'email-domain'), await api.call('email.domain'), await api.call('check.run', { service: 'emaildomain' }));
  out.push(await api.call('email.test', { to: 'anyone@example.org' }));
  out.push(await api.call('diagnostics.get'), await api.call('profile.get'), await api.call('view.get'));
  const text = JSON.stringify(out) + logged.join('\n');
  assert.ok(!text.includes(KEY), 'key leaked');
  assert.ok(!text.includes(CF_TOKEN), 'token leaked');
  assert.equal(lib.redact(`key ${KEY} end`), `key ${lib.HIDDEN} end`);
  assert.ok(lib.looksSecret(KEY));
  assert.equal((await api.call('view.get')).secrets.RESEND_API_KEY, true);
});

test('check lines: missing key, rejected key (fail-logins), accepted key', async () => {
  reset();
  writeFileSync(lib.SECRETS, '', { mode: 0o600 });
  let { api } = mockApi('fail-logins');
  let r = await api.call('check.run', { service: 'email' });
  assert.deepEqual(r, { service: 'email', ok: false, items: [{ status: 'bad', text: 'Resend API key: not saved yet — paste it in the Email sending step' }] });
  await api.call('secret.set', { name: 'RESEND_API_KEY', value: KEY });
  r = await api.call('check.run', { service: 'email' });
  assert.equal(r.ok, false);
  assert.match(r.items[0].text, /Resend didn't accept the API key — make a new one/);
  assert.equal(lib.readState().verified.email.ok, false);
  ({ api } = mockApi('happy'));
  r = await api.call('check.run', { service: 'email' });
  assert.deepEqual(r.items, [{ status: 'ok', text: 'Resend API key works' }]);
  assert.equal(lib.readState().verified.email.ok, true);
  assert.equal(lib.readState().status?.email, undefined); // the shell, not the check, marks the step
});

test('domain job adds only Resend\'s sending records, never tracking ones, with the DNS token; asks Resend to verify', async () => {
  reset(cfReady());
  lib.setSecret('RESEND_API_KEY', KEY);
  lib.setSecret('CLOUDFLARE_DNS_API_TOKEN', CF_TOKEN);
  const { fetchImpl, calls } = fakeHttp({ records: RESEND_RECORDS, status: 'verified' });
  const r = await setupEmailDomain({ fetchImpl, pollMs: 1, tries: 2 }, fakeTask());
  assert.deepEqual(r, { status: 'verified' });
  const posts = calls.filter((c) => c.host === 'api.cloudflare.com' && c.method === 'POST');
  assert.deepEqual(posts.map((c) => c.body), [
    { type: 'TXT', name: 'resend._domainkey.example.com', content: 'p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADmock', ttl: 1 },
    { type: 'MX', name: 'send.example.com', content: 'feedback-smtp.us-east-1.amazonses.com', ttl: 1, priority: 10 },
    { type: 'TXT', name: 'send.example.com', content: '"v=spf1 include:amazonses.com ~all"', ttl: 1 },
  ]);
  assert.ok(posts.every((c) => c.path === `/client/v4/zones/${ZONE}/dns_records` && c.auth === `Bearer ${CF_TOKEN}`));
  assert.ok(calls.every((c) => ['GET', 'POST'].includes(c.method)), 'never changes or deletes a record');
  assert.ok(calls.filter((c) => c.host === 'api.resend.com').every((c) => c.auth === `Bearer ${KEY}`));
  assert.ok(calls.some((c) => c.path.endsWith('/verify') && c.method === 'POST'));
  const em = lib.readState().email;
  assert.equal(em.recordsAdded, true);
  assert.equal(em.domainStatus, 'verified');
  assert.equal(em.setup, 'cloudflare');
});

test('domain job: a different record already there → stop before adding anything; the same record → skipped', async () => {
  reset(cfReady());
  lib.setSecret('RESEND_API_KEY', KEY);
  lib.setSecret('CLOUDFLARE_DNS_API_TOKEN', CF_TOKEN);
  let { fetchImpl, calls } = fakeHttp({ records: RESEND_RECORDS, existing: [{ id: '1', type: 'TXT', name: 'send.example.com', content: '"v=spf1 include:other.example ~all"' }] });
  await assert.rejects(setupEmailDomain({ fetchImpl, pollMs: 1, tries: 1 }, fakeTask()), (e) => {
    assert.match(e.message, /already has a different TXT send\.example\.com record, so ShipKit stopped and changed nothing/);
    assert.equal(e.reason, e.message);
    return true;
  });
  assert.equal(calls.filter((c) => c.host === 'api.cloudflare.com' && c.method !== 'GET').length, 0);
  assert.match(lib.readState().email.problem, /changed nothing/);
  assert.notEqual(lib.readState().email.recordsAdded, true);

  // A CNAME at one of the names is a clash too.
  ({ fetchImpl, calls } = fakeHttp({ records: RESEND_RECORDS, existing: [{ id: '2', type: 'CNAME', name: 'send.example.com', content: 'elsewhere.example.net' }] }));
  await assert.rejects(setupEmailDomain({ fetchImpl, pollMs: 1, tries: 1 }, fakeTask()), /changed nothing/);
  assert.equal(calls.filter((c) => c.method === 'POST' && c.host === 'api.cloudflare.com').length, 0);

  // The very same record (quotes aside) is left as it is and not added twice.
  ({ fetchImpl, calls } = fakeHttp({ records: RESEND_RECORDS, existing: [{ id: '3', type: 'TXT', name: 'send.example.com', content: 'v=spf1 include:amazonses.com ~all' }] }));
  const r = await setupEmailDomain({ fetchImpl, pollMs: 1, tries: 1 }, fakeTask());
  assert.equal(r.status, 'pending');
  assert.deepEqual(calls.filter((c) => c.method === 'POST' && c.host === 'api.cloudflare.com').map((c) => `${c.body.type} ${c.body.name}`), ['TXT resend._domainkey.example.com', 'MX send.example.com']);
  assert.equal(lib.readState().email.problem, null);
});

test('domain job: a sending record not on the confirmed list → stop, nothing added; needs Cloudflare to run the domain', async () => {
  reset(cfReady());
  lib.setSecret('RESEND_API_KEY', KEY);
  lib.setSecret('CLOUDFLARE_DNS_API_TOKEN', CF_TOKEN);
  const odd = [...RESEND_RECORDS, { record: 'SPF', name: 'outbound', type: 'CNAME', value: 'x.resend-dns.com' }];
  const { fetchImpl, calls } = fakeHttp({ records: odd });
  await assert.rejects(setupEmailDomain({ fetchImpl, pollMs: 1, tries: 1 }, fakeTask()), /records ShipKit didn't list for you \(CNAME outbound\.example\.com\).*Nothing was changed on your domain/);
  assert.equal(calls.filter((c) => c.host === 'api.cloudflare.com').length, 0);

  reset({ domain: { situation: 'elsewhere-live', dnsPlan: 'keep', name: 'example.com' }, verified: { email: ok } });
  const h2 = fakeHttp({ records: RESEND_RECORDS });
  await assert.rejects(setupEmailDomain({ fetchImpl: h2.fetchImpl }, fakeTask()), /only add these records once your domain is run by Cloudflare/);
  assert.equal(h2.calls.length, 0);
});

test('normRecords turns Resend names into names under the domain', () => {
  const r = normRecords([{ record: 'SPF', name: 'send.example.com', type: 'mx', value: 'a.', priority: 10 }, { name: '@', type: 'TXT', value: 'v' }], 'example.com');
  assert.deepEqual(r.map((x) => [x.name, x.fqdn, x.type]), [['send', 'send.example.com', 'MX'], ['', 'example.com', 'TXT']]);
});

test('mock: verified → emaildomain ✓; email-pending → a calm wait listed under waiting; email-conflict → not working, no record added', async () => {
  for (const [scenario, expect] of [['happy', 'verified'], ['email-pending', 'waiting'], ['email-conflict', 'conflict']]) {
    reset(cfReady());
    const { api, mock } = mockApi(scenario);
    await api.call('secret.set', { name: 'RESEND_API_KEY', value: KEY });
    await api.call('secret.set', { name: 'CLOUDFLARE_DNS_API_TOKEN', value: CF_TOKEN });
    await assert.rejects(api.call('email.setupDomain', {}), /That request wasn't valid/); // needs the explicit confirmation
    await api.call('email.setupDomain', { confirmed: true });
    const job = await waitJob(api, 'email-domain');
    assert.ok(lib.services(lib.readState()).includes('emaildomain'));
    const r = await api.call('check.run', { service: 'emaildomain' });
    lib.patchState({ status: { welcome: 'done' } });
    if (expect === 'verified') {
      assert.equal(job.state, 'done');
      assert.equal(r.ok, true);
      assert.deepEqual(r.items, [{ status: 'ok', text: 'Sending from example.com: verified by Resend' }]);
      assert.equal(mock.world().dnsRecords.length, 3);
    } else if (expect === 'waiting') {
      assert.equal(job.state, 'done', 'still pending is a wait, not a failure');
      assert.equal(r.ok, false);
      assert.deepEqual(r.items, [{ status: 'bad', waiting: true, text: 'Sending from example.com: waiting for Resend to see the new records — usually minutes, can take longer' }]);
      lib.patchState({ verified: { prereqs: ok, github: ok, cloudflare: ok } });
      await api.call('finish.run');
      await waitJob(api, 'finish');
      const fin = await api.call('finish.result');
      assert.ok(fin.waiting.includes('emaildomain'));
      assert.ok(fin.connected.includes('email'));
    } else {
      assert.equal(job.state, 'failed');
      assert.match(job.reason, /already has a different TXT send\.example\.com record/);
      assert.equal(mock.world().dnsRecords.length, 0);
      assert.equal(r.ok, false);
      assert.ok(!r.items.some((i) => i.waiting), 'a clash is never shown as a wait');
      assert.match(r.items[0].text, /the records aren't added yet/);
    }
  }
});

test('test email: only on an explicit call, needs a checked key, says accepted (not delivered); test sender only to the account address', async () => {
  reset({ domain: { situation: 'none' } });
  const { api, mock } = mockApi();
  await api.call('secret.set', { name: 'RESEND_API_KEY', value: KEY });
  await api.call('view.get');
  await api.call('check.run', { service: 'email' });
  await api.call('finish.run');
  await waitJob(api, 'finish');
  assert.equal(mock.world().resend.emails.length, 0, 'nothing is sent without the click');
  await assert.rejects(api.call('email.test', { to: 'friend@example.org' }), /only sends test emails to the address you signed up to Resend with/);
  const r = await api.call('email.test', { to: MOCK_RESEND_ACCOUNT });
  assert.deepEqual(r, { accepted: true, from: 'onboarding@resend.dev', to: MOCK_RESEND_ACCOUNT });
  assert.equal(mock.world().resend.emails.length, 1);
  assert.equal(mock.world().resend.emails[0].from, 'ShipKit test <onboarding@resend.dev>');

  // Without a passing key check nothing is sent.
  lib.patchState({ verified: { email: { ok: false, at: ok.at } } });
  await assert.rejects(api.call('email.test', { to: MOCK_RESEND_ACCOUNT }), /needs to check your Resend API key first/);
  assert.equal(mock.world().resend.emails.length, 1);
});

test('test email from the verified domain; plain error when Resend refuses', async () => {
  reset(cfReady());
  lib.setSecret('RESEND_API_KEY', KEY);
  lib.patchState({ email: { domain: 'example.com', domainId: 'd1', domainStatus: 'verified' }, verified: { emaildomain: ok } });
  const seen = [];
  const accept = async (url, init) => { seen.push(JSON.parse(init.body)); return { status: 200, json: async () => ({ id: 'e1' }) }; };
  assert.deepEqual(await sendTestEmail({ fetchImpl: accept, to: 'friend@example.org' }), { accepted: true, from: 'test@example.com', to: 'friend@example.org' });
  assert.deepEqual(seen[0].to, ['friend@example.org']);
  assert.equal(seen[0].from, 'ShipKit test <test@example.com>');
  const refuse = async () => ({ status: 401, json: async () => ({ statusCode: 401, name: 'validation_error', message: 'API key is invalid' }) });
  await assert.rejects(sendTestEmail({ fetchImpl: refuse, to: 'a@example.org' }), /didn't accept the saved API key/);
  const offline = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(sendTestEmail({ fetchImpl: offline, to: 'a@example.org' }), /couldn't reach Resend/);
});

test('email.domain looks the domain up read-only and remembers it for the checks', async () => {
  reset({ domain: { situation: 'elsewhere-live', dnsPlan: 'keep', name: 'example.com' } });
  lib.setSecret('RESEND_API_KEY', KEY);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(init.method);
    if (url.endsWith('/domains')) return { status: 200, json: async () => ({ object: 'list', data: [{ id: 'abc-1', name: 'example.com', status: 'pending' }] }) };
    return { status: 200, json: async () => ({ object: 'domain', id: 'abc-1', name: 'example.com', status: 'pending', records: RESEND_RECORDS.slice(0, 2) }) };
  };
  const r = await lookupEmailDomain({ fetchImpl });
  assert.deepEqual(calls, ['GET', 'GET']);
  assert.equal(r.found, true);
  assert.deepEqual(r.records.map((x) => [x.type, x.name]), [['TXT', 'resend._domainkey'], ['MX', 'send']]);
  assert.deepEqual(lib.readState().email, { domain: 'example.com', domainId: 'abc-1', domainStatus: 'pending', setup: 'elsewhere' });
});

test('memory: verified domain with a from-address; no domain → the test-sender limit; unchecked → not set up yet; key by name only', () => {
  lib.setSecret('RESEND_API_KEY', KEY);
  const base = { plans: { email: 'yes' }, domain: { situation: 'none' } };
  let text = lib.renderProfile({ ...base, verified: { email: ok } });
  assert.match(text, /\*\*Email sending — Resend\*\* \(API key works\)\. No verified sending domain yet: Resend only sends test emails, from `onboarding@resend\.dev`/);
  assert.match(text, /\*\*Sending email \(Resend\):\*\*/);
  assert.match(text, /secrets\.env` \(private file\) holds: .*RESEND_API_KEY/);
  text = lib.renderProfile({ ...base, email: { domain: 'example.com', domainId: 'd1' }, verified: { email: ok, emaildomain: ok } });
  assert.match(text, /Sending domain `example\.com` is verified: send from an address on it, like `My App <hello@example\.com>`/);
  text = lib.renderProfile({ ...base, email: { domain: 'example.com', domainId: 'd1' }, verified: { email: ok, emaildomain: { ok: false, at: ok.at } } });
  assert.match(text, /`example\.com` is added at Resend but not verified/);
  assert.match(text, /## Not set up yet[\s\S]*- sending email from my domain \(Resend\) \(last check failed/);
  text = lib.renderProfile(base);
  assert.ok(!text.includes('Email sending — Resend'));
  assert.match(text, /## Not set up yet[\s\S]*- email sending \(Resend\) \(never checked\)/);
  assert.ok(!text.includes(KEY));
});
