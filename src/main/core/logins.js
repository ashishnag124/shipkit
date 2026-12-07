// Account logins run as background jobs, ported from the legacy server's LOGINS.
// UNVERIFIED without a TTY (HANDOFF §8): gh --web with GH_BROWSER, wrangler login /
// --device, eas login --browser, script-wrapped railway login. No Electron imports.
import { run } from '../../../resources/scripts/lib.mjs';
import { childEnv } from './env.js';
import { stripTokenEnv, which } from './jobs.js';

export const LOGIN_SERVICES = ['github', 'cloudflare', 'cloudflare-device', 'expo', 'railway'];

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

// Job spec for one login. `identity(apply)` is the gitIdentity to use after GitHub.
export function loginJobSpec(service, { env, exec = run, identity, platform = process.platform }) {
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
