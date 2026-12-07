// "Check everything and save": projects folder, every chosen check with --record,
// then the memory files with only verified facts. No Electron imports.
import { mkdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { HOME, dnsOnCloudflare, patchState, readState, services, isVerified, writeMemoryFiles } from '../../../resources/scripts/lib.mjs';

const NAMES = { prereqs: 'Mac tools', github: 'GitHub', cloudflare: 'Cloudflare', railway: 'Railway', domain: 'your domain', apple: 'App Store Connect', expo: 'Expo', xcode: 'Xcode' };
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
export function markWaiting(service, items, state = {}) {
  const isWait = (text) => {
    if (service === 'apple') return APPLE_WAIT.test(text);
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

// runCheck(service) -> {ok, items}; it must record the result (recordVerified).
export async function runFinish({ runCheck }, task) {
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
  const s = patchState({ status: { memory: 'done' } });
  return {
    connected: list.filter((k) => isVerified(s, k)),
    notYet: list.filter((k) => !isVerified(s, k)),
    details,
    // The domain path "left as it is": list it as untouched, not as Connected.
    untouchedDomain: list.includes('domain') && s.domain?.name && !dnsOnCloudflare(s) ? s.domain.name : null,
    waiting: list.filter((k) => details[k] && waitingOnly(details[k])),
    files: files.map(tilde),
    projectsDir: dir ? tilde(dir) : null,
  };
}
