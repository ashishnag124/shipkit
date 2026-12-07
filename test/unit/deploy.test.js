import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { withTempHome } from './home.js';

const { home, lib } = await withTempHome();
const { parseTestPageUrl, writeTestProject, deploySpec, deployReason, runTestDeploy } = await import('../../src/main/core/deploy.js');
const { isAllowedExternalUrl } = await import('../../src/main/external.js');
const { createApi } = await import('../../src/main/api.js');
const { createMock } = await import('../../src/main/core/mock.js');
const { createJobs } = await import('../../src/main/core/jobs.js');

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function settle(api, key = 'test-page') {
  for (let i = 0; i < 300; i++) {
    const j = await api.call('job.get', { key });
    if (j.state !== 'running') return j;
    await tick();
  }
  throw new Error('job did not finish');
}
const savedUrl = () => lib.readState().cloudflare?.testPage?.url;
const reset = () => lib.patchState({ cloudflare: { testPage: null } });

test('reads the test page URL out of wrangler deploy output', () => {
  const out = [
    'Total Upload: 0.34 KiB / gzip: 0.24 KiB',
    'Uploaded shipkit-test-page (1.20 sec)',
    'Deployed shipkit-test-page triggers (0.40 sec)',
    '  https://shipkit-test-page.ada-lovelace.workers.dev',
    'Current Version ID: 0f1e2d3c-aaaa-bbbb-cccc-1234567890ab',
  ].join('\n');
  assert.equal(parseTestPageUrl(out), 'https://shipkit-test-page.ada-lovelace.workers.dev');
  assert.equal(parseTestPageUrl('see https://shipkit-test-page.ada.workers.dev/.'), 'https://shipkit-test-page.ada.workers.dev');
  for (const bad of [
    '',
    'https://dash.cloudflare.com/abc/workers/onboarding',
    'https://other-worker.ada.workers.dev',
    'https://shipkit-test-page.ada.workers.dev.evil.example',
    'http://shipkit-test-page.ada.workers.dev',
    'https://shipkit-test-page.a.b.workers.dev',
  ]) assert.equal(parseTestPageUrl(bad), null, bad);
});

test('writes the project inside the temp HOME only', () => {
  const dir = writeTestProject({ projectsDir: '~/Projects' });
  assert.equal(dir, join(home, 'Projects', 'shipkit-test-page'));
  assert.ok(dir.startsWith(home + sep));
  const cfg = readFileSync(join(dir, 'wrangler.jsonc'), 'utf8');
  assert.match(cfg, /"name": "shipkit-test-page"/);
  assert.match(cfg, /"compatibility_date": "\d{4}-\d{2}-\d{2}"/);
  assert.match(cfg, /"directory": "\.\/public"/);
  assert.match(readFileSync(join(dir, 'public', 'index.html'), 'utf8'), /It works/);

  for (const outside of ['/tmp/shipkit-outside', '~/../elsewhere', '/']) {
    assert.throws(() => writeTestProject({ projectsDir: outside }), /inside your home folder/, outside);
  }
  assert.equal(existsSync('/tmp/shipkit-outside'), false);
  assert.deepEqual(readdirSync(home).filter((f) => f === 'elsewhere'), []);
});

test('the real command is an argument array run in the project folder, never a shell', () => {
  const spec = deploySpec('/x/shipkit-test-page', { env: { PATH: '' } });
  assert.equal(spec.cmd, 'npx');
  assert.deepEqual(spec.args, ['--yes', 'wrangler', 'deploy']);
  assert.equal(typeof spec.spawn, 'function'); // node's spawn with cwd = the project folder
});

test('external links: only the exact saved test page, never the rest of workers.dev', () => {
  const saved = 'https://shipkit-test-page.ada.workers.dev';
  assert.equal(isAllowedExternalUrl(saved, { testPageUrl: saved }), true);
  assert.equal(isAllowedExternalUrl(saved + '/', { testPageUrl: saved }), true);
  assert.equal(isAllowedExternalUrl(saved), false);
  for (const other of [
    'https://shipkit-test-page.bob.workers.dev',
    'https://evil.ada.workers.dev',
    'https://workers.dev',
    `${saved}/other-page`,
    `${saved}:8443`,
    'http://shipkit-test-page.ada.workers.dev',
  ]) assert.equal(isAllowedExternalUrl(other, { testPageUrl: saved }), false, other);
  // A saved value that isn't a test page URL opens nothing extra.
  assert.equal(isAllowedExternalUrl('https://evil.example/', { testPageUrl: 'https://evil.example/' }), false);
});

test('first deploy without a workers.dev subdomain: plain words, no jargon', () => {
  const steps = deployReason('You can either deploy your worker to one or more routes by specifying them in your wrangler.jsonc file, or register a workers.dev subdomain here:\nhttps://dash.cloudflare.com/abc/workers/onboarding');
  // What happened, then short steps: open Cloudflare first, Try again last.
  assert.ok(Array.isArray(steps) && steps.length >= 3);
  assert.match(steps[0], /free web address/);
  assert.match(steps[1], /Open Cloudflare/);
  assert.match(steps.at(-1), /Try again/);
  const r = steps.join('\n');
  assert.match(r, /Workers & Pages/);
  assert.match(r, /subdomain/);
  assert.doesNotMatch(r, /\bdeploy|\bCLI\b|\brepo\b|Worker\b/);
  assert.match(deployReason('could not resolve host'), /internet/);
});

test('happy (mock): saves the URL and allows exactly that link', async () => {
  reset();
  const mock = createMock({ scenario: 'happy', delayMs: 1 });
  const api = createApi({ mock });
  const start = await api.call('testPage.start', {});
  assert.equal(start.key, 'test-page');
  const job = await settle(api);
  assert.equal(job.state, 'done');
  assert.equal(savedUrl(), 'https://shipkit-test-page.example-name.workers.dev');
  assert.ok(lib.readState().cloudflare.testPage.at);
  assert.deepEqual(await api.call('external.open', { url: savedUrl() }), { opened: true });
  await assert.rejects(api.call('external.open', { url: 'https://someone-else.example-name.workers.dev' }), /short list/);
  assert.deepEqual(mock.world().opened, [savedUrl()]);
});

test('failure (mock fail-logins): no URL saved, plain reason, link stays blocked', async () => {
  reset();
  const api = createApi({ mock: createMock({ scenario: 'fail-logins', delayMs: 1 }) });
  await api.call('testPage.start', {});
  const job = await settle(api);
  assert.equal(job.state, 'failed');
  assert.ok(Array.isArray(job.reason)); // the steps reach the page as steps
  assert.match(job.reason[0], /free web address/);
  assert.equal(job.url, 'https://dash.cloudflare.com/mock-account/workers/onboarding');
  assert.equal(savedUrl() ?? null, null);
  await assert.rejects(api.call('external.open', { url: 'https://shipkit-test-page.example-name.workers.dev' }), /short list/);
});

test('a deploy that exits 0 but prints no URL saves nothing', async () => {
  reset();
  const jobs = createJobs();
  const quiet = { cmd: process.execPath, args: ['-e', 'console.log("Deployed, no URL")'] };
  jobs.startTask('t', (task) => runTestDeploy({ spec: () => quiet }, task));
  while (jobs.view('t').state === 'running') await tick();
  assert.equal(jobs.view('t').state, 'failed');
  assert.equal(savedUrl() ?? null, null);
});

test('the page cannot set the saved test page itself', async () => {
  reset();
  const api = createApi({ mock: createMock({ delayMs: 1 }) });
  await assert.rejects(api.call('state.patch', { patch: { cloudflare: { testPage: { url: 'https://shipkit-test-page.x.workers.dev' } } } }), /can't be set/);
  assert.equal(savedUrl() ?? null, null);
});
