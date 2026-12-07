import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { request } from 'node:http';
import { userInfo, tmpdir } from 'node:os';
import { join } from 'node:path';
import { realpathSync, rmSync } from 'node:fs';
import { withTempHome } from '../unit/home.js';

const { home } = await withTempHome();
const { startDevServer, chooseHome, BODY_LIMIT } = await import('../../src/main/devserver.js');

const dev = await startDevServer({ port: 0, mockScenario: 'happy', mockDelayMs: 1, log: { log() {}, warn() {}, error() {} } });
after(() => dev.close());
const host = `127.0.0.1:${dev.port}`;

// Raw HTTP so Host/Origin can be set freely.
function send({ method = 'POST', path = '/api/call', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: dev.port, method, path, headers: { Host: host, ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', (e) => (e.code === 'ECONNRESET' || e.code === 'EPIPE' ? resolve({ status: 413, body: '' }) : reject(e)));
    if (body !== undefined) req.write(body);
    req.end();
  });
}
const json = { 'Content-Type': 'application/json' };
const good = { ...json, 'X-ShipKit-Token': dev.token };
const viewGet = JSON.stringify({ name: 'view.get', args: {} });

test('a correct call works', async () => {
  const r = await send({ headers: good, body: viewGet });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).result.state.version, 1);
});

test('missing or wrong token is refused', async () => {
  assert.equal((await send({ headers: json, body: viewGet })).status, 403);
  assert.equal((await send({ headers: { ...json, 'X-ShipKit-Token': 'nope' }, body: viewGet })).status, 403);
  assert.equal((await send({ headers: { ...json, 'X-ShipKit-Token': dev.token.slice(0, -1) + (dev.token.endsWith('0') ? '1' : '0') }, body: viewGet })).status, 403);
  // The cookie alone is not enough for the API.
  assert.equal((await send({ headers: { ...json, Cookie: `shipkit_t=${dev.token}` }, body: viewGet })).status, 403);
});

test('wrong Host is refused (DNS rebinding)', async () => {
  for (const h of ['evil.example', `evil.example:${dev.port}`, '127.0.0.1:1', `127.0.0.1:${dev.port}.evil.example`]) {
    assert.equal((await send({ headers: { ...good, Host: h }, body: viewGet })).status, 403, h);
  }
  assert.equal((await send({ headers: { ...good, Host: `localhost:${dev.port}` }, body: viewGet })).status, 200);
});

test('wrong Origin is refused', async () => {
  for (const o of ['http://evil.example', `http://evil.example:${dev.port}`, 'null', `https://127.0.0.1:${dev.port}`]) {
    assert.equal((await send({ headers: { ...good, Origin: o }, body: viewGet })).status, 403, o);
  }
  assert.equal((await send({ headers: { ...good, Origin: `http://127.0.0.1:${dev.port}` }, body: viewGet })).status, 200);
});

test('non-JSON content types and bad JSON are refused', async () => {
  for (const ct of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'application/jsonp']) {
    assert.equal((await send({ headers: { ...good, 'Content-Type': ct }, body: viewGet })).status, 415, ct);
  }
  assert.equal((await send({ headers: good, body: '{nope' })).status, 400);
  assert.equal((await send({ headers: good, body: '[1,2]' })).status, 400);
});

test('an oversized body is refused', async () => {
  const big = JSON.stringify({ name: 'secret.set', args: { name: 'RESEND_API_KEY', value: 'a'.repeat(BODY_LIMIT + 10) } });
  assert.equal((await send({ headers: good, body: big })).status, 413);
});

test('only POST /api/call and /api/mock exist', async () => {
  assert.equal((await send({ method: 'GET', path: '/api/call', headers: good })).status, 405);
  assert.equal((await send({ path: '/api/other', headers: good, body: viewGet })).status, 404);
  assert.equal((await send({ method: 'PUT', headers: good, body: viewGet })).status, 404);
});

test('API errors are plain words with status 400', async () => {
  const r = await send({ headers: good, body: JSON.stringify({ name: 'nope' }) });
  assert.equal(r.status, 400);
  assert.equal(JSON.parse(r.body).error, "ShipKit doesn't know that request.");
});

test('the page needs the token once; then the cookie keeps reloads working', async () => {
  assert.equal((await send({ method: 'GET', path: '/' })).status, 403);
  assert.equal((await send({ method: 'GET', path: '/?t=wrong' })).status, 403);
  const first = await send({ method: 'GET', path: `/?t=${dev.token}` });
  assert.equal(first.status, 200);
  assert.match(first.headers['set-cookie'][0], /shipkit_t=[a-f0-9]+; HttpOnly; SameSite=Strict/);
  assert.match(first.body, new RegExp(`<meta name="shipkit-token" content="${dev.token}"`));
  assert.match(first.body, /connect-src 'self'/);
  const reload = await send({ method: 'GET', path: '/', headers: { Cookie: `shipkit_t=${dev.token}` } });
  assert.equal(reload.status, 200);
  assert.match(reload.headers['content-security-policy'], /default-src 'none'/);
  assert.equal(reload.headers['x-frame-options'], 'DENY');
});

test('static files stay inside src/renderer', async () => {
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/.DS_Store', '/steps/../../main/api.js', '/%00']) {
    const r = await send({ method: 'GET', path: p });
    assert.ok([400, 403, 404].includes(r.status), `${p} -> ${r.status}`);
    assert.doesNotMatch(r.body, /createApi|"devDependencies"/);
  }
  assert.equal((await send({ method: 'GET', path: '/styles.css' })).status, 200);
});

test('POST /api/mock switches scenario (mock mode only) behind the same checks', async () => {
  assert.equal((await send({ path: '/api/mock', headers: json, body: '{"scenario":"fresh-mac"}' })).status, 403);
  const r = await send({ path: '/api/mock', headers: good, body: '{"scenario":"fresh-mac"}' });
  assert.equal(r.status, 200);
  assert.equal(dev.mock.scenario, 'fresh-mac');
  assert.equal((await send({ path: '/api/mock', headers: good, body: '{"scenario":"nope"}' })).status, 400);
  const status = JSON.parse((await send({ headers: good, body: JSON.stringify({ name: 'mac.status' }) })).body).result;
  assert.equal(status.items.homebrew.state, 'missing');
});

test('refuses to start without an explicit temporary HOME', () => {
  const real = userInfo().homedir;
  assert.throws(() => chooseHome({ argv: [], env: {} }), /SHIPKIT_DEV_HOME/);
  assert.throws(() => chooseHome({ argv: [], env: { SHIPKIT_DEV_HOME: real } }), /separate temporary folder/);
  assert.throws(() => chooseHome({ argv: [], env: { SHIPKIT_DEV_HOME: '/' } }), /separate temporary folder/);
  assert.throws(() => chooseHome({ argv: [], env: { SHIPKIT_DEV_HOME: join(real, '..') } }), /separate temporary folder/);
  const dir = join(home, 'devhome');
  assert.equal(chooseHome({ argv: [], env: { SHIPKIT_DEV_HOME: dir } }).home, dir);
  assert.equal(chooseHome({ argv: ['--real-home'], env: { HOME: real } }).real, true);
  const t = chooseHome({ argv: ['--temp-home'], env: {} });
  assert.ok(t.created && t.home.includes('shipkit-dev-'));
  if (t.home.startsWith(realpathSync(tmpdir()))) rmSync(t.home, { recursive: true, force: true });
});
