// Account logins run as background jobs, ported from the legacy server's LOGINS.
// UNVERIFIED without a TTY (HANDOFF §8): gh --web with GH_BROWSER, wrangler login /
// --device, eas login --browser, script-wrapped railway login. No Electron imports.
import { run } from '../../../resources/scripts/lib.mjs';
import { childEnv } from './env.js';
import { stripAnsi, stripTokenEnv, which } from './jobs.js';

export const LOGIN_SERVICES = ['github', 'cloudflare', 'cloudflare-device', 'expo', 'railway'];

// For JobView.reason: the button to click again (the renderer's labels) and the tool's plain name.
export const LOGIN_RETRY = {
  github: 'Connect GitHub', cloudflare: 'Connect Cloudflare', 'cloudflare-device': 'Connect with a code', expo: 'Connect Expo', railway: 'Connect Railway',
};
const LOGIN_TOOL = {
  github: 'The GitHub tool', cloudflare: 'The Cloudflare tool', 'cloudflare-device': 'The Cloudflare tool', expo: 'The Expo tool', railway: 'The Railway tool',
};
const reasonOpts = (service) => ({ retry: LOGIN_RETRY[service], tool: LOGIN_TOOL[service], login: true });

export function loginEnv({ shimDir, env = process.env } = {}) {
  return stripTokenEnv(childEnv({ shimDir, base: env }));
}

// Git identity from the GitHub login: <id>+<login>@users.noreply.github.com.
// `exec(cmd, args, {env})` -> {code, stdout}; injectable for tests and mock mode.
export async function gitIdentity(apply, { env, exec = run, onLogin } = {}) {
  const get = async (k) => (await exec('git', ['config', '--global', '--get', k], { env })).stdout.trim();
  const current = { name: await get('user.name'), email: await get('user.email') };
  const u = await exec('gh', ['api', 'user', '--jq', '[.id,.login,(.name // .login)]|@tsv'], { env });
  if (u.code !== 0) return { current, proposed: null };
  const [id, login, name] = u.stdout.trim().split('\t');
  if (!/^\d+$/.test(id || '') || !/^[A-Za-z0-9-]{1,39}$/.test(login || '')) return { current, proposed: null };
  const proposed = { name: name || login, email: `${id}+${login}@users.noreply.github.com` };
  onLogin?.(login);
  if (!apply) return { current, proposed };
  await exec('git', ['config', '--global', 'user.name', proposed.name], { env });
  await exec('git', ['config', '--global', 'user.email', proposed.email], { env });
  await exec('git', ['config', '--global', 'init.defaultBranch', 'main'], { env });
  return { current: proposed, proposed, applied: true };
}

// ---------- who the person is logged in as (cloudflare.email, railway.email, expo.username) ----------
// Output formats are not verified against real accounts: the parsers accept a few
// plausible shapes and return null for anything else, so nothing odd is recorded.
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const EXPO_USER_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const cleanEmail = (v) => {
  const m = typeof v === 'string' ? v.trim().match(new RegExp(`^${EMAIL_RE.source}$`)) : null;
  return m && m[0].length <= 254 ? m[0] : null;
};
const textLines = (out) => stripAnsi(out).split('\n').map((l) => l.trim()).filter(Boolean);
const parseJson = (out) => { try { return JSON.parse(String(out).trim()); } catch { return undefined; } };

// `wrangler whoami`: "You are logged in with an OAuth Token, associated with the email x@y.com."
// (plus an account table). Only trusted when it says the person is logged in. Without an
// "email" line, an address is used only if it is the only one in the output (table rows).
export function parseWranglerWhoami(out) {
  const text = stripAnsi(out);
  if (!/you are logged in/i.test(text) || /not (logged in|authenticated)/i.test(text)) return null;
  const line = textLines(text).find((l) => /email/i.test(l) && EMAIL_RE.test(l));
  if (line) return cleanEmail(line.match(EMAIL_RE)[0]);
  const all = new Set(text.match(new RegExp(EMAIL_RE.source, 'g')) || []);
  return all.size === 1 ? cleanEmail([...all][0]) : null;
}

// `railway whoami --json`: {"email": ...} (or {"user": {"email": ...}}); plain text
// "Logged in as Name (x@y.com)" is accepted too.
export function parseRailwayWhoami(out) {
  const j = parseJson(out);
  if (j && typeof j === 'object') return cleanEmail(j.email ?? j.user?.email);
  const line = textLines(out).find((l) => /logged in as/i.test(l) && !/not logged in/i.test(l));
  const m = line?.match(EMAIL_RE);
  return m ? cleanEmail(m[0]) : null;
}

// `eas whoami`: the username alone on the first line (newer versions add more lines after it),
// or "Logged in as <username>".
export function parseEasWhoami(out) {
  const lines = textLines(out);
  if (!lines.length || lines.some((l) => /not logged in/i.test(l))) return null;
  const first = lines[0].replace(/^logged in as\s+/i, '').replace(/\s+\(.*\)$/, '');
  return EXPO_USER_RE.test(first) ? first : null;
}

export const ACCOUNT_FIELDS = { cloudflare: 'email', railway: 'email', expo: 'username' };
export const accountService = (loginService) => (loginService === 'cloudflare-device' ? 'cloudflare' : loginService);

// One whoami run for a service with an ACCOUNT_FIELDS entry -> value or null. Never throws.
export async function accountWhoami(service, { env, exec = run, timeout = 15_000 } = {}) {
  try {
    let r;
    switch (service) {
      case 'cloudflare':
        r = which('wrangler', env)
          ? await exec('wrangler', ['whoami'], { env, timeout })
          : await exec('npx', ['--yes', 'wrangler', 'whoami'], { env, timeout });
        return r.code === 0 ? parseWranglerWhoami(r.stdout) : null;
      case 'railway':
        r = await exec('railway', ['whoami', '--json'], { env, timeout });
        return r.code === 0 ? parseRailwayWhoami(r.stdout) : null;
      case 'expo':
        r = await exec('eas', ['whoami'], { env, timeout });
        return r.code === 0 ? parseEasWhoami(r.stdout) : null;
      default: return null;
    }
  } catch {
    return null;
  }
}

// Job spec for one login. `identity(apply)` is the gitIdentity to use after GitHub.
export function loginJobSpec(service, opts) {
  const spec = loginCommand(service, opts);
  return { ...spec, ...reasonOpts(service) };
}

function loginCommand(service, { env, exec = run, identity, platform = process.platform }) {
  const wrangler = (extra) => (which('wrangler', env)
    ? { cmd: 'wrangler', args: ['login', ...extra] }
    : { cmd: 'npx', args: ['--yes', 'wrangler', 'login', ...extra] });
  switch (service) {
    case 'github':
      return {
        cmd: 'gh',
        args: ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'],
        env: { ...env, GH_BROWSER: '/usr/bin/true' },
        // After login: let git use gh's login, and set the git identity only if none is set.
        onDone: async () => {
          await exec('gh', ['auth', 'setup-git'], { env });
          const g = await identity(false);
          if (g.proposed && !g.current.email) await identity(true);
        },
      };
    case 'cloudflare': return { ...wrangler([]), env };
    case 'cloudflare-device': return { ...wrangler(['--device']), env };
    case 'expo': return { cmd: 'eas', args: ['login', '--browser'], env };
    // Railway's login wants a terminal; `script` gives it one on macOS.
    case 'railway': return platform === 'darwin'
      ? { cmd: 'script', args: ['-q', '/dev/null', 'railway', 'login'], env }
      : { cmd: 'railway', args: ['login'], env };
    default: throw new Error('Unknown login.');
  }
}
