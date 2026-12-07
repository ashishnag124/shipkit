import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { bash, cleanup, makeHome, stateSet, stub, verified } from './helpers.js';

let home;
beforeEach(() => { home = makeHome(); });
afterEach(() => cleanup(home));

test('--record marks services that pass', () => {
  const r = bash(home, 'check_setup.sh', ['--record', 'github', 'cloudflare']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const v = verified(home);
  assert.equal(v.github.ok, true);
  assert.equal(v.cloudflare.ok, true);
  assert.deepEqual(Object.keys(v).sort(), ['cloudflare', 'github']);
});

test('--record marks a failing login as ok:false', () => {
  stub(home, 'gh', 'exit 1');
  const r = bash(home, 'check_setup.sh', ['--record', 'github', 'cloudflare']);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /❌ GitHub: not connected yet/);
  const v = verified(home);
  assert.equal(v.github.ok, false);
  assert.equal(v.cloudflare.ok, true);
});

test('a ✅ does not outweigh a ❌ in the same service', () => {
  const r = bash(home, 'check_setup.sh', ['--record', 'github'], { env: { GH_TOKEN: 'x' } });
  assert.match(r.stdout, /✅ GitHub: logged in as octo-test/);
  assert.match(r.stdout, /❌ A saved GitHub token \(GH_TOKEN\) is set/);
  assert.equal(verified(home).github.ok, false);
});

test('a service with only ⚪ lines and no ✅ does not pass', () => {
  stub(home, 'railway', 'exit 1');
  stateSet(home, 'plans', { data: 'railway' });
  bash(home, 'check_setup.sh', ['--record', 'railway']);
  assert.equal(verified(home).railway.ok, false);
});

test('running all records chosen services only, never unchosen ones as failures', () => {
  stub(home, 'railway', 'exit 1');
  stub(home, 'eas', 'echo "Not logged in"; exit 1');
  const r = bash(home, 'check_setup.sh', ['--record']);
  assert.match(r.stdout, /⚪ Railway: not connected yet/);
  const v = verified(home);
  for (const s of ['railway', 'domain', 'apple', 'expo', 'xcode', 'memory']) assert.equal(v[s], undefined, s);
  assert.equal(v.github.ok, true);
  assert.equal(v.cloudflare.ok, true);
  assert.ok('prereqs' in v); // depends on this Mac's Homebrew, so only presence is checked
});

test('each service gets its own "== <name>" heading', () => {
  const r = bash(home, 'check_setup.sh', ['github', 'xcode']);
  assert.match(r.stdout, /^== github\n✅ GitHub/m);
  assert.match(r.stdout, /^== xcode\n✅ Xcode 99\.0/m);
});

test('never prints secret values and never executes secrets.env', () => {
  const secrets = {
    CLOUDFLARE_DNS_API_TOKEN: 'cfFAKEtok3nAAAAbbbbCCCCddddEEEEffff1234',
    RESEND_API_KEY: 're_FAKEtok3n_9f8e7d6c5b4a',
    ANTHROPIC_API_KEY: 'sk-ant-FAKE-0000aaaa1111bbbb2222',
    ASC_KEY_ID: 'FAKEKEY9Z8',
    ASC_ISSUER_ID: '00000000-fake-4000-8000-000000000000',
    ASC_KEY_PATH: join(home, 'nope', 'key.p8'),
  };
  const pwned = [join(home, 'pwned1'), join(home, 'pwned2'), join(home, 'pwned3'), join(home, 'pwned4')];
  const lines = Object.entries(secrets).map(([k, v]) => `${k}='${v}'`);
  lines.push(
    `EVIL_ONE=$(touch ${pwned[0]})`,
    `EVIL_TWO=\`touch ${pwned[1]}\``,
    `$(touch ${pwned[2]})`,
    `export EVIL_THREE="$(touch ${pwned[3]})"`,
  );
  const cfg = join(home, '.config', 'ai-builder');
  mkdirSync(cfg, { recursive: true, mode: 0o700 });
  writeFileSync(join(cfg, 'secrets.env'), lines.join('\n') + '\n', { mode: 0o600 });
  stateSet(home, 'domain', { name: 'example.test', situation: 'cloudflare' });
  stateSet(home, 'plans', { ios: 'now', data: 'railway' });

  const r = bash(home, 'check_setup.sh', ['--record']);
  const out = r.stdout + r.stderr;
  assert.match(out, /Cloudflare DNS token: active/); // the token was read and used
  assert.match(out, /App Store Connect/);
  for (const [k, v] of Object.entries(secrets)) {
    if (k === 'ASC_KEY_PATH') continue; // a file path, shown on purpose
    assert.ok(!out.includes(v), `${k} value leaked`);
  }
  for (const f of pwned) assert.equal(existsSync(f), false, `${f} was created`);
});

test('--record without a working node fails loudly and records nothing', () => {
  stub(home, 'node', 'exit 127');
  const r = bash(home, 'check_setup.sh', ['--record', 'github']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /❌ Can't record results: Node\.js not found/);
  assert.equal(r.stdout, '');
  assert.equal(existsSync(join(home, '.config', 'ai-builder', 'state.json')), false);
});

test('without node, checking still runs but says it is guessing the choices', () => {
  stub(home, 'node', 'exit 127');
  const r = bash(home, 'check_setup.sh', ['github']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /Node\.js not found: can't read your choices/);
  assert.match(r.stdout, /✅ GitHub: logged in as octo-test/);
});

// ---------- R3-13: domain parts, and every ❌ says what to do ----------
const domainLines = (out) => out.split('== domain\n')[1].split('\n\n')[0].split('\n').filter(Boolean);

test('domain moving to Cloudflare: while nameservers are not Cloudflare\'s, only that item is ❌', () => {
  stub(home, 'dig', 'echo ns07.domaincontrol.com.; echo ns08.domaincontrol.com.');
  stateSet(home, 'domain', { name: 'example.test', situation: 'cloudflare' });
  const r = bash(home, 'check_setup.sh', ['--record', 'domain']);
  assert.equal(r.code, 1);
  const lines = domainLines(r.stdout);
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /^❌ Domain example\.test: Cloudflare isn't active for it yet — change the nameservers where you bought it/);
  assert.doesNotMatch(r.stdout, /DNS token|Zone ID/);
  assert.equal(verified(home).domain.ok, false);
});

test('domain on Cloudflare: then the DNS token and the Zone ID are checked', () => {
  stateSet(home, 'domain', { name: 'example.test', situation: 'cloudflare' });
  let r = bash(home, 'check_setup.sh', ['--record', 'domain']);
  assert.deepEqual(domainLines(r.stdout), [
    '✅ Domain example.test: active on Cloudflare',
    '❌ Cloudflare DNS token: not saved yet — save it in the Domain step',
    "❌ ShipKit hasn't found your domain on Cloudflare yet — open the Domain step and click Look again",
  ]);
  assert.equal(verified(home).domain.ok, false);
  const cfg = join(home, '.config', 'ai-builder');
  mkdirSync(cfg, { recursive: true, mode: 0o700 });
  writeFileSync(join(cfg, 'secrets.env'), "CLOUDFLARE_DNS_API_TOKEN='cfFAKEtok3nAAAAbbbbCCCCddddEEEEffff1234'\n", { mode: 0o600 });
  stateSet(home, 'domain', { name: 'example.test', situation: 'cloudflare', zoneId: '023e105f4ecef8ad9ca31a8372d0c353' });
  r = bash(home, 'check_setup.sh', ['--record', 'domain']);
  assert.deepEqual(domainLines(r.stdout), ['✅ Domain example.test: active on Cloudflare', '✅ Cloudflare DNS token: active', '✅ Zone ID saved']);
  assert.equal(verified(home).domain.ok, true);
  stub(home, 'curl', 'exit 7');
  r = bash(home, 'check_setup.sh', ['domain']);
  assert.match(r.stdout, /❌ Cloudflare DNS token: couldn't reach Cloudflare to check it — check your internet connection/);
});

test('domain left as it is passes with one line', () => {
  stateSet(home, 'domain', { name: 'example.test', situation: 'elsewhere-live', dnsPlan: 'keep' });
  const r = bash(home, 'check_setup.sh', ['--record', 'domain']);
  assert.deepEqual(domainLines(r.stdout), ['✅ Domain example.test: left exactly as it is (by choice)']);
});

test('every ❌ line says what to do in plain words and never sends the person to Terminal', () => {
  stub(home, 'gh', 'exit 1');
  stub(home, 'wrangler', 'echo "You are not authenticated. Please run wrangler login."');
  stub(home, 'railway', 'exit 1');
  stub(home, 'eas', 'echo "Not logged in"; exit 1');
  stub(home, 'xcodebuild', 'exit 1');
  stub(home, 'git', 'exit 1');
  stub(home, 'dig', 'echo ns1.example.net.');
  stateSet(home, 'plans', { ios: 'now', data: 'railway' });
  stateSet(home, 'domain', { name: 'example.test', situation: 'buy' });
  const cfg = join(home, '.config', 'ai-builder');
  mkdirSync(cfg, { recursive: true, mode: 0o700 });
  writeFileSync(join(cfg, 'secrets.env'), "ASC_KEY_ID='FAKEKEY9Z8'\n", { mode: 0o644 });
  const r = bash(home, 'check_setup.sh', [], { env: { GH_TOKEN: 'x', CLOUDFLARE_API_TOKEN: 'y', RAILWAY_TOKEN: 'z' } });
  const bad = r.stdout.split('\n').filter((l) => l.startsWith('❌'));
  assert.ok(bad.length >= 10, r.stdout);
  for (const l of bad) {
    assert.match(l, / — \S/, l);
    assert.doesNotMatch(l, /Terminal|chmod|run:/, l);
  }
  for (const want of ['GitHub: not connected yet — click Connect GitHub', 'Cloudflare: not connected yet — click Connect Cloudflare', 'Railway: not connected yet — click Connect Railway', 'Expo: not connected yet — click Connect Expo']) {
    assert.ok(bad.some((l) => l.includes(want)), want);
  }
  assert.match(r.stdout, /^== github$/m);
});

// ---------- apple: no key yet while still waiting for access is one wait line ----------
const appleLines = (out) => out.split('== apple\n')[1].split('\n\n')[0].split('\n').filter(Boolean);

test('apple without a key: one wait line naming who is being waited on, never a pass', () => {
  stateSet(home, 'plans', { ios: 'now' });
  const cases = [
    [{ owner: 'me', approved: false }, "❌ App Store Connect: Apple hasn't finished approving your developer account yet — nothing to do but wait for Apple's email"],
    [{ owner: 'other', invited: false }, "❌ App Store Connect: the owner hasn't added you to their Apple team yet — nothing for you to do until they do"],
    [{ owner: 'company' }, "❌ App Store Connect: your company's Apple account isn't ready yet — nothing for you to do until Apple approves it or someone there adds you to its Apple team"],
    [{ owner: 'other', invited: true }, '❌ App Store Connect key: not saved yet — add it in the iPhone step'],
    [{ owner: 'me', approved: true, invited: null }, '❌ App Store Connect key: not saved yet — add it in the iPhone step'],
  ];
  for (const [apple, line] of cases) {
    stateSet(home, 'apple', apple);
    const r = bash(home, 'check_setup.sh', ['--record', 'apple']);
    assert.deepEqual(appleLines(r.stdout), [line], JSON.stringify(apple));
    assert.equal(verified(home).apple.ok, false);
  }
});
