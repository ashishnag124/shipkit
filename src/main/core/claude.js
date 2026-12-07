// Claude Code settings: opt-in allow rules so Claude can run the read-only checks
// without asking. Rule syntax checked 2026-12-06 against
// https://code.claude.com/docs/en/permissions: `Bash(cmd:*)` is a documented equivalent of
// `Bash(cmd *)` (prefix match; also matches the bare command); a rule without `*` is exact.
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, accessSync, statSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { childEnv } from './env.js';

export const READONLY_RULES = [
  'Bash(bash ~/.config/ai-builder/bin/check_setup.sh:*)',
  'Bash(bash ~/.config/ai-builder/bin/mac_setup.sh status)',
  'Bash(gh auth status:*)',
  'Bash(npx wrangler whoami:*)',
  'Bash(railway whoami:*)',
  'Bash(eas whoami:*)',
];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Add rules to permissions.allow in settingsPath. Never removes or reorders
// existing entries or touches other keys. Backs up to .bak before changing an
// existing file; leaves it untouched (and throws) if it isn't valid JSON.
// Writes in place so a symlinked settings.json stays a symlink.
export function mergeAllowRules(settingsPath, rules = READONLY_RULES) {
  if (!Array.isArray(rules) || !rules.every((r) => typeof r === 'string' && r.trim())) {
    throw new Error('Rules must be a list of non-empty strings.');
  }
  let text = null;
  try { text = readFileSync(settingsPath, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  let settings = {};
  if (text !== null) {
    try { settings = JSON.parse(text); } catch {
      throw new Error(`${settingsPath} isn't valid JSON, so it was left unchanged. Fix or remove it, then try again.`);
    }
    if (!isObj(settings)) throw new Error(`${settingsPath} isn't a settings object, so it was left unchanged.`);
    if ('permissions' in settings && !isObj(settings.permissions)) throw new Error(`"permissions" in ${settingsPath} isn't an object, so it was left unchanged.`);
    if (settings.permissions && 'allow' in settings.permissions && !Array.isArray(settings.permissions.allow)) {
      throw new Error(`"permissions.allow" in ${settingsPath} isn't a list, so it was left unchanged.`);
    }
  }
  const allow = settings.permissions?.allow ?? [];
  const added = [...new Set(rules)].filter((r) => !allow.includes(r));
  if (!added.length && text !== null) return { added };
  if (text !== null) copyFileSync(settingsPath, settingsPath + '.bak');
  settings.permissions = { ...(settings.permissions || {}), allow: [...allow, ...added] };
  mkdirSync(dirname(settingsPath), { recursive: true, mode: 0o700 });
  writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n', { mode: 0o600 });
  return { added };
}

// claude.appStatus: is the Claude desktop app installed (/Applications or ~/Applications),
// and is a `claude` command on the PATH ShipKit gives its child processes?
const isApp = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const isExecutable = (p) => {
  try { return statSync(p).isFile() && (accessSync(p, constants.X_OK), true); } catch { return false; }
};
// systemApps: tests only.
export function claudeAppStatus({ shimDir, env = process.env, systemApps = '/Applications' } = {}) {
  const home = env.HOME || homedir();
  const app = [join(systemApps, 'Claude.app'), join(home, 'Applications', 'Claude.app')].some(isApp);
  const cli = childEnv({ shimDir, base: env }).PATH.split(delimiter).some((d) => d && isExecutable(join(d, 'claude')));
  return { app, cli };
}
