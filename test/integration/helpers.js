// Shared setup for integration tests: a throwaway HOME with stub tools, never the real one.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCRIPTS = fileURLToPath(new URL('../../resources/scripts/', import.meta.url));

// Stubs that make every check pass. Tests override single tools with stub().
const PASSING = {
  gh: `case "$1 $2" in
  "auth status") exit 0;;
  "api user") echo octo-test;;
esac`,
  git: `case "$*" in
  *user.email*) echo test@example.test;;
  *user.name*) echo Test Person;;
esac`,
  wrangler: 'echo "You are logged in with an OAuth Token, associated with the email cf@example.test."',
  railway: 'echo "Logged in as rail@example.test"',
  eas: 'echo expo-test',
  xcodebuild: 'echo "Xcode 99.0"; echo "Build version 99A1"',
  'xcode-select': 'echo /Library/Developer/CommandLineTools',
  dig: 'echo a.ns.cloudflare.com.; echo b.ns.cloudflare.com.',
  curl: `echo '{"result":{"status":"active"},"success":true}'`,
  python3: 'echo "Python 3.99.0"',
  uv: 'echo uv', jq: 'echo jq', watchman: 'echo watchman', pod: 'echo pod',
};

// A fresh HOME whose ~/.local/bin holds the stubs. check_setup.sh and mac_setup.sh put
// $HOME/.local/bin first on PATH, so the stubs win over this Mac's real tools.
export function makeHome() {
  const home = mkdtempSync(join(tmpdir(), 'shipkit-it-'));
  const bin = join(home, '.local', 'bin');
  mkdirSync(bin, { recursive: true });
  for (const [name, body] of Object.entries(PASSING)) stub(home, name, body);
  symlinkSync(process.execPath, join(bin, 'node'));
  return home;
}

export function stub(home, name, body) {
  const file = join(home, '.local', 'bin', name);
  rmSync(file, { force: true });
  writeFileSync(file, `#!/bin/bash\n${body}\n`);
  chmodSync(file, 0o755);
}

export function cleanup(home) {
  // Only ever remove a directory this file created.
  if (typeof home === 'string' && home.startsWith(join(tmpdir(), 'shipkit-it-'))) {
    rmSync(home, { recursive: true, force: true });
  }
}

export function testEnv(home, extra = {}) {
  return { HOME: home, PATH: `${join(home, '.local', 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin`, LANG: 'en_US.UTF-8', ...extra };
}

export function bash(home, script, args = [], { input, env } = {}) {
  const r = spawnSync('/bin/bash', [join(SCRIPTS, script), ...args], {
    env: testEnv(home, env), input, encoding: 'utf8', timeout: 60_000,
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

export function stateSet(home, path, value) {
  const r = spawnSync(process.execPath, [join(SCRIPTS, 'state.mjs'), 'set', path, JSON.stringify(value)], {
    env: testEnv(home), encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(r.stderr);
}

export function verified(home) {
  const r = spawnSync(process.execPath, [join(SCRIPTS, 'state.mjs'), 'get', 'verified'], { env: testEnv(home), encoding: 'utf8' });
  return r.stdout.trim() ? JSON.parse(r.stdout) : {};
}
