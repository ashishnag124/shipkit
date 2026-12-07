// Mock mode (dev and tests only): scripted fakes for the edges that would touch
// real installers, accounts or the network. State, secrets, profile and memory
// files still go through the real code (in a temp HOME). No Electron imports.
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import {
  CFG, HOME, ensureCfg, readState, patchState, recordVerified, secretPresence, services, dnsOnCloudflare, readSnapshot, validDomain, writeMemoryFiles,
} from '../../../resources/scripts/lib.mjs';
import { PlainError } from './errors.js';
import { readSecretValue } from './domain.js';

// email-pending: Resend never sees the new records (the calm wait). email-conflict: Cloudflare
// already has a different TXT record at send.<domain>. Otherwise both behave like happy.
export const SCENARIOS = ['happy', 'fail-logins', 'fresh-mac', 'waiting-apple', 'returning', 'returning-offline', 'email-pending', 'email-conflict'];

const ALL_TOOLS = ['clt', 'homebrew', 'git', 'gh', 'node', 'python3', 'uv', 'jq', 'wrangler', 'watchman', 'pod', 'eas', 'railway', 'xcode', 'claude'];
// brew/npm names in `mac_setup.sh tools` -> status ids
const TOOL_ID = { python: 'python3', cocoapods: 'pod', 'eas-cli': 'eas' };

// returning / returning-offline: setup was finished two weeks ago with everything connected
// (Railway on its trial); since then the GitHub login has expired. returning-offline: and
// there is no internet now.
function seedReturning() {
  const ago = new Date(Date.now() - 14 * 86400e3).toISOString();
  const ok = { ok: true, at: ago };
  patchState({
    name: 'Linda', level: 'new', plans: { data: 'railway', ios: 'no' }, domain: { situation: 'none' }, projectsDir: '~/Projects',
    github: { username: 'octo-test', connected: true }, cloudflare: { email: 'you@example.com', connected: true },
    railway: { email: 'you@example.com', connected: true, plan: 'Trial', trialStarted: ago.slice(0, 10) },
    status: Object.fromEntries(['welcome', 'plans', 'mac', 'github', 'cloudflare', 'railway', 'finish', 'memory'].map((id) => [id, 'done'])),
    verified: { prereqs: ok, github: ok, cloudflare: ok, railway: ok },
    lastCheckedAt: ago,
  });
  writeMemoryFiles(readState());
}

function startWorld(scenario) {
  const returning = scenario.startsWith('returning');
  if (returning) seedReturning();
  return {
    scenario,
    installed: new Set(scenario === 'fresh-mac' ? [] : [...ALL_TOOLS, 'shellenv']),
    loggedIn: new Set(returning ? ['cloudflare', 'railway'] : []),
    offline: scenario === 'returning-offline',
    git: { name: '', email: '' },
    opened: [],
    dnsCompares: 0,
    // Resend (domains in the account, emails accepted) and Cloudflare DNS records added.
    resend: { domains: new Map(), emails: [] },
    dnsRecords: [],
  };
}

// The address of the mock Resend account: the only one test emails may go to without a domain.
export const MOCK_RESEND_ACCOUNT = 'you@example.com';

// A child-process stand-in: prints lines on a timer, then exits.
function fakeProcess(steps, delay) {
  const proc = new EventEmitter();
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.stdin = new PassThrough();
  let i = 0;
  let timer = null;
  let killed = false;
  const tick = () => {
    if (killed) return;
    const step = steps[i++];
    if (!step) return;
    step.then?.();
    if ('exit' in step) {
      proc.emit('close', step.exit);
      return;
    }
    proc.stdout.write(step.out + '\n');
    timer = setTimeout(tick, step.wait ?? delay);
  };
  proc.kill = () => {
    if (killed) return true;
    killed = true;
    clearTimeout(timer);
    setImmediate(() => proc.emit('close', null));
    return true;
  };
  setImmediate(tick);
  return proc;
}

// Same wording as check_setup.sh's wait line for the apple check.
function appleWaitLine(ap) {
  if (ap.owner === 'other') return "App Store Connect: the owner hasn't added you to their Apple team yet — nothing for you to do until they do";
  if (ap.owner === 'company') return "App Store Connect: your company's Apple account isn't ready yet — nothing for you to do until Apple approves it or someone there adds you to its Apple team";
  return "App Store Connect: Apple hasn't finished approving your developer account yet — nothing to do but wait for Apple's email";
}

// arch: 'arm64' (default) or 'x86_64' (an Intel Mac: Homebrew needs the Terminal fallback).
export function createMock({ scenario = 'happy', delayMs = 350, arch = 'arm64' } = {}) {
  if (!SCENARIOS.includes(scenario)) throw new Error(`Unknown mock scenario "${scenario}". Use one of: ${SCENARIOS.join(', ')}`);
  let world = startWorld(scenario);
  const later = (fn) => setTimeout(fn, delayMs * 4);
  const fails = () => world.scenario === 'fail-logins';

  function macScript(action) {
    const s = readState();
    const done = (ids) => ({ exit: 0, then: () => ids.forEach((id) => world.installed.add(id)) });
    switch (action) {
      case 'clt':
        return [{ out: 'clt started Apple pop-up: click Install, then Agree. Takes 5-15 minutes.' }, { exit: 0, then: () => later(() => { world.installed.add('clt'); world.installed.add('git'); }) }];
      case 'homebrew':
        if (arch !== 'arm64') return [{ out: 'homebrew terminal Intel Mac: run in Terminal: /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"' }, { exit: 2 }];
        return [{ out: 'homebrew started Installer opened: Continue → Agree → Install, then your Mac password.' }, { exit: 0, then: () => later(() => world.installed.add('homebrew')) }];
      case 'xcode':
        return [{ out: 'xcode started App Store opened: click Get / Install. About an hour.' }, { exit: 0, then: () => later(() => world.installed.add('xcode')) }];
      case 'shellenv':
        return [{ out: `shellenv ok ${HOME}/.zprofile` }, done(['shellenv'])];
      case 'claude':
        return [{ out: 'Downloading Claude Code…' }, { out: 'Installing Claude Code…' }, { out: 'claude ok' }, done(['claude'])];
      case 'tools': {
        if (!world.installed.has('homebrew')) return [{ out: 'tools fail Homebrew first' }, { exit: 1 }];
        const formulae = ['git', 'gh', 'node', 'python', 'uv', 'jq'];
        const npm = ['wrangler'];
        if (s.plans?.ios === 'now') { formulae.push('watchman', 'cocoapods'); npm.push('eas-cli'); }
        if (s.plans?.data === 'railway') formulae.push('railway');
        const all = [...formulae, ...npm];
        const steps = [];
        all.forEach((f, n) => {
          // Each tool shows as installed as soon as it's done, as mac_setup.sh status would.
          steps.push({ out: `progress ${n} ${all.length} ${f}`, wait: 0 }, { out: `${f} installing` }, { out: `${f} ok`, wait: 0, then: () => world.installed.add(TOOL_ID[f] || f) });
        });
        // mac_setup.sh tools runs shellenv first.
        steps.push({ out: `progress ${all.length} ${all.length} -`, wait: 0 }, done([...all.map((f) => TOOL_ID[f] || f), 'shellenv']));
        return steps;
      }
      default:
        return [{ out: 'Unknown action' }, { exit: 2 }];
    }
  }

  function loginScript(service) {
    const end = (svc, okLine) => (fails()
      ? [{ out: 'error: the login was not completed (mock: fail-logins)' }, { exit: 1 }]
      : [{ out: okLine }, { exit: 0, then: () => world.loggedIn.add(svc) }]);
    switch (service) {
      case 'github':
        return [
          { out: '! First copy your one-time code: MOCK-1234' },
          { out: 'Open this URL to continue in your web browser: https://github.com/login/device' },
          { out: '' }, { out: '' },
          ...end('github', '✓ Logged in as octo-test'),
        ];
      case 'cloudflare':
        return [
          { out: 'Attempting to login via OAuth...' },
          { out: 'Opening a link in your default browser: https://dash.cloudflare.com/oauth2/auth?mock=1' },
          { out: '' }, { out: '' },
          ...end('cloudflare', 'Successfully logged in.'),
        ];
      case 'cloudflare-device':
        return [
          { out: 'Visit https://dash.cloudflare.com/device and enter the code: WXYZ-9876' },
          { out: '' }, { out: '' },
          ...end('cloudflare', 'Successfully logged in.'),
        ];
      case 'expo':
        return [{ out: 'Opening https://expo.dev/login in your browser…' }, { out: '' }, ...end('expo', 'Logged in as expo-test')];
      case 'railway':
        return [{ out: 'Opening https://railway.com/cli-login in your browser…' }, { out: '' }, ...end('railway', 'Logged in as rail@example.test')];
      default:
        return [{ out: 'Unknown login' }, { exit: 2 }];
    }
  }

  // Replaces the real job spec's process (and GitHub's follow-up) with a script.
  function jobSpec(key, spec) {
    const [kind, ...rest] = key.split('-');
    const name = rest.join('-');
    const steps = kind === 'mac' ? macScript(name) : loginScript(name);
    const out = { ...spec, spawn: () => fakeProcess(steps, delayMs) };
    if (key === 'login-github') {
      out.onDone = async () => {
        const g = await gitIdentity(false);
        if (g.proposed && !g.current.email) await gitIdentity(true);
      };
    }
    return out;
  }

  function macStatus() {
    const items = {};
    for (const id of ALL_TOOLS) {
      const has = world.installed.has(id);
      if (id === 'python3' && !has) items[id] = { state: 'system', detail: "Apple's built-in copy" };
      else if (id === 'xcode') items[id] = has ? { state: 'ok', detail: 'Xcode 26.1' } : { state: 'missing', detail: '' };
      else items[id] = has ? { state: 'ok', detail: { clt: '/Library/Developer/CommandLineTools', homebrew: '/opt/homebrew/bin/brew' }[id] || `/opt/homebrew/bin/${id}` } : { state: 'missing', detail: id === 'homebrew' ? arch : '' };
    }
    // Same as mac_setup.sh status: ready only once Homebrew is installed and the profile lines are written.
    if (!world.installed.has('homebrew')) items.shellenv = { state: 'missing', detail: 'needs Homebrew first' };
    else items.shellenv = world.installed.has('shellenv') ? { state: 'ok', detail: `${HOME}/.zprofile` } : { state: 'missing', detail: '' };
    return items;
  }

  // Same shape as checks.runChecks: { stdout, services: { svc: { pass, lines } } }.
  function checkService(svc, s) {
    const lines = [];
    const ok = (text) => lines.push({ status: 'ok', text });
    const bad = (text) => lines.push({ status: 'bad', text });
    const skip = (text) => lines.push({ status: 'skip', text });
    const secrets = secretPresence();
    const p = s.plans || {};
    switch (svc) {
      case 'prereqs': {
        const want = [['clt', 'Apple developer tools (git, compilers)'], ['homebrew', 'Homebrew'], ['gh', 'GitHub tool (gh)'], ['node', 'Node.js'], ['python3', 'Python 3'], ['uv', 'Python package tool (uv)'], ['jq', 'jq'], ['wrangler', 'Cloudflare tool (wrangler)']];
        if (p.ios === 'now') { want.push(['watchman', 'watchman (for iPhone app development)'], ['pod', 'CocoaPods (for iPhone app development)']); if (p.iosPath !== 'native') want.push(['eas', 'Expo tool (eas)']); }
        if (p.data === 'railway') want.push(['railway', 'Railway tool']);
        for (const [id, label] of want) (world.installed.has(id) ? ok(label) : bad(`${label}: not installed yet — install it in Set up your Mac`));
        break;
      }
      case 'github': world.loggedIn.has('github') ? ok('GitHub: logged in as octo-test') : bad('GitHub: not connected yet — click Connect GitHub'); break;
      case 'cloudflare': world.loggedIn.has('cloudflare') ? ok(`Cloudflare: logged in as ${ACCOUNTS.cloudflare}`) : bad('Cloudflare: not connected yet — click Connect Cloudflare'); break;
      case 'railway': world.loggedIn.has('railway') ? ok(`Railway: logged in as ${ACCOUNTS.railway}`) : bad('Railway: not connected yet — click Connect Railway'); break;
      case 'expo': world.loggedIn.has('expo') ? ok(`Expo: logged in as ${ACCOUNTS.expo}`) : bad('Expo: not connected yet — click Connect Expo'); break;
      case 'domain': {
        const d = s.domain || {};
        if (!d.situation || d.situation === 'none') { bad('Domain: not set up yet — choose what to do in the Domain step'); break; }
        if (!d.name || !validDomain(d.name)) { bad('Domain: name not entered yet — type it in the Domain step'); break; }
        if (!dnsOnCloudflare(s)) { ok(`Domain ${d.name}: left exactly as it is (by choice)`); break; }
        // Only the nameserver item until Cloudflare is active (same as check_setup.sh).
        if (fails()) { bad(`Domain ${d.name}: Cloudflare isn't active for it yet — change the nameservers where you bought it (Domain step); after that it usually takes under an hour, sometimes longer`); break; }
        ok(`Domain ${d.name}: active on Cloudflare`);
        if (secrets.CLOUDFLARE_DNS_API_TOKEN) ok('Cloudflare DNS token: active'); else bad('Cloudflare DNS token: not saved yet — save it in the Domain step');
        if (/^[a-f0-9]{32}$/i.test(d.zoneId || '')) ok('Zone ID saved'); else bad("ShipKit hasn't found your domain on Cloudflare yet — open the Domain step and click Look again");
        break;
      }
      case 'apple': {
        // Like check_setup.sh: with no key saved, the state's "still waiting for access" is the one line.
        const ap = s.apple || {};
        const noAccess = ap.owner === 'other' ? ap.invited !== true
          : ap.owner === 'company' ? ap.approved !== true && ap.invited !== true : ap.approved !== true;
        const noKey = !secrets.ASC_KEY_ID && !secrets.ASC_ISSUER_ID && !secrets.ASC_KEY_PATH;
        if (world.scenario === 'waiting-apple' || (noKey && noAccess)) bad(appleWaitLine(ap));
        else if (secrets.ASC_KEY_ID && secrets.ASC_ISSUER_ID && secrets.ASC_KEY_PATH) ok('App Store Connect key works');
        else bad('App Store Connect key: not saved yet — add it in the iPhone step');
        break;
      }
      case 'email': {
        // Same lines as check_setup.sh check_email.
        if (!secrets.RESEND_API_KEY) bad('Resend API key: not saved yet — paste it in the Email sending step');
        else if (resendKeyOk()) ok('Resend API key works');
        else bad('Resend didn\'t accept the API key — make a new one and paste it in the Email sending step');
        break;
      }
      case 'emaildomain': {
        const em = s.email || {};
        const name = em.domain || 'your domain';
        const dom = em.domainId ? world.resend.domains.get(em.domainId) : null;
        if (!em.domainId) { bad('Sending from your own domain: not set up — open the Email sending step'); break; }
        if (!resendKeyOk()) { bad(`Sending from ${name}: Resend didn't accept the API key — make a new one and paste it in the Email sending step`); break; }
        if (!dom) { bad(`Sending from ${name}: Resend doesn't have this domain any more — open the Email sending step to set it up again`); break; }
        const status = domainStatus(dom);
        if (status === 'verified') ok(`Sending from ${name}: verified by Resend`);
        else if (em.recordsAdded === true) bad(`Sending from ${name}: waiting for Resend to see the new records — usually minutes, can take longer`);
        else if (em.setup === 'cloudflare') bad(`Sending from ${name}: the records aren't added yet — open the Email sending step and click Set up ${name}`);
        else bad(`Sending from ${name}: not verified yet — whoever manages ${name} needs to add Resend's records (see For a helper in the Email sending step)`);
        break;
      }
      case 'xcode': world.installed.has('xcode') ? ok('Xcode 26.1 installed and selected') : bad('Xcode: not installed yet — click Open Xcode in the App Store in the iPhone step'); break;
      case 'memory': {
        let text = '';
        try { text = readFileSync(join(HOME, '.claude', 'CLAUDE.md'), 'utf8'); } catch { /* none yet */ }
        text.includes('<!-- ai-builder:start -->') ? ok("Saved in Claude's memory") : skip("Not saved in Claude's memory yet");
        break;
      }
    }
    return { pass: lines.some((l) => l.status === 'ok') && !lines.some((l) => l.status === 'bad'), lines };
  }

  async function runChecks({ services: names = [], record = false } = {}) {
    const s = readState();
    const list = names.length ? names : [...services(s), 'memory'];
    const out = {};
    const text = [];
    const results = {};
    for (const svc of list) {
      out[svc] = checkService(svc, s);
      text.push(`== ${svc}`, ...out[svc].lines.map((l) => `${{ ok: '✅', bad: '❌', skip: '⚪' }[l.status]} ${l.text}`), '');
      if (svc !== 'memory') results[svc] = out[svc].pass;
    }
    if (record && Object.keys(results).length) recordVerified(results);
    return { code: 0, stdout: text.join('\n'), stderr: '', services: out };
  }

  async function gitIdentity(apply) {
    const current = { ...world.git };
    if (!world.loggedIn.has('github')) return { current, proposed: null };
    const proposed = { name: 'Octo Test', email: '1234567+octo-test@users.noreply.github.com' };
    patchState({ github: { username: 'octo-test' } });
    if (!apply) return { current, proposed };
    world.git = { ...proposed };
    return { current: proposed, proposed, applied: true };
  }

  // Who the person is logged in as, once logged in (see api.js recordAccount).
  // Neutral example identities: the same for every persona's run.
  const ACCOUNTS = { cloudflare: 'you@example.com', railway: 'you@example.com', expo: 'your-name' };
  async function whoami(service) {
    return world.loggedIn.has(service) ? ACCOUNTS[service] ?? null : null;
  }

  // claude.appStatus: the desktop app is missing on a fresh Mac; the command follows the mock install.
  async function claudeAppStatus() {
    return { app: world.scenario !== 'fresh-mac', cli: world.installed.has('claude') };
  }

  async function whois() {
    return { raw: 'GoDaddy.com, LLC', registrar: 'GoDaddy' };
  }

  async function nameservers() {
    return fails() ? ['ns07.domaincontrol.com', 'ns08.domaincontrol.com'] : ['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com'];
  }

  const CANNED = [
    ['Email servers (MX)', '', 'MX', ['1 smtp.google.com.']],
    ['Text records (TXT, incl. SPF)', '', 'TXT', ['"v=spf1 include:_spf.google.com ~all"']],
    ['Email policy (DMARC)', '_dmarc.', 'TXT', ['"v=DMARC1; p=none"']],
    ['Google email signature (DKIM)', 'google._domainkey.', 'TXT', ['"v=DKIM1; k=rsa; p=MOCKKEY"']],
    ['Main site address (A)', '', 'A', ['198.51.100.7']],
    ['www (CNAME)', 'www.', 'CNAME', []],
    ['www (A)', 'www.', 'A', ['198.51.100.7']],
  ];

  async function dnsSnapshot(domain) {
    const records = CANNED.map(([label, prefix, type, values]) => ({ label, name: prefix + domain, type, values }));
    const snap = { domain, taken: new Date().toISOString(), records };
    ensureCfg();
    writeFileSync(join(CFG, `dns-snapshot-${domain}.json`), JSON.stringify(snap, null, 2) + '\n', { mode: 0o600 });
    return snap;
  }

  // Stateful, like a person fixing things in Cloudflare between compares: the first
  // compare in a session has the DKIM email record missing and the website A records
  // proxied; every later compare matches. fail-logins never matches.
  async function dnsCompare(domain, ns) {
    if (!ns.endsWith('.ns.cloudflare.com')) throw new PlainError('Enter one of the two Cloudflare nameservers, e.g. ada.ns.cloudflare.com');
    const snap = readSnapshot(domain);
    if (!snap) throw new PlainError('Take a snapshot of your current records first.');
    const broken = fails() || world.dnsCompares === 0;
    world.dnsCompares++;
    const rows = snap.records.map((r) => {
      let cloudflare = r.values;
      if (broken && r.type === 'A' && r.values.length) cloudflare = ['104.21.0.1'];
      if (broken && r.name.startsWith('google._domainkey.')) cloudflare = [];
      const result = !r.values.length && !cloudflare.length ? 'none'
        : JSON.stringify(r.values) === JSON.stringify(cloudflare) ? 'same'
          : !cloudflare.length ? 'missing' : 'proxied?';
      return { label: r.label, name: r.name, type: r.type, before: r.values, cloudflare, result };
    });
    return { domain, ns, rows, problems: rows.filter((r) => r.result === 'missing' || r.result === 'different').length };
  }

  // A fake 32-hex Zone ID (domain.zone); real tokens are never sent anywhere in mock mode.
  async function zoneId(domain) {
    if (fails()) throw new PlainError("Cloudflare didn't accept the saved DNS token. Make a new token with the Edit zone DNS template and save it again.");
    return createHash('sha256').update(`mock-zone:${domain}`).digest('hex').slice(0, 32);
  }

  // ---------- Resend and Cloudflare's DNS API (email.*), never the real ones ----------
  const resendKeyOk = () => !fails() && readSecretValue('RESEND_API_KEY').startsWith('re_');
  function domainStatus(dom) {
    if (dom.verifyAt === null) return 'not_started';
    return world.scenario !== 'email-pending' && Date.now() >= dom.verifyAt ? 'verified' : 'pending';
  }
  const resendRecords = () => [
    { record: 'DKIM', name: 'resend._domainkey', type: 'TXT', ttl: 'Auto', status: 'not_started', value: 'p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCmockdkimkeyonlyforshipkittests' },
    { record: 'SPF', name: 'send', type: 'MX', ttl: 'Auto', status: 'not_started', value: 'feedback-smtp.us-east-1.amazonses.com', priority: 10 },
    { record: 'SPF', name: 'send', type: 'TXT', ttl: 'Auto', status: 'not_started', value: 'v=spf1 include:amazonses.com ~all' },
  ];
  const domainBody = (dom) => ({ object: 'domain', id: dom.id, name: dom.name, status: domainStatus(dom), created_at: dom.createdAt, region: 'us-east-1', records: resendRecords() });
  const reply = (status, body) => ({ status, json: async () => body });
  const resendErr = (statusCode, name, message) => reply(statusCode, { statusCode, name, message });

  async function emailFetch(url, init = {}) {
    const u = new URL(url);
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    if (u.hostname === 'api.resend.com') {
      const keyOk = resendKeyOk() && init.headers?.Authorization === `Bearer ${readSecretValue('RESEND_API_KEY')}`;
      if (!keyOk) return u.pathname === '/emails' ? resendErr(401, 'validation_error', 'API key is invalid') : resendErr(400, 'validation_error', 'API key is invalid');
      const m = u.pathname.match(/^\/domains\/([^/]+)(\/verify)?$/);
      if (u.pathname === '/domains' && method === 'GET') {
        return reply(200, { object: 'list', has_more: false, data: [...world.resend.domains.values()].map((d) => ({ id: d.id, name: d.name, status: domainStatus(d), created_at: d.createdAt, region: 'us-east-1' })) });
      }
      if (u.pathname === '/domains' && method === 'POST') {
        if ([...world.resend.domains.values()].some((d) => d.name === body.name)) return resendErr(403, 'validation_error', `The domain ${body.name} has been registered already.`);
        const id = createHash('sha256').update(`mock-resend:${body.name}`).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5');
        const dom = { id, name: body.name, createdAt: new Date().toISOString(), verifyAt: null };
        world.resend.domains.set(id, dom);
        return reply(200, { ...domainBody(dom), object: undefined });
      }
      if (m) {
        const dom = world.resend.domains.get(m[1]);
        if (!dom) return resendErr(404, 'not_found', 'Domain not found');
        if (m[2] && method === 'POST') { dom.verifyAt = Date.now() + delayMs * 3; return reply(200, { object: 'domain', id: dom.id }); }
        if (!m[2] && method === 'GET') return reply(200, domainBody(dom));
      }
      if (u.pathname === '/emails' && method === 'POST') {
        const from = String(body.from || '');
        const own = [...world.resend.domains.values()].some((d) => domainStatus(d) === 'verified' && from.includes(`@${d.name}>`));
        if (!own && !from.includes('@resend.dev>')) return resendErr(403, 'validation_error', 'The domain is not verified.');
        if (!own && !(body.to || []).every((t) => t === MOCK_RESEND_ACCOUNT)) {
          return resendErr(403, 'validation_error', `You can only send testing emails to your own email address (${MOCK_RESEND_ACCOUNT}). To send emails to other recipients, please verify a domain at resend.com/domains, and change the \`from\` address to an email using this domain.`);
        }
        world.resend.emails.push({ from, to: body.to, subject: body.subject });
        return reply(200, { id: `mock-email-${world.resend.emails.length}` });
      }
      return resendErr(404, 'not_found', 'Not found');
    }
    if (u.hostname === 'api.cloudflare.com') {
      const z = u.pathname.match(/^\/client\/v4\/zones\/([a-f0-9]{32})\/dns_records$/);
      if (!z || fails()) return reply(403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }], messages: [], result: null });
      if (method === 'GET') {
        const name = u.searchParams.get('name.exact');
        const result = world.dnsRecords.filter((r) => r.name === name);
        if (world.scenario === 'email-conflict' && name.startsWith('send.')) result.push({ id: 'mock-existing', type: 'TXT', name, content: '"v=spf1 include:mail.example.net ~all"', ttl: 1 });
        return reply(200, { success: true, errors: [], messages: [], result });
      }
      if (method === 'POST') {
        const rec = { id: `mock-rec-${world.dnsRecords.length + 1}`, ...body };
        world.dnsRecords.push(rec);
        return reply(200, { success: true, errors: [], messages: [], result: rec });
      }
    }
    throw new TypeError('mock mode never uses the network');
  }

  const pickKey = async () => ({
    filename: 'AuthKey_MOCK123456.p8',
    content: '-----BEGIN PRIVATE KEY-----\nTU9DSy1LRVktTk9ULVJFQUwtTU9DSy1LRVktTk9ULVJFQUw=\n-----END PRIVATE KEY-----\n',
  });

  // testPage.start: never runs wrangler. fail-logins = an account with no workers.dev subdomain
  // yet (wrangler's own wording, from its source).
  const deploySpec = () => ({
    cmd: 'wrangler',
    args: ['deploy'],
    spawn: () => fakeProcess(fails()
      ? [{ out: '▲ [WARNING] You need to register a workers.dev subdomain before publishing to workers.dev' },
        { out: '✘ [ERROR] You can either deploy your worker to one or more routes by specifying them in your wrangler.jsonc file, or register a workers.dev subdomain here:' },
        { out: 'https://dash.cloudflare.com/mock-account/workers/onboarding' }, { exit: 1 }]
      : [{ out: 'Uploaded shipkit-test-page (1.20 sec)' }, { out: 'Deployed shipkit-test-page triggers (0.40 sec)' },
        { out: '  https://shipkit-test-page.example-name.workers.dev' }, { exit: 0 }], delayMs),
  });

  return {
    get scenario() { return world.scenario; },
    setScenario(name) {
      if (!SCENARIOS.includes(name)) throw new PlainError(`Unknown scenario. Use one of: ${SCENARIOS.join(', ')}`);
      world = startWorld(name);
    },
    world: () => world,
    edges: {
      jobSpec,
      runChecks,
      macStatus: async () => macStatus(),
      gitIdentity,
      whoami,
      claudeAppStatus,
      whois,
      nameservers,
      dnsSnapshot,
      dnsCompare,
      zoneId,
      pickKey,
      deploySpec,
      macVersion: async () => '26.1 (mock)',
      openExternal: async (url) => { world.opened.push(url); },
      openPath: async (p) => { world.opened.push(p); },
      online: async () => !world.offline,
      emailFetch,
    },
  };
}
