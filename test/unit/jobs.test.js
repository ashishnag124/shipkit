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
  assert.deepEqual(createJobs().view('nope'), { key: 'nope', state: 'none', code: null, url: null, tail: '', seconds: 0, progress: null, reason: null, waitingOn: null, failures: 0 });
});

test('failures are counted per key across restarts (for "Still not working?" after a reload); a stop doesn\'t count', async () => {
  const jobs = createJobs();
  await startFake(jobs, 'login-github').exit(1);
  assert.equal(jobs.view('login-github').failures, 1);
  jobs.reset('login-github');
  assert.equal(jobs.view('login-github').failures, 1);
  await startFake(jobs, 'login-github').exit(1);
  assert.equal(jobs.view('login-github').failures, 2);
  startFake(jobs, 'login-github');
  jobs.cancel('login-github');
  await tick();
  assert.equal(jobs.view('login-github').failures, 2);
  assert.equal(jobs.view('login-cloudflare').failures, 0);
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

// ---------- JobView.reason and task jobs (R3-2, R3-12) ----------
const { failureReason } = await import('../../src/main/core/jobs.js');

test('reason is null while running and after success', async () => {
  const jobs = createJobs();
  const c = startFake(jobs, 'r', { retry: 'Connect GitHub', login: true });
  assert.equal(jobs.view('r').reason, null);
  await c.exit(0);
  await tick();
  assert.equal(jobs.view('r').reason, null);
});

test('reason explains cancel, timeout, missing tool, network, denied and the rest, never raw CLI text', async () => {
  const opts = { retry: 'Connect GitHub', tool: 'The GitHub tool', login: true };
  const jobs = createJobs();
  startFake(jobs, 'c', opts);
  jobs.cancel('c');
  await tick();
  assert.match(jobs.view('c').reason, /^You stopped this\. Click Connect GitHub to start again\.$/);

  startFake(jobs, 't', { ...opts, timeoutMs: 1 });
  await tick(20);
  assert.equal(jobs.view('t').reason, "The browser page wasn't finished in time. Click Connect GitHub again and finish on the page that opens.");

  jobs.start('n', { cmd: 'shipkit-no-such-tool', env: { PATH: '/nonexistent' }, ...opts });
  await tick(100);
  assert.equal(jobs.view('n').reason, "The GitHub tool isn't installed yet. Go back to Set up your Mac.");

  const net = startFake(jobs, 'w', opts);
  await net.say('error connecting to api.github.com: dial tcp: lookup api.github.com: getaddrinfo ENOTFOUND\n');
  await net.exit(1);
  assert.match(jobs.view('w').reason, /couldn't reach the internet.*click Connect GitHub again/);
  assert.doesNotMatch(jobs.view('w').reason, /ENOTFOUND|getaddrinfo/);

  const denied = startFake(jobs, 'd', opts);
  await denied.say('error: access_denied: The user has denied your application access.\n');
  await denied.exit(1);
  assert.match(jobs.view('d').reason, /closed or not allowed.*Click Connect GitHub again/);

  const other = startFake(jobs, 'o', opts);
  await other.say('panic: something odd at 0x1234\n');
  await other.exit(3);
  assert.equal(jobs.view('o').reason, "It didn't finish. Click Connect GitHub again; if it keeps happening, use Copy diagnostics in Help and send it to whoever helps you.");
  assert.match(jobs.view('o').tail, /panic/); // tail stays as is for helpers
});

test('a job spec can map its own failure lines to a reason', () => {
  const job = { lines: ['tools fail Homebrew first'], cancelled: false };
  assert.equal(failureReason(job, { retry: 'Install all', reason: (t) => (/Homebrew first/.test(t) ? 'Install Homebrew first.' : null) }), 'Install Homebrew first.');
  assert.match(failureReason({ lines: ['x'] }, {}), /Click the button again/);
});

test('task jobs: exec runs processes into the job, waiting sets waitingOn, cancel stops sleep and process', async () => {
  const jobs = createJobs();
  const child = fakeChild();
  let progressSeen = null;
  jobs.startTask('chain', async (task) => {
    task.waiting('Apple’s pop-up');
    await task.sleep(10);
    task.waiting(null);
    const r = await task.exec({ cmd: 'x', spawn: () => child }, { onProgress: (p) => { progressSeen = p; } });
    if (task.cancelled()) return null;
    return r;
  }, { retry: 'Install everything' });
  await tick(1);
  assert.equal(jobs.view('chain').waitingOn, 'Apple’s pop-up');
  await tick(30);
  assert.equal(jobs.view('chain').waitingOn, null);
  await child.say('progress 1 3 git\nhello\n');
  assert.deepEqual(progressSeen, { done: 1, total: 3, label: 'git' });
  assert.equal(jobs.view('chain').progress, null); // the chain sets its own progress
  assert.match(jobs.view('chain').tail, /hello/);
  jobs.cancel('chain');
  await tick(20);
  const v = jobs.view('chain');
  assert.equal(v.state, 'failed');
  assert.equal(v.reason, 'You stopped this. Click Install everything to start again.');
  assert.equal(v.waitingOn, null);

  // Cancel during a sleep ends the wait at once.
  const started = Date.now();
  jobs.startTask('sleepy', async (task) => { await task.sleep(60_000); });
  jobs.cancel('sleepy');
  await tick(10);
  assert.equal(jobs.view('sleepy').state, 'failed');
  assert.ok(Date.now() - started < 1000);
});

test('a task error with a reason shows that reason', async () => {
  const jobs = createJobs();
  jobs.startTask('e', async () => { throw Object.assign(new Error('x'), { reason: 'Do this instead.' }); });
  await tick();
  assert.equal(jobs.view('e').reason, 'Do this instead.');
});
