// "Check everything and save": projects folder, every chosen check with --record,
// then the memory files with only verified facts. No Electron imports.
import { mkdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { HOME, patchState, readState, services, isVerified, writeMemoryFiles } from '../../../resources/scripts/lib.mjs';

const NAMES = { prereqs: 'Mac tools', github: 'GitHub', cloudflare: 'Cloudflare', railway: 'Railway', domain: 'your domain', apple: 'App Store Connect', expo: 'Expo', xcode: 'Xcode' };
const tilde = (p) => (p.startsWith(HOME + sep) ? '~' + p.slice(HOME.length) : p);

// The projects folder, only if it is inside HOME. Returns the absolute path or null.
export function projectsDir(state) {
  const raw = typeof state.projectsDir === 'string' && state.projectsDir.trim() ? state.projectsDir.trim() : '~/Projects';
  const abs = resolve(raw.replace(/^~(?=\/|$)/, HOME));
  return abs.startsWith(HOME + sep) ? abs : null;
}

// runCheck(service) -> {ok, items}; it must record the result (recordVerified).
export async function runFinish({ runCheck }, task) {
  const dir = projectsDir(readState());
  if (dir) mkdirSync(dir, { recursive: true, mode: 0o755 });
  else task.line('The projects folder must be inside your home folder, so it was not created.');
  const list = services(readState());
  for (const [i, svc] of list.entries()) {
    task.progress(i, list.length, NAMES[svc] || svc);
    await runCheck(svc);
  }
  task.progress(list.length, list.length, '');
  const files = writeMemoryFiles(readState());
  const s = patchState({ status: { memory: 'done' } });
  return {
    connected: list.filter((k) => isVerified(s, k)),
    notYet: list.filter((k) => !isVerified(s, k)),
    files: files.map(tilde),
    projectsDir: dir ? tilde(dir) : null,
  };
}
