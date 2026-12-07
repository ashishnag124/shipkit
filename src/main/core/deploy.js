// "Put a test page online" (finish step): writes one tiny static page into
// <projects>/shipkit-test-page/ and puts it on the person's Cloudflare account with
// `wrangler deploy`. The URL is saved only after a real deploy printed it. No Electron imports.
// UNVERIFIED against a real account (only run in mock mode so far): see docs/DECISIONS.md, M5.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { HOME, patchState, readState } from '../../../resources/scripts/lib.mjs';
import { projectsDir } from './finish.js';
import { failureReason, which } from './jobs.js';
import { PlainError } from './errors.js';
import { TEST_PAGE_NAME, isTestPageUrl } from '../external.js';

export const TEST_PAGE_KEY = 'test-page';

const PAGE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>It works</title></head>
<body style="font-family: -apple-system, system-ui, sans-serif; text-align: center; padding: 15vh 1.5rem;">
<h1>It works!</h1>
<p>This test page was put online by ShipKit. Your setup is ready for Claude to build real apps.</p>
</body>
</html>
`;

// Static assets only, no script (`main` is optional for assets-only Workers).
const config = (date) => `{
  "name": "${TEST_PAGE_NAME}",
  "compatibility_date": "${date}",
  "assets": { "directory": "./public" }
}
`;

// Writes the project; returns its folder. Only ever inside HOME.
export function writeTestProject(state) {
  const base = projectsDir(state);
  const dir = base && join(base, TEST_PAGE_NAME);
  if (!dir || !dir.startsWith(HOME + sep)) throw new PlainError('The projects folder must be inside your home folder. Change it under “Where your projects go”, then try again.');
  mkdirSync(join(dir, 'public'), { recursive: true, mode: 0o755 });
  writeFileSync(join(dir, 'public', 'index.html'), PAGE);
  writeFileSync(join(dir, 'wrangler.jsonc'), config(new Date().toISOString().slice(0, 10)));
  return dir;
}

// The last https://shipkit-test-page.<subdomain>.workers.dev printed, or null.
export function parseTestPageUrl(text) {
  const urls = (String(text).match(/https:\/\/[^\s"'<>]+/g) || []).map((u) => u.replace(/[).,;]+$/, '').replace(/\/$/, ''));
  return urls.filter(isTestPageUrl).pop() || null;
}

// Plain words for what went wrong. Patterns are from wrangler's source, not a real run. // VERIFY
// Usually one string; for a fix the person does in steps, an array: [what happened, ...steps]
// (the finish step shows the steps numbered, with Open Cloudflare as the main button).
export function deployReason(text) {
  // First deploy on an account with no workers.dev subdomain: without a terminal wrangler
  // answers its own "register one now?" question with no and stops.
  if (/register a workers\.dev subdomain/i.test(text)) {
    return [ // VERIFY click path
      'Cloudflare needs one more thing first: a free web address for your account.',
      'Click Open Cloudflare (or go to dash.cloudflare.com).',
      'In the menu on the left, click Workers & Pages (it may be under Compute).',
      'Where it asks for a subdomain (the first part of that address), type a short name — for example your first name with a number after it — and save it.',
      'Come back here and click Try again.',
    ];
  }
  if (/CLOUDFLARE_API_TOKEN|not logged in|not authenticated|wrangler login/i.test(text)) {
    return 'Cloudflare isn’t connected on this Mac anymore. Go back to the Cloudflare step and click Connect Cloudflare, then come back and click Try again.';
  }
  return failureReason({ lines: String(text).split('\n') }, { retry: 'the Try again button' });
}

const fail = (reason) => Object.assign(new PlainError('The test page didn’t go online.'), { reason });

// Real command: wrangler (or npx wrangler) deploy, run inside the project folder.
export function deploySpec(dir, { env }) {
  const viaNpx = !which('wrangler', env);
  return {
    cmd: viaNpx ? 'npx' : 'wrangler',
    args: [...(viaNpx ? ['--yes', 'wrangler'] : []), 'deploy'],
    env,
    timeoutMs: 5 * 60_000,
    spawn: (cmd, args, opts) => spawn(cmd, args, { ...opts, cwd: dir }),
  };
}

// The job (jobs.startTask). spec(dir) -> exec spec (mock mode replaces it).
export async function runTestDeploy({ spec }, task) {
  const dir = writeTestProject(readState());
  task.line('Putting the test page online…');
  const r = await task.exec(spec(dir));
  const text = task.text();
  const url = r.code === 0 ? parseTestPageUrl(text) : null;
  if (!url) throw fail(r.notFound ? 'The Cloudflare tool isn’t installed yet. Go back to Set up your Mac.' : deployReason(text));
  patchState({ cloudflare: { testPage: { url, at: new Date().toISOString() } } });
  return { url };
}
