// Copy the bundled scripts to ~/.config/ai-builder/bin so Claude can run them
// even if ShipKit is deleted. Overwrites older copies; removes nothing.
import { readdirSync, copyFileSync, chmodSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BIN, HOME } from '../../../resources/scripts/lib.mjs';

const DEFAULT_FROM = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'resources', 'scripts');

export function installScripts({ from = DEFAULT_FROM, to = BIN } = {}) {
  mkdirSync(to, { recursive: true, mode: 0o700 });
  chmodSync(to, 0o700);
  const installed = [];
  for (const e of readdirSync(from, { withFileTypes: true })) {
    if (!e.isFile() || e.name.startsWith('.')) continue;
    const tmp = join(to, `.${e.name}.${process.pid}.tmp`);
    try {
      copyFileSync(join(from, e.name), tmp);
      chmodSync(tmp, e.name.endsWith('.sh') ? 0o700 : 0o600);
      renameSync(tmp, join(to, e.name)); // replaces a file or symlink, never writes through it
    } catch (err) {
      rmSync(tmp, { force: true });
      throw err;
    }
    installed.push(e.name);
  }
  return installed;
}

// The thin Claude skill (resources/claude/SKILL.md) → ~/.claude/skills/shipkit/SKILL.md.
// Written with the memory files by "Check everything and save"; replaces an older copy.
export function installSkill({ from, to = join(HOME, '.claude', 'skills', 'shipkit', 'SKILL.md') }) {
  mkdirSync(dirname(to), { recursive: true });
  const tmp = join(dirname(to), `.SKILL.md.${process.pid}.tmp`);
  try {
    copyFileSync(from, tmp);
    renameSync(tmp, to);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  return to;
}
