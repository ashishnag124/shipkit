// check_setup.sh email / emaildomain: Resend's answers → ✅/❌/⚪ lines and --record, with a
// stub curl in a throwaway HOME (never the real Resend). The key reaches curl on stdin only.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { bash, cleanup, makeHome, stateSet, stub, verified } from './helpers.js';

const KEY = 're_FAKE1234_abcdefghijklmnopqrstuvwx'; // fake
let home;
beforeEach(() => {
  home = makeHome();
  stub(home, 'curl', `cat > "$HOME/curl-stdin"
printf '%s\\n' "$@" >> "$HOME/curl-args"
case "$*" in
  *api.resend.com/domains/*) cat "$HOME/reply-domain" 2>/dev/null;;
  *api.resend.com/domains*) cat "$HOME/reply-domains" 2>/dev/null;;
  *) echo '{"result":{"status":"active"},"success":true}';;
esac`);
  stateSet(home, 'plans', { email: 'yes' });
});
afterEach(() => cleanup(home));

function saveKey() {
  mkdirSync(join(home, '.config', 'ai-builder'), { recursive: true });
  writeFileSync(join(home, '.config', 'ai-builder', 'secrets.env'), `RESEND_API_KEY='${KEY}'\n`, { mode: 0o600 });
}
// What the stub prints: the body, a newline, then the status code (like curl -w '\n%{http_code}').
const reply = (file, code, body) => writeFileSync(join(home, file), `${JSON.stringify(body)}\n${code}`);
const lines = (out, svc) => out.split(`== ${svc}\n`)[1].split('\n\n')[0].trim();

test('no key saved: ❌ and recorded as not working', () => {
  const r = bash(home, 'check_setup.sh', ['--record', 'email']);
  assert.equal(lines(r.stdout, 'email'), '❌ Resend API key: not saved yet — paste it in the Email sending step');
  assert.equal(verified(home).email.ok, false);
});

test('Resend accepts the key: ✅, recorded; the key is sent on stdin, never as an argument or in the output', () => {
  saveKey();
  reply('reply-domains', 200, { object: 'list', has_more: false, data: [] });
  const r = bash(home, 'check_setup.sh', ['--record', 'email']);
  assert.equal(lines(r.stdout, 'email'), '✅ Resend API key works');
  assert.equal(verified(home).email.ok, true);
  const args = readFileSync(join(home, 'curl-args'), 'utf8');
  assert.match(args, /https:\/\/api\.resend\.com\/domains\?limit=1/);
  assert.ok(!args.includes(KEY));
  assert.equal(readFileSync(join(home, 'curl-stdin'), 'utf8'), `Authorization: Bearer ${KEY}\n`);
  assert.ok(!r.stdout.includes(KEY) && !r.stderr.includes(KEY));
});

test('Resend\'s refusals become plain ❌ lines', () => {
  saveKey();
  const cases = [
    [401, { statusCode: 401, name: 'restricted_api_key', message: 'This API key is restricted to only send emails' }, '❌ Resend API key: it can only send emails — make a new one with Full access and paste it in the Email sending step'],
    [400, { statusCode: 400, name: 'validation_error', message: 'API key is invalid' }, '❌ Resend didn\'t accept the API key — make a new one and paste it in the Email sending step'],
    [401, { statusCode: 401, name: 'missing_api_key', message: 'Missing API key' }, '❌ Resend didn\'t accept the API key — make a new one and paste it in the Email sending step'],
    [429, { statusCode: 429, name: 'rate_limit_exceeded', message: 'Too many requests' }, '❌ Resend is busy right now — wait a minute, then click Check again'],
    [500, { statusCode: 500, name: 'internal_server_error', message: 'x' }, '❌ Resend: couldn\'t check the API key right now (error 500) — click Check again in a minute'],
  ];
  for (const [code, body, want] of cases) {
    reply('reply-domains', code, body);
    const r = bash(home, 'check_setup.sh', ['--record', 'email']);
    assert.equal(lines(r.stdout, 'email'), want);
    assert.equal(verified(home).email.ok, false);
  }
  writeFileSync(join(home, 'reply-domains'), '\n000');
  assert.equal(lines(bash(home, 'check_setup.sh', ['email']).stdout, 'email'), '❌ Resend: couldn\'t reach it to check the API key — check your internet connection, then click Check again');
});

test('sending from a domain: not chosen until registered at Resend (⚪ in a full run)', () => {
  saveKey();
  reply('reply-domains', 200, { object: 'list', data: [] });
  const r = bash(home, 'check_setup.sh', ['--record']);
  assert.equal(lines(r.stdout, 'emaildomain'), '⚪ Sending from your own domain: not set up — open the Email sending step');
  assert.equal(verified(home).emaildomain, undefined);
});

test('sending from a domain: verified ✅, a wait after ShipKit added the records, otherwise something to do', () => {
  saveKey();
  stateSet(home, 'email', { domain: 'example.com', domainId: 'd91cd9bd-1176-453e-8fc1-35364d380206', setup: 'cloudflare', recordsAdded: true });
  // Records first, so a record's own "status" can't be mistaken for the domain's.
  const body = (status) => ({ object: 'domain', records: [{ record: 'DKIM', status: 'verified' }], id: 'd91cd9bd-1176-453e-8fc1-35364d380206', name: 'example.com', status });
  reply('reply-domain', 200, body('verified'));
  let r = bash(home, 'check_setup.sh', ['--record', 'emaildomain']);
  assert.equal(lines(r.stdout, 'emaildomain'), '✅ Sending from example.com: verified by Resend');
  assert.match(readFileSync(join(home, 'curl-args'), 'utf8'), /https:\/\/api\.resend\.com\/domains\/d91cd9bd-1176-453e-8fc1-35364d380206/);
  assert.equal(verified(home).emaildomain.ok, true);

  reply('reply-domain', 200, body('pending'));
  r = bash(home, 'check_setup.sh', ['--record', 'emaildomain']);
  assert.equal(lines(r.stdout, 'emaildomain'), '❌ Sending from example.com: waiting for Resend to see the new records — usually minutes, can take longer');
  assert.equal(verified(home).emaildomain.ok, false);

  stateSet(home, 'email.recordsAdded', false);
  assert.equal(lines(bash(home, 'check_setup.sh', ['emaildomain']).stdout, 'emaildomain'), '❌ Sending from example.com: the records aren\'t added yet — open the Email sending step and click Set up example.com');
  stateSet(home, 'email.setup', 'elsewhere');
  assert.equal(lines(bash(home, 'check_setup.sh', ['emaildomain']).stdout, 'emaildomain'), '❌ Sending from example.com: not verified yet — whoever manages example.com needs to add Resend\'s records (see For a helper in the Email sending step)');

  reply('reply-domain', 200, body('failed'));
  assert.equal(lines(bash(home, 'check_setup.sh', ['emaildomain']).stdout, 'emaildomain'), '❌ Sending from example.com: Resend couldn\'t verify it (failed) — open the Email sending step');
  reply('reply-domain', 404, { statusCode: 404, name: 'not_found', message: 'Domain not found' });
  assert.equal(lines(bash(home, 'check_setup.sh', ['emaildomain']).stdout, 'emaildomain'), '❌ Sending from example.com: Resend doesn\'t have this domain any more — open the Email sending step to set it up again');
});

test('sending from a domain: a saved id that isn\'t an id is never put into the URL', () => {
  saveKey();
  stateSet(home, 'email', { domain: 'example.com', domainId: '../../emails' });
  const r = bash(home, 'check_setup.sh', ['emaildomain']);
  assert.equal(lines(r.stdout, 'emaildomain'), '❌ Sending from example.com: ShipKit\'s saved details look wrong — open the Email sending step to set it up again');
});
