import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTempHome } from './home.js';

await withTempHome();
const { loginJobSpec, loginEnv, gitIdentity, parseWranglerWhoami, parseRailwayWhoami, parseEasWhoami, accountWhoami } = await import('../../src/main/core/logins.js');
const { macArgs, macJobSpec, parseMacItems } = await import('../../src/main/core/mac.js');

const env = loginEnv({ env: { PATH: '/usr/bin:/bin', HOME: '/tmp/x', GH_TOKEN: 'secret', CLOUDFLARE_API_TOKEN: 'secret' } });
const identity = async () => ({ current: { email: '' }, proposed: null });

test('login specs match the legacy commands, as argument arrays, without token env vars', () => {
  assert.equal(env.GH_TOKEN, undefined);
  assert.equal(env.CLOUDFLARE_API_TOKEN, undefined);
  const gh = loginJobSpec('github', { env, identity });
  assert.equal(gh.cmd, 'gh');
  assert.deepEqual(gh.args, ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web']);
  assert.equal(gh.env.GH_BROWSER, '/usr/bin/true');
  assert.equal(typeof gh.onDone, 'function');
  const cf = loginJobSpec('cloudflare-device', { env: { PATH: '/nonexistent' }, identity });
  assert.deepEqual([cf.cmd, ...cf.args], ['npx', '--yes', 'wrangler', 'login', '--device']);
  assert.deepEqual([loginJobSpec('expo', { env, identity }).cmd, ...loginJobSpec('expo', { env, identity }).args], ['eas', 'login', '--browser']);
  const rw = loginJobSpec('railway', { env, identity, platform: 'darwin' });
  assert.deepEqual([rw.cmd, ...rw.args], ['script', '-q', '/dev/null', 'railway', 'login']);
  assert.throws(() => loginJobSpec('gitlab', { env, identity }), /Unknown login/);
});

test('GitHub follow-up: setup-git, then identity only when no email is set', async () => {
  const calls = [];
  const exec = async (cmd, args) => { calls.push([cmd, ...args].join(' ')); return { code: 0, stdout: '' }; };
  let applied = 0;
  const spec = loginJobSpec('github', { env, exec, identity: async (apply) => { if (apply) applied++; return { current: { email: '' }, proposed: { email: 'x' } }; } });
  await spec.onDone();
  assert.deepEqual(calls, ['gh auth setup-git']);
  assert.equal(applied, 1);
  const spec2 = loginJobSpec('github', { env, exec, identity: async (apply) => { if (apply) applied++; return { current: { email: 'me@x' }, proposed: { email: 'x' } }; } });
  await spec2.onDone();
  assert.equal(applied, 1);
});

test('gitIdentity builds the noreply address and refuses odd gh output', async () => {
  const exec = async (cmd, args) => {
    if (cmd === 'gh') return { code: 0, stdout: '123\toctocat\tMona\n' };
    return { code: 0, stdout: args.includes('user.email') ? '' : 'Someone\n' };
  };
  const r = await gitIdentity(false, { exec });
  assert.deepEqual(r.proposed, { name: 'Mona', email: '123+octocat@users.noreply.github.com' });
  const odd = await gitIdentity(false, { exec: async (cmd) => ({ code: 0, stdout: cmd === 'gh' ? 'x; rm\tbad login\t\n' : '' }) });
  assert.equal(odd.proposed, null);
});

test('mac_setup.sh arguments come from state only', () => {
  assert.deepEqual(macArgs('tools', {}), ['tools']);
  assert.deepEqual(macArgs('tools', { plans: { ios: 'now', data: 'railway' } }), ['tools', 'ios', 'railway']);
  assert.deepEqual(macArgs('claude', {}), ['claude']);
  assert.throws(() => macArgs('bootstrap', {}), /Unknown action/);
  const spec = macJobSpec('clt', {}, { scriptsDir: '/s', env: { PATH: '/bin' } });
  assert.deepEqual([spec.cmd, ...spec.args], ['/bin/bash', '/s/mac_setup.sh', 'clt']);
  assert.equal(spec.timeoutMs, 60 * 60_000);
});

test('parseMacItems keeps state and detail', () => {
  assert.deepEqual(parseMacItems('clt ok /Library/Developer/CommandLineTools\nuv missing \nxcode not-selected installed; choose it\n'), {
    clt: { state: 'ok', detail: '/Library/Developer/CommandLineTools' },
    uv: { state: 'missing', detail: '' },
    xcode: { state: 'not-selected', detail: 'installed; choose it' },
  });
});

test('wrangler whoami: email from the logged-in line or a lone table address, else null', () => {
  assert.equal(parseWranglerWhoami('Getting User settings...\n👋 You are logged in with an OAuth Token, associated with the email linda@example.com.\n'), 'linda@example.com');
  assert.equal(parseWranglerWhoami('\x1b[1mYou are logged in with an API Token.\x1b[0m\n┌──────────┬──────┐\n│ linda@example.com\'s Account │ abc123 │\n└──┘'), 'linda@example.com');
  assert.equal(parseWranglerWhoami('You are logged in.\n│ a@example.com │\n│ b@example.com │'), null);
  assert.equal(parseWranglerWhoami('You are not authenticated. Please run `wrangler login`.'), null);
  assert.equal(parseWranglerWhoami('linda@example.com'), null); // no "logged in" phrase
  assert.equal(parseWranglerWhoami(''), null);
});

test('railway whoami: JSON or "Logged in as" text, else null', () => {
  assert.equal(parseRailwayWhoami('{"name":"Linda","email":"linda@example.com"}'), 'linda@example.com');
  assert.equal(parseRailwayWhoami('{"user":{"email":"linda@example.com"}}'), 'linda@example.com');
  assert.equal(parseRailwayWhoami('{"email":"not an email"}'), null);
  assert.equal(parseRailwayWhoami('{"email":5}'), null);
  assert.equal(parseRailwayWhoami('Logged in as Linda (linda@example.com) 👋'), 'linda@example.com');
  assert.equal(parseRailwayWhoami('Unauthorized. Please login with `railway login`'), null);
  assert.equal(parseRailwayWhoami('Not logged in as linda@example.com'), null);
});

test('eas whoami: the username line, else null', () => {
  assert.equal(parseEasWhoami('linda\n'), 'linda');
  assert.equal(parseEasWhoami('linda-builds\nlinda@example.com\n\nAccounts:\n• linda (Role: Owner)\n'), 'linda-builds');
  assert.equal(parseEasWhoami('Logged in as linda_b'), 'linda_b');
  assert.equal(parseEasWhoami('Not logged in'), null);
  assert.equal(parseEasWhoami('Error: something went wrong here'), null);
  assert.equal(parseEasWhoami(''), null);
});

test('accountWhoami: argument arrays, the given env and a short timeout; failures give null', async () => {
  const calls = [];
  const exec = (out, code = 0) => async (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { code, stdout: out }; };
  assert.equal(await accountWhoami('railway', { env, exec: exec('{"email":"r@example.com"}') }), 'r@example.com');
  assert.deepEqual([calls[0].cmd, ...calls[0].args], ['railway', 'whoami', '--json']);
  assert.equal(calls[0].opts.env, env);
  assert.equal(calls[0].opts.env.GH_TOKEN, undefined);
  assert.ok(calls[0].opts.timeout <= 15_000);
  assert.equal(await accountWhoami('expo', { env, exec: exec('linda\n') }), 'linda');
  assert.deepEqual([calls[1].cmd, ...calls[1].args], ['eas', 'whoami']);
  assert.equal(await accountWhoami('cloudflare', { env: { PATH: '/nonexistent' }, exec: exec('You are logged in, associated with the email c@example.com.') }), 'c@example.com');
  assert.deepEqual([calls[2].cmd, ...calls[2].args], ['npx', '--yes', 'wrangler', 'whoami']);
  assert.equal(await accountWhoami('expo', { env, exec: exec('linda', 1) }), null);
  assert.equal(await accountWhoami('expo', { env, exec: async () => { throw new Error('spawn failed'); } }), null);
  assert.equal(await accountWhoami('github', { env, exec: exec('x') }), null);
});
