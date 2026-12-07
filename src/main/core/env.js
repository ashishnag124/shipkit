// Environment for every child process the app starts. No Electron imports.
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

// Apps opened from Finder don't get the shell's PATH, so put the usual tool folders first.
export function childEnv({ shimDir, base = process.env } = {}) {
  const home = base.HOME || homedir();
  const front = [join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  const parts = [...front, ...(base.PATH || '').split(delimiter)];
  // Last, so a real installed node always wins over the shim.
  if (shimDir) parts.push(shimDir);
  return { ...base, PATH: parts.filter(Boolean).join(delimiter) };
}

// Single-quote a string for sh: 'it'\''s' style.
const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// Writes <dir>/node, which runs this app's own binary as Node, for Macs without Node yet.
export function ensureNodeShim(dir, execPath = process.execPath) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'node');
  writeFileSync(file, `#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec ${shQuote(execPath)} "$@"\n`, { mode: 0o700 });
  chmodSync(file, 0o700);
  return file;
}
