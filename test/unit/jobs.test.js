import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { withTempHome } from './home.js';

const { lib } = await withTempHome();
const { createJobs, which, stripTokenEnv } = await import('../../src/main/core/jobs.js');

// A controllable child process: write chunks, then exit.
function fakeChild() {
  const p = new EventEmitter();
  p.stdout = new PassThrough();
  p.stderr = new PassThrough();
  p.stdin = new PassThrough();
  p.kill = () => { setImmediate(() => p.emit('close', null)); return true; };
  p.say = (s, stream = 'stdout') => new Promise((r) => { p[stream].write(s); setImmediate(r); });
  p.exit = (code) => new Promise((r) => { p.emit('close', code); setImmediate(r); });
  return p;
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function startFake(jobs, key, opts = {}) {
  const child = fakeChild();
  jobs.start(key, { cmd: 'x', args: [], spawn: () => child, ...opts });
  return child;
}

const TOKEN = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';

test('a token split across two chunks never shows, not even in part', async () => {
  const jobs = createJobs();
  const c = startFake(jobs, 'login-github');
  await c.say(`your token is ${TOKEN.slice(0, 14)}`);
  // Between chunks: the unfinished line is held back, so no fragment is visible.
  assert.doesNotMatch(jobs.view('login-github').tail, /ghp_/);
  await c.say(`${TOKEN.slice(14)} done\n`);
  const v = jobs.view('login-github');
  assert.doesNotMatch(v.tail, /ghp_|A1b2C3|Q7r8/);
  assert.match(v.tail, /your token is \[hidden\] done/);
  await c.exit(0);
});

test('stored secret values are hidden even when split across chunks', async () => {
  lib.setSecret('CLOUDFLARE_DNS_API_TOKEN', 'cfTokenValue1234567890abc');
  const jobs = createJobs();
  const c = startFake(jobs, 'mac-tools');
  await c.say('using cfTokenVal', 'stderr');
  await c.say('ue1234567890abc here\n', 'stderr');
  await c.exit(0);
  const v = jobs.view('mac-tools');
  assert.doesNotMatch(v.tail, /cfTokenVal|1234567890abc/);
  assert.match(v.tail, /using \[hidden\] here/);
});

test('an unfinished line (a prompt) shows after a short pause, redacted', async () => {
  const jobs = createJobs();
  const c = startFake(jobs, 'login-railway');
  await c.say('Press Enter to open the browser...');
  await tick(400);
  assert.match(jobs.view('login-railway').tail, /Press Enter to open the browser/);
  await c.exit(0);
});

test('one-time code and last https URL are parsed; ANSI codes are stripped', async () => {
  const jobs = createJobs();
  const c = startFake(jobs, 'login-github');
  await c.say('\x1b[33m!\x1b[0m First copy your one-time code: ab12-cd34\n');
  await c.say('Open https://github.com/login/device then https://github.com/login/device?x=1\n');
  const v = jobs.view('login-github');
  assert.equal(v.code, 'AB12-CD34');
  assert.equal(v.url, 'https://github.com/login/device?x=1');
  assert.ok(!v.tail.includes('\x1b'));
  await c.exit(0);
});

test('progress lines become {done,total,label} and stay out of the tail', async () => {
  const jobs = createJobs();
  const c = startFake(jobs, 'mac-tools', { progressLabel: (id) => ({ python: 'Python' }[id] || id) });
  await c.say('progress 3 9 python\npython installing\n');
  let v = jobs.view('mac-tools');
  assert.deepEqual(v.progress, { done: 3, total: 9, label: 'Python' });
  assert.doesNotMatch(v.tail, /progress/);
  await c.say('progress 9 9 -\n');
  await c.exit(0);
  v = jobs.view('mac-tools');
  assert.deepEqual(v.progress, { done: 9, total: 9, label: '' });
  assert.equal(v.state, 'done');
});

test('onDone runs only on exit 0; failures and cancel are reported', async () => {
  let ran = 0;
  const jobs = createJobs();
  const c1 = startFake(jobs, 'a', { onDone: () => { ran++; } });
  await c1.exit(1);
  assert.equal(jobs.view('a').state, 'failed');
  const c2 = startFake(jobs, 'a', { onDone: () => { ran++; } });
  await c2.exit(0);
  await tick();
  assert.equal(jobs.view('a').state, 'done');
  assert.equal(ran, 1);
  startFake(jobs, 'b');
  jobs.cancel('b');
  await tick();
  assert.equal(jobs.view('b').state, 'failed');
  assert.match(jobs.view('b').tail, /Stopped/);
});

test('only one running job per key', async () => {
  const jobs = createJobs();
  let spawned = 0;
  const child = fakeChild();
  const spec = { cmd: 'x', spawn: () => { spawned++; return child; } };
  jobs.start('k', spec);
  jobs.start('k', spec);
  assert.equal(spawned, 1);
  await child.exit(0);
});

test('a missing tool fails in plain words (real spawn, argument array)', async () => {
  const jobs = createJobs();
  jobs.start('x', { cmd: 'shipkit-no-such-tool', args: ['--x'], env: { PATH: '/nonexistent' } });
  await tick(100);
  const v = jobs.view('x');
  assert.equal(v.state, 'failed');
  assert.match(v.tail, /isn't installed yet/);
});

test('unknown job key gives state none', () => {
  assert.deepEqual(createJobs().view('nope'), { key: 'nope', state: 'none', code: null, url: null, tail: '', seconds: 0, progress: null });
});

test('which() looks up PATH in JS', () => {
  assert.equal(which('sh', { PATH: '/nonexistent:/bin' }), '/bin/sh');
  assert.equal(which('shipkit-no-such-tool', { PATH: '/bin' }), null);
  assert.equal(which('../sh', { PATH: '/bin' }), null);
  assert.equal(which('sh', { PATH: 'relative/dir' }), null);
});

test('token env vars are stripped for logins', () => {
  const env = stripTokenEnv({ PATH: '/bin', GH_TOKEN: 'x', GITHUB_TOKEN: 'x', CLOUDFLARE_API_TOKEN: 'x', RAILWAY_TOKEN: 'x', EXPO_TOKEN: 'x' });
  assert.deepEqual(env, { PATH: '/bin' });
});

test('hasRunningJobs covers process and task jobs', async () => {
  const jobs = createJobs();
  assert.equal(jobs.hasRunningJobs(), false);
  const child = startFake(jobs, 'p');
  assert.equal(jobs.hasRunningJobs(), true);
  await child.exit(0);
  await tick();
  assert.equal(jobs.hasRunningJobs(), false);
  let release;
  jobs.startTask('t', () => new Promise((r) => { release = r; }));
  assert.equal(jobs.hasRunningJobs(), true);
  await tick();
  release();
  await tick();
  assert.equal(jobs.hasRunningJobs(), false);
});
