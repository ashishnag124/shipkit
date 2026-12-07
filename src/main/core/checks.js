// Runs check_setup.sh / mac_setup.sh status and turns their output into data. No Electron imports.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { childEnv } from './env.js';

export const SERVICES = ['prereqs', 'github', 'cloudflare', 'railway', 'domain', 'apple', 'expo', 'xcode', 'email', 'emaildomain', 'memory'];

// Dev and tests: the repo copy. A packaged app must pass its unpacked copy (bash can't read inside app.asar).
const DEFAULT_SCRIPTS = fileURLToPath(new URL('../../../resources/scripts/', import.meta.url));

const STATUS = { '✅': 'ok', '❌': 'bad', '⚪': 'skip' };

// [] or ['all'] means everything; otherwise known names only.
export function validateServices(services) {
  if (!Array.isArray(services) || !services.every((s) => typeof s === 'string')) {
    throw new TypeError('services must be an array of strings');
  }
  if (services.length === 0 || (services.length === 1 && services[0] === 'all')) return [];
  const bad = services.filter((s) => !SERVICES.includes(s));
  if (bad.length) throw new RangeError(`unknown service: ${bad.join(', ')}`);
  return [...new Set(services)];
}

// "== <service>" starts a section; ✅/❌/⚪ lines belong to the current one.
// A service passes only with at least one ✅ and no ❌.
export function parseCheckOutput(stdout) {
  const services = {};
  let current = null;
  for (const raw of String(stdout).split('\n')) {
    const line = raw.trimEnd();
    const head = line.match(/^== ([a-z]+)$/);
    if (head) {
      current = services[head[1]] ??= { pass: false, lines: [] };
      continue;
    }
    const status = STATUS[[...line][0]];
    if (!status || !current) continue;
    current.lines.push({ status, text: line.slice(line.indexOf(' ') + 1) });
  }
  for (const s of Object.values(services)) {
    s.pass = s.lines.some((l) => l.status === 'ok') && !s.lines.some((l) => l.status === 'bad');
  }
  return services;
}

function run(file, args, { env, timeout }) {
  return new Promise((resolve) => {
    execFile('/bin/bash', [file, ...args], { env, timeout, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : null) : 0,
        timedOut: Boolean(err && err.killed),
        stdout: String(stdout),
        stderr: String(stderr),
      });
    });
  });
}

export async function runChecks({
  services = [], record = false, scriptsDir = DEFAULT_SCRIPTS, shimDir, env, timeout = 180_000,
} = {}) {
  const names = validateServices(services);
  const args = [...(record ? ['--record'] : []), ...names];
  const res = await run(join(scriptsDir, 'check_setup.sh'), args, { env: childEnv({ shimDir, base: env }), timeout });
  return { ...res, services: parseCheckOutput(res.stdout) };
}

// "<id> <state> <detail>" lines -> { id: state }.
export function parseMacStatus(stdout) {
  const out = {};
  for (const line of String(stdout).split('\n')) {
    const m = line.match(/^([a-z0-9]+) ([a-z-]+)/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

export async function macStatus({ scriptsDir = DEFAULT_SCRIPTS, shimDir, env, timeout = 60_000 } = {}) {
  const res = await run(join(scriptsDir, 'mac_setup.sh'), ['status'], { env: childEnv({ shimDir, base: env }), timeout });
  return parseMacStatus(res.stdout);
}
