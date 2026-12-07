// "Set up your Mac": mac_setup.sh status and the install jobs. No Electron imports.
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { childEnv } from './env.js';

export const MAC_ACTIONS = ['clt', 'homebrew', 'tools', 'xcode', 'shellenv', 'claude'];

// Plain names for the progress line ("Installing Python… 4 of 9").
const TOOL_LABELS = {
  git: 'git', gh: 'GitHub tool', node: 'Node.js', python: 'Python', uv: 'uv', jq: 'jq',
  wrangler: 'Cloudflare tool', watchman: 'watchman', cocoapods: 'CocoaPods', 'eas-cli': 'Expo tool', railway: 'Railway tool',
};
export const toolLabel = (id) => TOOL_LABELS[id] ?? id;

// "<id> <state> <detail>" lines -> { id: { state, detail } }.
export function parseMacItems(stdout) {
  const items = {};
  for (const line of String(stdout).split('\n')) {
    const m = line.match(/^([a-z0-9]+) ([a-z-]+) ?(.*)$/);
    if (m) items[m[1]] = { state: m[2], detail: m[3].trim() };
  }
  return items;
}

export function realMacStatus({ scriptsDir, shimDir, env = process.env }) {
  return new Promise((resolve) => {
    execFile('/bin/bash', [join(scriptsDir, 'mac_setup.sh'), 'status'], { env: childEnv({ shimDir, base: env }), timeout: 60_000 }, (err, stdout) => {
      resolve(parseMacItems(stdout || ''));
    });
  });
}

// Arguments come from the saved state, never from the renderer.
export function macArgs(action, state) {
  if (!MAC_ACTIONS.includes(action)) throw new Error('Unknown action.');
  if (action !== 'tools') return [action];
  const args = ['tools'];
  if (state.plans?.ios === 'now') args.push('ios');
  if (state.plans?.data === 'railway') args.push('railway');
  return args;
}

export function macJobSpec(action, state, { scriptsDir, shimDir, env = process.env }) {
  return {
    cmd: '/bin/bash',
    args: [join(scriptsDir, 'mac_setup.sh'), ...macArgs(action, state)],
    env: childEnv({ shimDir, base: env }),
    timeoutMs: 60 * 60_000,
    progressLabel: toolLabel,
  };
}
