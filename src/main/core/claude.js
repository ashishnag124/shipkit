// Claude Code settings: opt-in allow rules so Claude can run the read-only checks
// without asking. Rule syntax checked 2026-12-06 against
// https://code.claude.com/docs/en/permissions: `Bash(cmd:*)` is a documented equivalent of
// `Bash(cmd *)` (prefix match; also matches the bare command); a rule without `*` is exact.
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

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
