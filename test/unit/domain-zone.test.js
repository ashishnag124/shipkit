// domain.zone: the Cloudflare Zone ID looked up from main with the saved DNS token. No real network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTempHome } from './home.js';

const { lib } = await withTempHome();
const { fetchZoneId, readSecretValue, registrarDefaults, ZONE_TIMEOUT_MS } = await import('../../src/main/core/domain.js');
const { createApi } = await import('../../src/main/api.js');
const { createMock } = await import('../../src/main/core/mock.js');

const TOKEN = 'cfFAKEtok3nAAAAbbbbCCCCddddEEEEffff1234';
const ID = '023e105f4ecef8ad9ca31a8372d0c353';
const reply = (status, body) => async () => ({ status, json: async () => (body instanceof Error ? Promise.reject(body) : body) });
const ok = (result) => reply(200, { success: true, errors: [], messages: [], result, result_info: { count: result.length, page: 1, per_page: 20, total_count: result.length, total_pages: 1 } });

test('fetchZoneId calls GET /client/v4/zones?name=<domain> with the token as Bearer and a 15 s timeout', async () => {
  let seen;
  const fetchImpl = async (url, init) => { seen = { url, init }; return ok([{ id: ID, name: 'example.com', status: 'active' }])(); };
  assert.equal(await fetchZoneId('example.com', TOKEN, { fetchImpl }), ID);
  assert.equal(seen.url, 'https://api.cloudflare.com/client/v4/zones?name=example.com');
  assert.equal(seen.init.method, 'GET');
  assert.equal(seen.init.headers.Authorization, `Bearer ${TOKEN}`);
  assert.ok(seen.init.signal instanceof AbortSignal);
  assert.equal(ZONE_TIMEOUT_MS, 15_000);
});

test('fetchZoneId: plain errors for rejected token, unknown domain, network and odd answers, never with the token', async () => {
  const cases = [
    [reply(403, { success: false, errors: [{ code: 9109, message: 'Invalid access token' }], messages: [], result: null }), /didn't accept the saved DNS token/],
    [reply(401, null), /didn't accept the saved DNS token/],
    [reply(400, { success: false, errors: [{ code: 6003, message: 'Invalid request headers' }], messages: [], result: null }), /didn't accept the saved DNS token/],
    [ok([]), /doesn't show example\.com for this token yet/],
    [ok([{ id: ID, name: 'other.com', status: 'active' }]), /doesn't show example\.com/],
    [async () => { throw new TypeError('fetch failed'); }, /couldn't reach Cloudflare/],
    [async () => { throw new DOMException('timed out', 'TimeoutError'); }, /couldn't reach Cloudflare/],
    [reply(200, new SyntaxError('not json')), /didn't expect/],
    [reply(200, { success: true, result: {} }), /didn't expect/],
    [reply(200, { result: [] }), /didn't expect/],
    [ok([{ id: 'not-hex', name: 'example.com' }]), /didn't expect/],
    [reply(500, { success: false, errors: [{ code: 1000, message: 'x' }] }), /didn't expect/],
  ];
  for (const [fetchImpl, re] of cases) {
    await assert.rejects(fetchZoneId('example.com', TOKEN, { fetchImpl }), (e) => {
      assert.ok(e.plain, e.message);
      assert.match(e.message, re);
      assert.ok(!e.message.includes(TOKEN));
      return true;
    });
  }
});

test('readSecretValue reads one saved value without running the file', () => {
  assert.equal(readSecretValue('CLOUDFLARE_DNS_API_TOKEN'), '');
  lib.setSecret('CLOUDFLARE_DNS_API_TOKEN', TOKEN);
  assert.equal(readSecretValue('CLOUDFLARE_DNS_API_TOKEN'), TOKEN);
});

test('domain.zone: needs a domain and the token, saves domain.zoneId, never returns the token', async () => {
  let got = null;
  const mock = createMock({ delayMs: 1 });
  const api = createApi({ mock: { ...mock, edges: { ...mock.edges, zoneId: async (d, t) => { got = { d, t }; return ID; } } } });
  await api.call('state.patch', { patch: { domain: { name: '' } } });
  await assert.rejects(api.call('domain.zone'), /Type your domain first/);
  await api.call('state.patch', { patch: { domain: { name: 'Example.com' } } });
  lib.setSecret('CLOUDFLARE_DNS_API_TOKEN', TOKEN);
  const r = await api.call('domain.zone');
  assert.deepEqual(r, { zoneId: ID });
  assert.deepEqual(got, { d: 'example.com', t: TOKEN });
  assert.equal(lib.readState().domain.zoneId, ID);
  assert.doesNotMatch(JSON.stringify(await api.call('view.get')), new RegExp(TOKEN));
});

test('domain.zone without a saved token says to save it first', async () => {
  const { writeFileSync } = await import('node:fs');
  writeFileSync(lib.SECRETS, '', { mode: 0o600 });
  const api = createApi({ mock: createMock({ delayMs: 1 }) });
  await api.call('state.patch', { patch: { domain: { name: 'example.com' } } });
  await assert.rejects(api.call('domain.zone'), /Save the DNS token first/);
});

test('mock mode returns a fake 32-hex Zone ID', async () => {
  const api = createApi({ mock: createMock({ delayMs: 1 }) });
  await api.call('state.patch', { patch: { domain: { name: 'example.com' } } });
  lib.setSecret('CLOUDFLARE_DNS_API_TOKEN', TOKEN);
  const { zoneId } = await api.call('domain.zone');
  assert.match(zoneId, /^[a-f0-9]{32}$/);
  assert.equal(lib.readState().domain.zoneId, zoneId);
});

test('registrarDefaults names the registrar only when every nameserver is its own default', () => {
  assert.equal(registrarDefaults(['ns07.domaincontrol.com', 'ns08.domaincontrol.com']), 'GoDaddy');
  assert.equal(registrarDefaults(['dns1.registrar-servers.com', 'dns2.registrar-servers.com']), 'Namecheap');
  assert.equal(registrarDefaults(['curitiba.ns.porkbun.com', 'fortaleza.ns.porkbun.com', 'maceio.ns.porkbun.com', 'salvador.ns.porkbun.com']), 'Porkbun');
  assert.equal(registrarDefaults(['ns01.squarespacedns.com', 'ns02.squarespacedns.com']), 'Squarespace');
  assert.equal(registrarDefaults(['ns-cloud-a1.googledomains.com', 'ns-cloud-a2.googledomains.com']), 'Squarespace');
  for (const ns of [[], ['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com'], ['ns07.domaincontrol.com', 'ada.ns.cloudflare.com'],
    ['ns07.domaincontrol.com', 'dns1.registrar-servers.com'], ['domaincontrol.com.evil.example'], ['porkbun.com'], ['ns1.notdomaincontrol.com']]) {
    assert.equal(registrarDefaults(ns), null, ns.join(','));
  }
});
