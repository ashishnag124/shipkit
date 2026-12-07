import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { rmSync, writeFileSync, readFileSync, statSync, lstatSync, existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTempHome } from './home.js';

const { home, lib } = await withTempHome();
const profile = await import('../../src/main/core/profile.js');
const SYNC = fileURLToPath(new URL('../../resources/scripts/sync_profile.sh', import.meta.url));

const CLAUDE_MD = join(home, '.claude', 'CLAUDE.md');
const ok = (...svcs) => Object.fromEntries(svcs.map((k) => [k, { ok: true, at: '2026-12-01T00:00:00Z' }]));

beforeEach(() => {
  for (const p of [lib.CFG, join(home, '.claude'), join(home, '.codex'), join(home, '.gemini'), join(home, 'elsewhere')]) {
    rmSync(p, { recursive: true, force: true });
  }
});

// ---------- renderProfile ----------

test('only verified services are described as connected', () => {
  const s = {
    name: 'Linda', plans: { data: 'railway' }, github: { username: 'linda' }, railway: { email: 'l@example.com' },
    verified: { ...ok('github'), cloudflare: { ok: false, at: '2026-11-30T10:00:00Z' } },
  };
  const out = profile.renderProfile(s);
  const connected = out.split('## Connected')[1].split('## My choices')[0];
  assert.match(connected, /Code — GitHub/);
  assert.doesNotMatch(connected, /Cloudflare Workers|Railway|Tools on this Mac/);
  const pending = out.split("## Not set up yet — don't assume these work")[1].split('##')[0];
  assert.match(pending, /- Cloudflare \(last check failed 2026-11-30\)/);
  assert.match(pending, /- Railway \(never checked\)/);
  assert.match(pending, /- developer tools on this Mac \(never checked\)/);
  assert.doesNotMatch(out, /## Recipes/);

  const all = profile.renderProfile({ ...s, verified: ok('prereqs', 'github', 'cloudflare', 'railway') });
  assert.match(all, /Websites — Cloudflare Workers/);
  assert.match(all, /Servers & databases — Railway/);
  assert.match(all, /## Recipes/);
  assert.doesNotMatch(all, /## Not set up yet/);
});

test('nothing verified says so', () => {
  const out = profile.renderProfile({});
  assert.match(out, /## Connected[^\n]*\n- Nothing yet\./);
});

test('keep-DNS domain is left alone; Cloudflare domain gets subdomain recipes once verified', () => {
  const keep = profile.renderProfile({
    domain: { situation: 'elsewhere-live', dnsPlan: 'keep', name: 'lindaspottery.com', registrar: 'GoDaddy' },
    verified: ok('cloudflare', 'domain'),
  });
  assert.match(keep, /\*\*left exactly as it is\*\* — DNS is not on Cloudflare/);
  assert.doesNotMatch(keep, /Domain — `lindaspottery.com`\*\* on Cloudflare DNS/);
  assert.doesNotMatch(keep, /\*\*Subdomain:\*\*/);

  const cfState = { domain: { situation: 'elsewhere-empty', name: 'lindaspottery.com', zoneId: 'abc123' } };
  const notYet = profile.renderProfile({ ...cfState, verified: ok('cloudflare') });
  assert.match(notYet, /is being moved to Cloudflare — \*\*not active yet\*\*/);
  assert.doesNotMatch(notYet, /\*\*Subdomain:\*\*/);

  const active = profile.renderProfile({ ...cfState, verified: ok('cloudflare', 'domain') });
  assert.match(active, /Domain — `lindaspottery.com`\*\* on Cloudflare DNS \(Zone ID abc123\)/);
  assert.match(active, /DNS is on Cloudflare/);
  assert.match(active, /\*\*Subdomain:\*\* add .*<project>\.lindaspottery\.com/);
});

test('no skill-era wording; points to ShipKit', () => {
  const out = profile.renderProfile({ verified: ok('github') , plans: { ios: 'now' } });
  assert.doesNotMatch(out, /builder-accounts-setup|open_setup|setup window|\bskill\b/i);
  assert.match(out, /by ShipKit/);
  assert.match(out, /`open -a ShipKit`/);
});

test('secret names are listed, values never', () => {
  lib.setSecret('CLOUDFLARE_DNS_API_TOKEN', 'Zq9xLm2PwR7tYv4KcN8bHj3D');
  const out = profile.renderProfile({ verified: ok('cloudflare') });
  assert.match(out, /holds: CLOUDFLARE_DNS_API_TOKEN\./);
  assert.equal(out.includes('Zq9xLm2PwR7tYv4KcN8bHj3D'), false);
});

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function rnd(n) { return [...randomBytes(n)].map((b) => ALNUM[b % ALNUM.length]).join(''); }
function tokenLike() {
  const prefixes = ['ghp_', 'gho_', 'github_pat_', 'sk-ant-api03-', 'sk_live_', 'rk_live_', 're_', 'AKIA', 'cf', ''];
  const p = prefixes[randomBytes(1)[0] % prefixes.length];
  return p === 'AKIA' ? p + rnd(16).toUpperCase() : p + rnd(24 + (randomBytes(1)[0] % 20));
}

test('fuzz: no stored credential value ever appears in the profile', () => {
  const CREDENTIALS = ['CLOUDFLARE_DNS_API_TOKEN', 'RESEND_API_KEY', 'ANTHROPIC_API_KEY'];
  for (let i = 0; i < 200; i++) {
    rmSync(lib.SECRETS, { force: true });
    const values = CREDENTIALS.map((n) => { const v = tokenLike(); lib.setSecret(n, v); return v; });
    const pick = () => (randomBytes(1)[0] % 2 ? values[randomBytes(1)[0] % values.length] : tokenLike());
    const s = {
      name: pick(), level: 'new', projectsDir: pick(),
      plans: { data: 'railway', ios: 'now', iosPath: i % 2 ? 'expo' : 'native', merge: 'review', tools: ['codex'] },
      github: { username: pick() }, cloudflare: { email: pick() },
      domain: { situation: i % 3 ? 'elsewhere-empty' : 'elsewhere-live', dnsPlan: 'keep', name: 'example.com', registrar: pick(), protect: pick(), zoneId: pick() },
      railway: { email: pick(), plan: pick(), trialStarted: pick() },
      apple: { teamId: pick(), teamType: pick(), keyId: pick(), owner: 'me' },
      expo: { username: pick() },
      notes: [pick(), `my key is ${pick()} ok`, pick() + pick()],
      verified: ok('prereqs', 'github', 'cloudflare', 'railway', 'domain', 'apple', 'expo', 'xcode'),
    };
    const out = profile.renderProfile(s);
    for (const v of values) assert.equal(out.includes(v), false, `iteration ${i} leaked a stored value`);
    assert.equal(profile.looksSecret(out), false, `iteration ${i} left a token-like string`);
  }
});

// ---------- upsertBlock ----------

const START = '<!-- ai-builder:start -->';
const END = '<!-- ai-builder:end -->';

test('upsertBlock creates the file with the managed block', () => {
  profile.upsertBlock(CLAUDE_MD, '# My build stack\nhello\n');
  assert.equal(readFileSync(CLAUDE_MD, 'utf8'),
    `${START}\n<!-- Managed by ShipKit; edits inside these markers are overwritten. -->\n# My build stack\nhello\n${END}\n`);
  assert.equal(statSync(CLAUDE_MD).mode & 0o777, 0o600);
  assert.equal(existsSync(CLAUDE_MD + '.bak'), false);
});

test('upsertBlock preserves other content, replaces the old block, backs up, is idempotent', () => {
  mkdirSync(join(home, '.claude'));
  const before = `# My rules\n\nBe kind.\n\n${START}\nold profile\n${END}\n\n## Later section\nkeep me\n`;
  writeFileSync(CLAUDE_MD, before);
  profile.upsertBlock(CLAUDE_MD, 'new profile\n');
  const once = readFileSync(CLAUDE_MD, 'utf8');
  assert.equal(readFileSync(CLAUDE_MD + '.bak', 'utf8'), before);
  assert.equal(once, `# My rules\n\nBe kind.\n\n\n## Later section\nkeep me\n\n${START}\n<!-- Managed by ShipKit; edits inside these markers are overwritten. -->\nnew profile\n${END}\n`);
  assert.doesNotMatch(once, /old profile/);
  profile.upsertBlock(CLAUDE_MD, 'new profile\n');
  assert.equal(readFileSync(CLAUDE_MD, 'utf8'), once);
  assert.equal(readFileSync(CLAUDE_MD + '.bak', 'utf8'), once);
});

test('upsertBlock keeps a symlinked CLAUDE.md a symlink', () => {
  mkdirSync(join(home, 'elsewhere'));
  mkdirSync(join(home, '.claude'));
  const real = join(home, 'elsewhere', 'CLAUDE.md');
  writeFileSync(real, 'dotfiles content\n');
  symlinkSync(real, CLAUDE_MD);
  profile.upsertBlock(CLAUDE_MD, 'profile\n');
  assert.equal(lstatSync(CLAUDE_MD).isSymbolicLink(), true);
  assert.match(readFileSync(real, 'utf8'), /^dotfiles content\n\n<!-- ai-builder:start -->\n/);
});

test('upsertBlock refuses token-like text and leaves the file untouched', () => {
  mkdirSync(join(home, '.claude'));
  writeFileSync(CLAUDE_MD, 'mine\n');
  for (const bad of ['ghp_' + 'a'.repeat(30), 'x -----BEGIN PRIVATE KEY----- y', 'sk-ant-' + 'b'.repeat(20), 'AKIA' + 'C'.repeat(16)]) {
    assert.throws(() => profile.upsertBlock(CLAUDE_MD, `profile ${bad}\n`), /appears to contain a secret/);
  }
  assert.equal(readFileSync(CLAUDE_MD, 'utf8'), 'mine\n');
  assert.equal(existsSync(CLAUDE_MD + '.bak'), false);
});

// ---------- writeMemoryFiles / sync ----------

test('writeMemoryFiles writes build-stack.md and CLAUDE.md; Codex/Gemini only when used', () => {
  let written = profile.writeMemoryFiles({ name: 'Ana' });
  assert.deepEqual(written, [lib.PROFILE, CLAUDE_MD]);
  assert.equal(statSync(lib.PROFILE).mode & 0o777, 0o600);
  assert.ok(readFileSync(CLAUDE_MD, 'utf8').includes(readFileSync(lib.PROFILE, 'utf8')));

  written = profile.writeMemoryFiles({ plans: { tools: ['codex'] } });
  assert.deepEqual(written, [lib.PROFILE, CLAUDE_MD, join(home, '.codex', 'AGENTS.md')]);

  mkdirSync(join(home, '.gemini'));
  written = profile.writeMemoryFiles({});
  assert.deepEqual(written, [lib.PROFILE, CLAUDE_MD, join(home, '.codex', 'AGENTS.md'), join(home, '.gemini', 'GEMINI.md')]);
});

test('sync_profile.sh (without --verify) writes memory files and prints the same lines', () => {
  lib.patchState({ plans: { tools: ['gemini', 'cursor', 'claude-app'] } });
  const out = execFileSync('bash', [SYNC], { env: { ...process.env, HOME: home }, encoding: 'utf8' });
  assert.equal(out, [
    'Saved to ~/.claude/CLAUDE.md',
    'Saved to ~/.gemini/GEMINI.md',
    'Cursor: paste ~/.config/ai-builder/build-stack.md into Cursor → Settings → Rules → User Rules.',
    "Claude app: paste the 'Defaults' section into Settings → Profile (personal preferences).",
    '',
  ].join('\n'));
  assert.match(readFileSync(join(home, '.gemini', 'GEMINI.md'), 'utf8'), /<!-- ai-builder:start -->/);
  assert.equal(existsSync(join(home, '.codex')), false);
});
