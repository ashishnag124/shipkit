// "Set up your Mac": mac_setup.sh status and the install jobs. No Electron imports.
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { childEnv } from './env.js';

export const MAC_ACTIONS = ['clt', 'homebrew', 'tools', 'xcode', 'shellenv', 'claude'];
// mac.start also accepts 'all': one job (key mac-all) that runs the chain below.
export const MAC_START_ACTIONS = [...MAC_ACTIONS, 'all'];

// The button each job's failure reason tells the person to click again (the renderer's labels):
// a single part is retried from its row's "Retry this part" button (steps/mac.js).
export const MAC_RETRY = {
  clt: 'Retry this part', homebrew: 'Retry this part', tools: 'Retry this part', xcode: 'Open Xcode in the App Store',
  shellenv: 'Retry this part', claude: 'Retry this part', all: 'Install everything',
};

// Intel Macs have no Homebrew .pkg path: Homebrew is installed with one line in Terminal.
export const homebrewNeedsTerminal = (items) => !!items?.homebrew && items.homebrew.state !== 'ok' && items.homebrew.detail === 'x86_64';
export const INTEL_HOMEBREW_REASON = 'On this Mac, Homebrew is installed with one line in Terminal. Follow the Homebrew steps shown on this page, then click Install everything again.';

// Plain reasons for mac_setup.sh's own "<id> fail|terminal <detail>" lines.
function macReason(text) {
  if (/^homebrew terminal/m.test(text)) return INTEL_HOMEBREW_REASON;
  if (/^tools fail Homebrew first/m.test(text)) return 'Homebrew needs to be installed first. Install Homebrew, then try this again.';
  if (/installer signature check failed/.test(text)) return "The Homebrew installer that was downloaded didn't pass Apple's safety check, so it wasn't opened. Try again later; if it keeps happening, use Copy diagnostics in Help and send it to whoever helps you.";
  return null;
}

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
    retry: MAC_RETRY[action],
    reason: macReason,
  };
}

// ---------- mac.start { action: 'all' }: everything in order, as one job ----------
// Status ids `tools` installs (mac_setup.sh status names), per the saved choices.
export function toolIds(state) {
  const ids = ['git', 'gh', 'node', 'python3', 'uv', 'jq', 'wrangler'];
  if (state.plans?.ios === 'now') ids.push('watchman', 'pod', 'eas');
  if (state.plans?.data === 'railway') ids.push('railway');
  return ids;
}

export const WAITING = {
  // VERIFY: "10 minutes or more" for the Command Line Tools download (seen 5-15+ minutes; varies with the connection).
  clt: 'Apple’s pop-up: click Install (not Get Xcode), then Agree. Already clicked? It’s downloading now — this can take 10 minutes or more.',
  homebrew: 'Homebrew’s installer window: Continue → Agree → Install, then your Mac password',
};
const LABELS = {
  clt: 'Installing Apple’s developer tools…',
  homebrew: 'Installing Homebrew…',
  shellenv: 'Making the new tools easy to find…',
  claude: 'Installing Claude Code…',
  check: 'Checking what’s already installed…',
};
const fail = (message, reason) => Object.assign(new Error(message), { reason });
// Why a part of the chain failed, from its output; never raw CLI text.
const chainReason = (text) => macReason(text)
  || (/download failed|could not resolve host|couldn'?t reach|failed to connect/i.test(text)
    ? `ShipKit couldn't reach the internet. Check your Wi-Fi or network, then click ${MAC_RETRY.all} again.` : null)
  || `It didn't finish. Click ${MAC_RETRY.all} again; if it keeps happening, use Copy diagnostics in Help and send it to whoever helps you.`;

/**
 * Runs clt → homebrew → tools → shellenv → claude, skipping parts already done and
 * waiting (by polling status) for the parts the person finishes in Apple's windows.
 * deps: { status() -> items, spec(action) -> job spec, state() -> state,
 *         pollMs, maxWaitMs }; task: jobs.startTask api.
 */
export async function runMacAll({ status, spec, state, pollMs = 3000, maxWaitMs = 45 * 60_000 }, task) {
  const ok = (items, id) => items[id]?.state === 'ok';
  task.progress(0, 1, LABELS.check);
  let items = await status();
  const tools = toolIds(state());
  const total = 4 + tools.length;
  const toolsBefore = 2;
  let done = 0;
  const step = (label) => task.progress(done, total, label);
  const stopped = () => task.cancelled();

  const run = async (action, onProgress) => {
    const r = await task.exec(spec(action), { onProgress });
    if (stopped()) throw fail('Stopped.');
    return r;
  };
  const waitFor = async (id) => {
    task.waiting(WAITING[id]);
    const until = Date.now() + maxWaitMs;
    while (!ok(items, id)) {
      if (Date.now() > until) {
        task.waiting(null);
        throw fail(`Still waiting for ${id}.`, id === 'clt'
          ? 'Apple’s pop-up wasn’t finished. If you closed it, click Install everything again and choose Install in the pop-up.'
          : 'Homebrew’s installer wasn’t finished. If you closed it, click Install everything again and finish the installer window.');
      }
      await task.sleep(pollMs);
      if (stopped()) throw fail('Stopped.');
      items = await status();
    }
    task.waiting(null);
  };

  // 1. Apple developer tools
  if (!ok(items, 'clt')) {
    step(LABELS.clt);
    const r = await run('clt');
    if (r.code !== 0) throw fail('clt failed', chainReason(task.text()));
    items = await status();
    await waitFor('clt');
  }
  done = 1;

  // 2. Homebrew (Intel Macs: stop; the UI shows the one-line Terminal fallback)
  if (!ok(items, 'homebrew')) {
    if (homebrewNeedsTerminal(items)) throw fail('Homebrew needs Terminal on this Mac.', INTEL_HOMEBREW_REASON);
    step(LABELS.homebrew);
    const r = await run('homebrew');
    if (r.code === 2) throw fail('Homebrew needs Terminal on this Mac.', INTEL_HOMEBREW_REASON);
    if (r.code !== 0) throw fail('homebrew failed', chainReason(task.text()));
    items = await status();
    await waitFor('homebrew');
  }
  done = toolsBefore;

  // 3. The tools (with ios/railway per state)
  if (!tools.every((id) => ok(items, id))) {
    step('Installing the tools…');
    const r = await run('tools', (p, id) => task.progress(toolsBefore + Math.min(p.done, tools.length), total, p.label && id && id !== '-' ? `Installing ${p.label}…` : 'Installing the tools…'));
    if (r.code !== 0) throw fail('tools failed', chainReason(task.text()));
    items = await status();
  }
  done = toolsBefore + tools.length;

  // 4. Shell profile, so the tools are found in new windows
  if (!ok(items, 'shellenv')) {
    step(LABELS.shellenv);
    const r = await run('shellenv');
    if (r.code !== 0) throw fail('shellenv failed', chainReason(task.text()));
  }
  done += 1;

  // 5. Claude Code
  if (!ok(items, 'claude')) {
    step(LABELS.claude);
    const r = await run('claude');
    if (r.code !== 0) throw fail('claude failed', chainReason(task.text()));
  }
  done += 1;
  task.progress(total, total, 'All set');
  return { items: await status() };
}

