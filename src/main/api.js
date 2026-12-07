// The app's method table (docs/API.md), served over IPC (ipc.js) and, in dev,
// over localhost HTTP (devserver.js). Framework-free: Electron-only abilities
// come in through `deps`. Every method validates every argument; unknown names
// are rejected; errors leaving here are plain words safe to show the person.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CFG, HOME, ensureCfg, readState, patchState, patchStateFromUi, services, isVerified,
  secretPresence, setSecret, SECRET_NAMES, readSnapshot, dnsSnapshot, dnsCompare, renderProfile, run, validDomain,
} from '../../resources/scripts/lib.mjs';
import { runChecks, SERVICES } from './core/checks.js';
import { redact } from './core/secrets.js';
import { claudeAppStatus, mergeAllowRules } from './core/claude.js';
import { createJobs } from './core/jobs.js';
import { MAC_RETRY, MAC_START_ACTIONS, homebrewNeedsTerminal, macJobSpec, realMacStatus, runMacAll } from './core/mac.js';
import { ACCOUNT_FIELDS, LOGIN_SERVICES, accountService, accountWhoami, gitIdentity, loginEnv, loginJobSpec } from './core/logins.js';
import { setIds, storeKey, TEAM_TYPES } from './core/apple.js';
import { domainArg, fetchZoneId, onCloudflare, readSecretValue, realNameservers, realWhois, registrarDefaults } from './core/domain.js';
import { runFinish, markWaiting, internetReachable } from './core/finish.js';
import { diagnosticsText } from './core/diagnostics.js';
import { PlainError } from './core/errors.js';
import { isAllowedExternalUrl } from './external.js';
import { TEST_PAGE_KEY, deploySpec, runTestDeploy } from './core/deploy.js';
import { EMAIL_DOMAIN_KEY, EMAIL_RE, lookupEmailDomain, sendTestEmail, setupEmailDomain } from './core/email.js';

// Dev and tests: the repo copy. The app passes its unpacked copy.
const REPO_SCRIPTS = fileURLToPath(new URL('../../resources/scripts/', import.meta.url));

export const GENERIC_ERROR = 'Something went wrong. Try again, or use Copy diagnostics in Help.';

// ---------- argument validation ----------
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const bad = (msg) => new PlainError(`That request wasn't valid: ${msg}.`);

const str = ({ max = 200, min = 0, re } = {}) => (v, k) => {
  if (typeof v !== 'string') throw bad(`"${k}" must be text`);
  if (v.length > max) throw bad(`"${k}" is too long`);
  if (v.length < min) throw bad(`"${k}" is empty`);
  if (re && !re.test(v)) throw bad(`"${k}" isn't in the expected form`);
  return v;
};
const oneOf = (vals) => (v, k) => {
  if (typeof v !== 'string' || !vals.includes(v)) throw bad(`"${k}" must be one of ${vals.join(', ')}`);
  return v;
};
const bool = () => (v, k) => {
  if (typeof v !== 'boolean') throw bad(`"${k}" must be true or false`);
  return v;
};
const object = () => (v, k) => {
  if (!isPlainObject(v)) throw bad(`"${k}" must be an object`);
  return v;
};

// fields: { name: validator }; required: names that must be present.
function shape(fields = {}, required = []) {
  return (args) => {
    if (args === undefined || args === null) args = {};
    if (!isPlainObject(args)) throw bad('arguments must be an object');
    for (const k of Object.keys(args)) if (!Object.hasOwn(fields, k)) throw bad(`unexpected "${k}"`);
    for (const k of required) if (args[k] === undefined) throw bad(`"${k}" is missing`);
    const out = {};
    for (const [k, check] of Object.entries(fields)) if (args[k] !== undefined) out[k] = check(args[k], k);
    return out;
  };
}
const none = shape();

const DOMAIN = str({ max: 253, min: 1 });
const JOB_KEY = str({ max: 40, min: 1, re: /^[a-z][a-z0-9-]*$/ });

// Run fn; an Error from our own code or lib.mjs that is meant for people becomes a PlainError.
async function plain(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e && !e.plain && e instanceof Error && !(e instanceof TypeError) && !(e instanceof RangeError) && !e.code) {
      throw new PlainError(e.message, { cause: e });
    }
    throw e;
  }
}

// ---------- edges: what mock mode replaces ----------
function realEdges(deps) {
  const { scriptsDir, shimDir, env } = deps;
  const childEnvFor = () => loginEnv({ shimDir, env });
  return {
    jobSpec: (key, spec) => spec,
    runChecks: (opts) => runChecks({ ...opts, scriptsDir, shimDir, env }),
    macStatus: () => realMacStatus({ scriptsDir, shimDir, env }),
    claudeAppStatus: async () => claudeAppStatus({ shimDir, env }),
    gitIdentity: (apply) => gitIdentity(apply, { env: childEnvFor(), onLogin: (login) => patchState({ github: { username: login } }) }),
    whoami: (service) => accountWhoami(service, { env: childEnvFor() }),
    whois: (d) => realWhois(d, { env: childEnvFor() }),
    nameservers: (d) => realNameservers(d, { env: childEnvFor() }),
    dnsSnapshot: (d) => plain(() => dnsSnapshot(d)),
    dnsCompare: (d, ns) => plain(() => dnsCompare(d, ns)),
    pickKey: deps.pickKeyFile || null,
    zoneId: (domain, token) => fetchZoneId(domain, token),
    deploySpec: (dir) => deploySpec(dir, { env: childEnvFor() }),
    macVersion: async () => (await run('sw_vers', ['-productVersion'], { timeout: 5000 })).stdout.trim(),
    openExternal: deps.openExternal || (async () => { throw new PlainError("Links can't be opened here."); }),
    openPath: deps.openPath || (async () => {}),
    online: () => internetReachable(),
    // Resend and Cloudflare's DNS API for the Email sending step.
    emailFetch: (url, init) => globalThis.fetch(url, init),
  };
}

// The step that owns each checked service: a failing check takes that step's ✓ away.
// It becomes 'recheck' (a later check failed), never 'pending' (the person's own "Finish this later").
export const STEP_OF_SERVICE = {
  prereqs: 'mac', github: 'github', cloudflare: 'cloudflare', domain: 'domain', railway: 'railway', apple: 'iphone', expo: 'iphone', xcode: 'iphone',
  // Only the key: a working key is what earns the Email sending ✓. Sending from their own domain
  // (emaildomain) is listed on its own on Save & finish (waiting / not working / connected).
  email: 'email',
};
function clearStepDone(service) {
  const step = STEP_OF_SERVICE[service];
  if (step && readState().status?.[step] === 'done') patchState({ status: { [step]: 'recheck' } });
}

// <service>.connected in state: true after a passing check or a finished login, false once a
// check no longer shows the login (e.g. it expired). The remembered account name stays.
export const LOGIN_LINE = { github: 'GitHub:', cloudflare: 'Cloudflare:', railway: 'Railway:', expo: 'Expo:' };
const setConnected = (service, connected) => patchState({ [service]: { connected } });

// ---------- calendar ----------
const icsDate = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
function railwayIcs(start) {
  const day = new Date(start);
  day.setUTCDate(day.getUTCDate() + 25);
  const next = new Date(day);
  next.setUTCDate(next.getUTCDate() + 1);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ShipKit//Railway reminder//EN', 'BEGIN:VEVENT',
    `UID:railway-trial-${icsDate(day)}@shipkit`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${icsDate(day)}`, `DTEND;VALUE=DATE:${icsDate(next)}`,
    'SUMMARY:Railway trial ends in 5 days',
    'DESCRIPTION:Your Railway trial stops your services at day 30. Pick the Free or Hobby plan at railway.com if you want them to keep running.',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Railway trial ends in 5 days', 'TRIGGER:PT9H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

/**
 * deps: { log, scriptsDir, shimDir, env, appVersion, platform, arch, mock,
 *         pickKeyFile() -> {filename, content} | null   (Electron: native file picker),
 *         openExternal(url), openPath(path) }
 */
export function createApi(deps = {}) {
  const log = deps.log || { info() {}, warn() {}, error() {} };
  const env = deps.env || process.env;
  const d = { ...deps, env, scriptsDir: deps.scriptsDir || REPO_SCRIPTS };
  const real = realEdges(d);
  const edges = deps.mock ? { ...real, ...deps.mock.edges } : real;
  const jobs = createJobs({ log });

  const view = () => {
    const state = readState();
    return {
      state,
      services: services(state),
      verified: state.verified || {},
      secrets: secretPresence(),
      platform: deps.platform || process.platform,
      arch: deps.arch || process.arch,
      appVersion: deps.appVersion || '0.0.0',
      snapshot: state.domain?.name && validDomain(state.domain.name) ? readSnapshot(state.domain.name) : null,
      jobs: jobs.all(),
    };
  };

  // Record who the person is logged in as (cloudflare.email, railway.email, expo.username).
  // Best effort: a failed or unreadable whoami records nothing and never fails the caller.
  async function recordAccount(service) {
    const field = ACCOUNT_FIELDS[service];
    if (!field) return;
    try {
      const value = await edges.whoami(service);
      if (value) patchState({ [service]: { [field]: value } });
    } catch (e) {
      log.warn(`whoami ${service} failed: ${redact(e?.message)}`);
    }
  }

  // One service: run its check with --record; `ok` only from a real, recorded pass.
  async function runCheck(service) {
    const res = await edges.runChecks({ services: [service], record: true });
    const s = res.services[service] || { pass: false, lines: [] };
    const state = readState();
    const ok = s.pass && (service === 'memory' || isVerified(state, service));
    if (ok) await recordAccount(service);
    else if (service !== 'memory') clearStepDone(service);
    // A check can fail for another reason (e.g. git name/email) while the login line still passes.
    if (LOGIN_LINE[service]) setConnected(service, ok || s.lines.some((l) => l.status === 'ok' && l.text.startsWith(LOGIN_LINE[service])));
    return { service, ok, items: markWaiting(service, s.lines, state) };
  }

  const methods = {
    'view.get': { args: none, run: async () => view() },
    'state.patch': {
      args: shape({ patch: object() }, ['patch']),
      run: async ({ patch }) => {
        // cloudflare.testPage is written only by a real test page deploy (testPage.start).
        if (isPlainObject(patch.cloudflare) && Object.hasOwn(patch.cloudflare, 'testPage')) throw bad('"cloudflare.testPage" can\'t be set');
        await plain(() => patchStateFromUi(patch));
        return view();
      },
    },
    'secret.set': {
      args: shape({ name: oneOf(SECRET_NAMES), value: str({ max: 4096 }) }, ['name', 'value']),
      run: async ({ name, value }) => { await plain(() => setSecret(name, value)); return { secrets: secretPresence() }; },
    },
    'check.run': { args: shape({ service: oneOf(SERVICES) }, ['service']), run: async ({ service }) => runCheck(service) },
    'mac.status': {
      args: none,
      run: async () => {
        const items = await edges.macStatus();
        return { items, jobs: jobs.all(), homebrewNeedsTerminal: homebrewNeedsTerminal(items) };
      },
    },
    'mac.start': {
      args: shape({ action: oneOf(MAC_START_ACTIONS) }, ['action']),
      run: async ({ action }) => {
        const key = `mac-${action}`;
        if (action === 'all') {
          return jobs.startTask(key, (task) => runMacAll({
            status: () => edges.macStatus(),
            spec: (a) => edges.jobSpec(`mac-${a}`, macJobSpec(a, readState(), d)),
            state: readState,
            pollMs: deps.macPollMs ?? (deps.mock ? 700 : 3000),
          }, task), { retry: MAC_RETRY.all });
        }
        return jobs.start(key, edges.jobSpec(key, macJobSpec(action, readState(), d)));
      },
    },
    'login.start': {
      args: shape({ service: oneOf(LOGIN_SERVICES), restart: bool() }, ['service']),
      run: async ({ service, restart }) => {
        const key = `login-${service}`;
        if (restart) jobs.reset(key);
        const spec = edges.jobSpec(key, loginJobSpec(service, { env: loginEnv({ shimDir: d.shimDir, env }), identity: edges.gitIdentity }));
        const followUp = spec.onDone;
        return jobs.start(key, {
          ...spec,
          onDone: async (job) => {
            setConnected(accountService(service), true);
            await recordAccount(accountService(service));
            await followUp?.(job);
          },
        });
      },
    },
    'job.get': { args: shape({ key: JOB_KEY }, ['key']), run: async ({ key }) => jobs.view(key) },
    'job.cancel': { args: shape({ key: JOB_KEY }, ['key']), run: async ({ key }) => jobs.cancel(key) },
    'git.identity': { args: shape({ apply: bool() }), run: async ({ apply }) => edges.gitIdentity(!!apply) },
    'apple.pickKey': {
      // Electron: no arguments, main shows the picker. Devserver: the browser sends the file.
      args: edges.pickKey
        ? none
        : shape({ filename: str({ max: 255, min: 1 }), content: str({ max: 4096, min: 1 }) }, deps.mock ? [] : ['filename', 'content']),
      run: async (args) => {
        let file = args.filename !== undefined ? args : null;
        if (!file) {
          if (!edges.pickKey) throw bad('"filename" and "content" are missing');
          file = await edges.pickKey();
          if (!file) return { cancelled: true };
        }
        if (file.content === undefined) throw bad('"content" is missing');
        return storeKey(file.filename, file.content);
      },
    },
    'apple.setIds': {
      args: shape({ issuerId: str({ max: 64 }), teamId: str({ max: 32 }), teamType: oneOf(TEAM_TYPES) }),
      run: async (ids) => ({ ...(await plain(() => setIds(ids))), ...view() }),
    },
    'domain.whois': { args: shape({ domain: DOMAIN }, ['domain']), run: async ({ domain }) => edges.whois(domainArg(domain)) },
    'domain.nameservers': {
      args: shape({ domain: DOMAIN }, ['domain']),
      run: async ({ domain }) => {
        const nameservers = await edges.nameservers(domainArg(domain));
        const registrar = registrarDefaults(nameservers);
        // Read by markWaiting: with the registrar's own nameservers still there it is not a wait.
        patchState({ domain: { nsRegistrarStill: !!registrar } });
        return { nameservers, onCloudflare: onCloudflare(nameservers), registrarStill: !!registrar, registrar };
      },
    },
    'domain.zone': {
      args: none,
      run: async () => {
        const name = readState().domain?.name;
        if (!name || !validDomain(name)) throw new PlainError('Type your domain first, like yourname.com.');
        const domain = domainArg(name);
        const token = readSecretValue('CLOUDFLARE_DNS_API_TOKEN');
        if (!token) throw new PlainError('Save the DNS token first, then try again.');
        const zoneId = await edges.zoneId(domain, token);
        patchState({ domain: { zoneId } });
        return { zoneId };
      },
    },
    'dns.snapshot': {
      args: shape({ domain: DOMAIN }, ['domain']),
      run: async ({ domain }) => ({ snapshot: await edges.dnsSnapshot(domainArg(domain)) }),
    },
    'dns.compare': {
      args: shape({ domain: DOMAIN, ns: str({ max: 253, min: 1 }) }, ['domain', 'ns']),
      run: async ({ domain, ns }) => {
        const n = ns.trim().toLowerCase().replace(/\.$/, '');
        if (!validDomain(n)) throw new PlainError('Enter one of the two Cloudflare nameservers, e.g. ada.ns.cloudflare.com');
        return edges.dnsCompare(domainArg(domain), n);
      },
    },
    'claude.appStatus': { args: none, run: async () => edges.claudeAppStatus() },
    'claude.allowChecks': {
      args: none,
      run: async () => {
        const { added } = await plain(() => mergeAllowRules(join(HOME, '.claude', 'settings.json')));
        patchState({ status: { permissions: 'done' } });
        return { added };
      },
    },
    'finish.run': {
      args: none,
      // No internet: run nothing, so no step loses its ✓ and memory isn't rewritten.
      run: async () => ((await edges.online())
        ? jobs.startTask('finish', (task) => runFinish({ runCheck, skillFrom: join(d.scriptsDir, '..', 'claude', 'SKILL.md') }, task))
        : { offline: true }),
    },
    'finish.result': { args: none, run: async () => jobs.get('finish')?.result ?? null },
    'testPage.start': {
      args: shape({ restart: bool() }),
      run: async ({ restart }) => {
        if (restart) jobs.reset(TEST_PAGE_KEY);
        return jobs.startTask(TEST_PAGE_KEY, (task) => runTestDeploy({ spec: edges.deploySpec }, task));
      },
    },
    // Email sending (Resend). Read-only lookup of their domain at Resend.
    'email.domain': { args: none, run: async () => lookupEmailDomain({ fetchImpl: edges.emailFetch }) },
    // Adds Resend's records to their Cloudflare-run domain. Only after the confirmation screen.
    'email.setupDomain': {
      args: shape({ confirmed: bool(), restart: bool() }, ['confirmed']),
      run: async ({ confirmed, restart }) => {
        if (confirmed !== true) throw bad('"confirmed" must be true');
        if (restart) jobs.reset(EMAIL_DOMAIN_KEY);
        return jobs.startTask(EMAIL_DOMAIN_KEY, (task) => setupEmailDomain({
          fetchImpl: edges.emailFetch, pollMs: deps.emailPollMs ?? (deps.mock ? 300 : 10_000), tries: deps.emailPollTries ?? (deps.mock ? 6 : 12),
        }, task));
      },
    },
    // Sends one real email. Only ever called by the person's own click.
    'email.test': {
      args: shape({ to: str({ max: 254, min: 3, re: EMAIL_RE }) }, ['to']),
      run: async ({ to }) => sendTestEmail({ fetchImpl: edges.emailFetch, to }),
    },
    'profile.get': { args: none, run: async () => ({ text: renderProfile(readState()) }) },
    'calendar.railwayReminder': {
      args: none,
      run: async () => {
        const started = readState().railway?.trialStarted;
        const start = started && !isNaN(new Date(started)) ? new Date(started) : new Date();
        ensureCfg();
        const path = join(CFG, 'railway-trial-reminder.ics');
        writeFileSync(path, railwayIcs(start), { mode: 0o600 });
        await edges.openPath(path);
        return { path };
      },
    },
    'external.open': {
      args: shape({ url: str({ max: 2048, min: 1 }) }, ['url']),
      run: async ({ url }) => {
        if (!isAllowedExternalUrl(url, { testPageUrl: readState().cloudflare?.testPage?.url })) throw new PlainError('ShipKit only opens a short list of known websites, and this link isn\'t one of them.');
        await edges.openExternal(url);
        return { opened: true };
      },
    },
    'diagnostics.get': {
      args: none,
      run: async () => {
        const [checks, macVersion] = await Promise.all([
          edges.runChecks({ services: [], record: false }).catch(() => ({ stdout: '(health check could not run)' })),
          edges.macVersion().catch(() => ''),
        ]);
        return { text: diagnosticsText({ appVersion: deps.appVersion, macVersion, arch: deps.arch, checkText: checks.stdout, jobs: jobs.all() }) };
      },
    },
  };

  async function call(name, args) {
    if (typeof name !== 'string' || !Object.hasOwn(methods, name)) throw new PlainError("ShipKit doesn't know that request.");
    const m = methods[name];
    const valid = m.args(args);
    try {
      return await m.run(valid);
    } catch (e) {
      if (e?.plain) throw new PlainError(redact(e.message));
      log.error(`${name} failed: ${redact(e?.stack || e?.message || String(e))}`);
      throw new PlainError(GENERIC_ERROR);
    }
  }

  return {
    call,
    names: Object.keys(methods),
    shutdown: () => jobs.killAll(),
    // main.js: ask before quitting or restarting for an update while this is true.
    hasRunningJobs: () => jobs.hasRunningJobs(),
    // Mock mode only: switch scenario and forget all jobs (POST /api/mock).
    setMockScenario: deps.mock
      ? (scenario) => { deps.mock.setScenario(scenario); for (const k of Object.keys(jobs.all())) jobs.reset(k); return { scenario }; }
      : null,
  };
}
