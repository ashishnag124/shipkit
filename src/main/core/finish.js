// "Check everything and save": projects folder, every chosen check with --record,
// then the memory files with only verified facts. No Electron imports.
import { mkdirSync } from 'node:fs';
import { installSkill } from './install.js';
import { lookup } from 'node:dns/promises';
import { resolve, sep } from 'node:path';
import { HOME, dnsOnCloudflare, patchState, readState, services, isVerified, writeMemoryFiles } from '../../../resources/scripts/lib.mjs';

const NAMES = { prereqs: 'Mac tools', github: 'GitHub', cloudflare: 'Cloudflare', railway: 'Railway', domain: 'your domain', apple: 'App Store Connect', expo: 'Expo', xcode: 'Xcode', email: 'Resend', emaildomain: 'your sending domain' };
const tilde = (p) => (p.startsWith(HOME + sep) ? '~' + p.slice(HOME.length) : p);

// The projects folder, only if it is inside HOME. Returns the absolute path or null.
export function projectsDir(state) {
  const raw = typeof state.projectsDir === 'string' && state.projectsDir.trim() ? state.projectsDir.trim() : '~/Projects';
  const abs = resolve(raw.replace(/^~(?=\/|$)/, HOME));
  return abs.startsWith(HOME + sep) ? abs : null;
}

// ❌ lines that are only a wait on someone else get `waiting: true` (check.run and
// finish.result.details). "Waiting" never means something the person still has to do:
// the nameserver line counts only once they have pressed "Check if it's switched"
// (domain.nsCheckedAt), and only if the last domain.nameservers lookup didn't still show the
// registrar's own defaults (domain.nsRegistrarStill); otherwise changing them is still theirs to do.
const APPLE_WAIT = /Apple hasn't finished approving|owner hasn't added you to their Apple team|company's Apple account isn't ready yet/;
// emaildomain: only after ShipKit added Resend's records itself (check_setup.sh says so then).
export function markWaiting(service, items, state = {}) {
  const isWait = (text) => {
    if (service === 'apple') return APPLE_WAIT.test(text);
    if (service === 'emaildomain') return /waiting for Resend to see the new records/.test(text);
    if (service !== 'domain' || !/isn't active for it yet/.test(text)) return false;
    return /newly bought domain/.test(text) || (!!state.domain?.nsCheckedAt && state.domain?.nsRegistrarStill !== true);
  };
  return (items || []).map((i) => (i.status === 'bad' && isWait(i.text) ? { ...i, waiting: true } : i));
}

// A failing service whose ❌ lines are all waits is "waiting", not broken.
export function waitingOnly({ ok, items }) {
  const bad = (items || []).filter((i) => i.status === 'bad');
  return !ok && bad.length > 0 && bad.every((i) => i.waiting === true);
}

// A quick, cheap "is there internet?" before any check runs: one DNS lookup, 3 s at most.
// With no internet every check would fail and memory would say nothing works.
export async function internetReachable({ host = 'github.com', timeoutMs = 3000 } = {}) {
  let timer;
  const timeout = new Promise((res) => { timer = setTimeout(() => res(false), timeoutMs); });
  try {
    return await Promise.race([lookup(host).then(() => true, () => false), timeout]);
  } finally { clearTimeout(timer); }
}

// What changed since the last time things were checked: `before` is state.verified then,
// `list`, `connected` and `waiting` are this run's services and results. Something only
// waiting now is listed under "Waiting on someone else", not as stopped.
export function changesSince(before, list, connected, waiting) {
  const was = (k) => (before?.[k] && typeof before[k] === 'object' ? before[k].ok === true : undefined);
  return {
    stopped: list.filter((k) => was(k) === true && !connected.includes(k) && !waiting.includes(k)),
    nowWorking: connected.filter((k) => was(k) === false),
  };
}

// runCheck(service) -> {ok, items}; it must record the result (recordVerified).
export async function runFinish({ runCheck, skillFrom }, task) {
  const { verified: before = {}, lastCheckedAt: previousCheckedAt = null } = readState();
  const dir = projectsDir(readState());
  if (dir) mkdirSync(dir, { recursive: true, mode: 0o755 });
  else task.line('The projects folder must be inside your home folder, so it was not created.');
  const list = services(readState());
  const details = {};
  for (const [i, svc] of list.entries()) {
    task.progress(i, list.length, NAMES[svc] || svc);
    const r = await runCheck(svc);
    details[svc] = { ok: !!r.ok, items: r.items || [] };
  }
  task.progress(list.length, list.length, '');
  const files = writeMemoryFiles(readState());
  if (skillFrom) files.push(installSkill({ from: skillFrom }));
  // Only main writes lastCheckedAt (patchStateFromUi drops it).
  const s = patchState({ status: { memory: 'done' }, lastCheckedAt: new Date().toISOString() });
  const connected = list.filter((k) => isVerified(s, k));
  const waiting = list.filter((k) => details[k] && waitingOnly(details[k]));
  return {
    connected,
    notYet: list.filter((k) => !isVerified(s, k)),
    details,
    // The domain path "left as it is": list it as untouched, not as Connected.
    untouchedDomain: list.includes('domain') && s.domain?.name && !dnsOnCloudflare(s) ? s.domain.name : null,
    waiting,
    files: files.map(tilde),
    projectsDir: dir ? tilde(dir) : null,
    // When "Check everything and save" last finished before this run (null the first time),
    // and what changed since then (nothing the first time).
    previousCheckedAt,
    ...(previousCheckedAt ? changesSince(before, list, connected, waiting) : { stopped: [], nowWorking: [] }),
  };
}
