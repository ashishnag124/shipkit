// Step 4: one "Install everything" button (mac.start { action: 'all' }, job mac-all) and a
// self-refreshing checklist of what this Mac needs, in the order the installer does it.
// Rows have no buttons of their own unless that part failed ("Retry this part").
import { h, para, steps, callout, code, jobPanel, details, helperDetails, term } from '../ui.js';
import { GLOSSARY } from '../copy.js';

const st = (view) => (view && view.state) || {};
const REFRESH_MS = 4000;
const FAST_MS = 1500; // while installing, so the rows keep up with the progress line

// Tool ids as mac_setup.sh status reports them (with the names the API doc uses as aliases).
const TOOL_NAMES = {
  git: 'git', gh: 'GitHub tool', node: 'Node.js', python3: 'Python 3', uv: 'uv (for Python)', jq: 'jq',
  wrangler: 'Cloudflare tool', watchman: 'watchman', pod: 'CocoaPods', eas: 'Expo tool', railway: 'Railway tool',
};
const ALIAS = { python3: 'python', pod: 'cocoapods' };
// Progress labels from main ("Installing Python…") → status ids.
const LABEL_ID = {
  git: 'git', 'github tool': 'gh', 'node.js': 'node', python: 'python3', uv: 'uv', jq: 'jq', 'cloudflare tool': 'wrangler',
  watchman: 'watchman', cocoapods: 'pod', 'expo tool': 'eas', 'railway tool': 'railway',
  // raw package names, in case main passes them through
  gh: 'gh', node: 'node', python3: 'python3', wrangler: 'wrangler', pod: 'pod', 'eas-cli': 'eas', eas: 'eas', railway: 'railway',
};
const labelId = (label) => LABEL_ID[String(label || '').replace(/^Installing\s+/i, '').replace(/…$|\.\.\.$/, '').trim().toLowerCase()] || null;

function wantedTools(s) {
  const p = s.plans || {};
  const t = ['git', 'gh', 'node', 'python3', 'uv', 'jq', 'wrangler'];
  if (p.ios === 'now') { t.push('watchman', 'pod'); if (p.iosPath !== 'native') t.push('eas'); }
  if (p.data === 'railway') t.push('railway');
  return t;
}

// An install that stopped may have put some tools on the Mac already, so the failure box
// says that instead of "nothing was changed".
const MAC_FAIL = {
  unchanged: 'Your website and email weren’t touched. Anything already installed stays installed, and trying again carries on from there.',
};

const BREW_INTEL = '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"';

let last = null;       // last mac.status result
let lastError = '';
let allJob = null;     // last JobView of mac-all seen by the panel
let toolsSeen = new Set(); // tools the progress line has moved past (installed, even before status shows it)
let lastToolLabel = null;

function item(items, id) {
  return (items && (items[id] || items[ALIAS[id]])) || null;
}
const isOk = (it) => !!it && it.state === 'ok';

// The parts, in the order "Install everything" does them.
function parts(s, status) {
  const items = (status && status.items) || {};
  const jobs = (status && status.jobs) || {};
  const tools = wantedTools(s);
  const toolOk = (t) => isOk(item(items, t));
  const shellIt = item(items, 'shellenv');
  const brewOk = isOk(item(items, 'homebrew'));
  const toolsOk = tools.every(toolOk);
  return [
    { id: 'clt', ok: isOk(item(items, 'clt')) },
    { id: 'homebrew', ok: brewOk },
    { id: 'tools', ok: toolsOk },
    // Follows mac.status; never shown ready before Homebrew and the tools are in.
    { id: 'shellenv', ok: brewOk && toolsOk && (isOk(shellIt) || (!shellIt && !!jobs['mac-shellenv'] && jobs['mac-shellenv'].state === 'done')), after: !toolsOk },
    { id: 'claude', ok: isOk(item(items, 'claude')) },
  ];
}
const allReady = (view) => !!last && parts(st(view), last).every((p) => p.ok);
const needsTerminal = (ctx, status) => {
  if (status && typeof status.homebrewNeedsTerminal === 'boolean') return status.homebrewNeedsTerminal;
  const intel = ctx.view && (ctx.view.arch === 'x64' || ctx.view.arch === 'x86_64');
  return intel && !isOk(item(status && status.items, 'homebrew'));
};

const ROW = {
  clt: { title: 'Apple’s developer tools', explain: () => para('Free tools from Apple that everything else needs.'), action: 'clt', retry: 'Install Apple’s developer tools' },
  homebrew: { title: 'Homebrew', explain: () => para('A free, widely used installer. ShipKit uses it to put the other tools on your Mac.'), action: 'homebrew', retry: 'Install Homebrew' },
  tools: { title: 'Developer tools', explain: () => para('The helpers Claude uses to talk to GitHub, Cloudflare and the others.'), action: 'tools', retry: 'Install the tools' },
  shellenv: { title: 'Finishing touches', explain: () => para('Makes the new tools easy for Claude to find.'),
    helper: () => helperDetails({ key: 'mac-shellenv' },
      para('What this does: adds ~/.local/bin and Homebrew’s shellenv line to ~/.zprofile (only once; safe to repeat).')),
    action: 'shellenv', retry: 'Set it up' },
  claude: { title: 'Claude Code', explain: () => para('The version of Claude that builds apps on your Mac.'), action: 'claude', retry: 'Install Claude Code' },
};

function buildList(ctx, status) {
  const s = st(ctx.view);
  const items = (status && status.items) || {};
  const list = parts(s, status);
  const running = allJob && allJob.state === 'running';
  const failed = allJob && allJob.state === 'failed';
  const firstMissing = list.find((p) => !p.ok);
  const refresh = () => poll(ctx, true, gen);
  const intelBrew = needsTerminal(ctx, status);

  const rows = list.map((p) => {
    const r = ROW[p.id];
    const isCurrent = !p.ok && firstMissing === p;
    const now = running && isCurrent;
    const attention = failed && isCurrent;
    const body = [r.explain(ctx.level === 'new')];
    if (p.after && !p.ok) body.push(para({ class: 'sk-hint' }, 'Waits until the tools above are in.'));
    if (r.helper) body.push(r.helper());

    if (p.id === 'tools') {
      const tools = wantedTools(s);
      body.push(h('ul', { class: 'mac-tools', 'aria-label': 'Tools' }, tools.map((t) => {
        const ok = isOk(item(items, t)) || toolsSeen.has(t);
        const busy = now && !ok && labelId(lastToolLabel) === t;
        return h('li', { class: ok ? 'ok' : busy ? 'busy' : '' }, `${ok ? '✓ ' : ''}${TOOL_NAMES[t]}`);
      })));
    }
    if (p.id === 'homebrew' && !p.ok && intelBrew) body.push(intelSteps());
    if (now) body.push(para({ class: 'mac-now' }, (allJob.waitingOn ? 'Your turn — see “Waiting for you” above.' : 'Working on this now…')));
    if (attention && !(p.id === 'homebrew' && intelBrew)) {
      body.push(jobPanel({
        key: `mac-${r.action}`, start: () => ctx.call('mac.start', { action: r.action }), onDone: refresh, small: true,
        labels: { start: 'Retry this part', running: 'Trying again…', done: 'Done.', failed: 'That part still didn’t work.', retry: 'Retry this part', ...MAC_FAIL },
      }));
    }

    const state = p.ok ? 'is-ok' : now ? 'is-now' : attention ? 'is-attention' : 'is-missing';
    const said = p.ok ? ' — ready' : now ? ' — installing now' : attention ? ' — didn’t finish' : ' — not installed yet';
    return h('li', { class: `mac-row ${state}`, 'data-row': p.id },
      h('span', { class: 'sk-check-mark', 'aria-hidden': 'true' }, p.ok ? '✓' : attention ? '!' : ''),
      h('span', { class: 'mac-row-title' }, r.title, h('span', { class: 'sk-visually-hidden' }, said)),
      h('div', { class: 'mac-row-body' }, ...body));
  });

  return { node: h('ul', { class: 'mac-list' }, rows), ready: list.filter((p) => p.ok).length, total: list.length };
}

function intelSteps() {
  return h('div', null,
    callout('info', 'This Mac needs one line typed in Terminal',
      para('On this kind of Mac (one with an Intel chip), Homebrew can only be installed from ', term(...GLOSSARY.terminal),
        '. It’s the official command from brew.sh, and it’s the only time ShipKit asks you to use Terminal.')),
    steps([
      'Open Terminal: hold the Command key (⌘) and press Space, type Terminal, and press Return.',
      h('span', null, 'Click Copy below, click in the Terminal window, hold the Command key and press V to paste, then press Return.', code(BREW_INTEL)),
      'When it asks for a password, type the password you use to unlock this Mac. Nothing appears while you type — that’s normal. Press Return.',
      'When it says “Press RETURN/ENTER to continue”, press Return. It then works for several minutes.',
      'When it’s finished, close Terminal. This row turns green by itself; then click Install everything again.',
    ]));
}

let timer = null;
let busy = false;
let gen = 0; // one refresh loop at a time: a newer render retires older loops
async function poll(ctx, now, mine = gen) {
  if (mine !== gen) return;
  clearTimeout(timer);
  const host = document.getElementById('mac-checklist');
  if (!host) return; // step left the screen
  const every = allJob && allJob.state === 'running' ? FAST_MS : REFRESH_MS;
  if (!now) {
    timer = setTimeout(() => poll(ctx, true, mine), every);
    return;
  }
  if (busy) return; // the request in flight reschedules the loop
  busy = true;
  try {
    const r = await ctx.call('mac.status').finally(() => { busy = false; });
    if (mine !== gen) { last = r; poll(ctx, true, gen); return; }
    lastError = '';
    const sigOf = (x) => JSON.stringify([x && x.items, x && x.homebrewNeedsTerminal, x && x.jobs && Object.fromEntries(Object.entries(x.jobs).map(([k, j]) => [k, j && j.state]))]);
    const changed = !last || sigOf(r) !== sigOf(last);
    const wasReady = allReady(ctx.view);
    last = r;
    if (changed) draw(ctx);
    // Tell the shell straight away when everything is in, so it can run the check.
    if (!wasReady && allReady(ctx.view)) ctx.refresh().catch(() => {});
  } catch (err) {
    if (!err.connection) { lastError = err.message; draw(ctx); }
  }
  if (mine === gen && document.getElementById('mac-checklist')) {
    timer = setTimeout(() => poll(ctx, true, mine), allJob && allJob.state === 'running' ? FAST_MS : REFRESH_MS);
  }
}

function draw(ctx) {
  const host = document.getElementById('mac-checklist');
  if (!host) return;
  if (!last) { host.replaceChildren(para({ class: 'mac-refresh' }, 'Looking at what’s installed…')); return; }
  const built = buildList(ctx, last);
  const running = allJob && allJob.state === 'running';
  host.replaceChildren(
    running ? '' : para({ class: 'mac-refresh', role: 'status' }, `${built.ready} of ${built.total} ready. This list updates by itself.`),
    built.node,
    lastError ? callout('pending', 'ShipKit couldn’t look just now', para(lastError)) : '');
  drawButton(ctx);
}

// The one big button. Hidden once everything is in.
let panel = null;
let expect = null;
function drawButton(ctx) {
  const host = document.getElementById('mac-action');
  if (!host) return;
  const running = allJob && allJob.state === 'running';
  if (allReady(ctx.view) && !running) {
    panel = null;
    host.replaceChildren(callout('success', 'Everything this Mac needs is installed.'));
    return;
  }
  if (!panel || !host.contains(panel)) {
    panel = jobPanel({
      key: 'mac-all',
      start: () => ctx.call('mac.start', { action: 'all' }),
      onDone: () => poll(ctx, true, gen),
      onUpdate: (job) => onJob(ctx, job),
      labels: {
        start: 'Install everything',
        running: 'Installing — you can watch the list below.',
        done: 'Installed.',
        failed: 'The install stopped before it finished',
        retry: 'Install everything',
        // The chain's own count (clt, Homebrew, each tool, …) isn't the rows or the tool names
        // on screen, so the line says only what is happening now; the rows show the rest.
        count: false,
        ...MAC_FAIL,
      },
    });
    panel.classList.add('mac-all');
    expect = whatYoullSee();
    host.replaceChildren(expect, panel);
  }
  // Before Apple's pop-up appears, say what to click in it.
  expect.hidden = !last || !!(allJob && allJob.state && allJob.state !== 'none');
}

function onJob(ctx, job) {
  const before = allJob && allJob.state;
  const beforeWait = allJob && allJob.waitingOn;
  const prevId = labelId(lastToolLabel);
  allJob = job;
  const p = job && job.progress;
  const id = p && labelId(p.label);
  if (id && prevId && prevId !== id) toolsSeen.add(prevId);
  if (id) lastToolLabel = p.label;
  if (job && job.state !== 'running') { toolsSeen = new Set(); lastToolLabel = null; }
  if (before !== (job && job.state) || (id && id !== prevId) || beforeWait !== (job && job.waitingOn)) {
    // Keep the rows in step with the progress line.
    if (last) draw(ctx); else drawButton(ctx);
    if (before !== (job && job.state)) poll(ctx, true, gen);
  }
}

function whatYoullSee() {
  return h('div', { class: 'mac-expect' },
    h('strong', null, 'What you’ll see'),
    steps([
      h('span', null, 'A small Apple window opens. Click ', h('b', null, 'Install'), ' — not “Get Xcode” — then Agree. (5–15 minutes.)'),
      h('span', null, 'Then Apple’s installer opens for Homebrew. Click ', h('b', null, 'Continue → Agree → Install'), ', and type the password you use to unlock this Mac if asked.'),
      'After that it carries on by itself — no more passwords. Each row below turns green when it’s done.',
    ]));
}

export default {
  id: 'mac',
  title: 'Set up your Mac',
  applies() { return true; },
  service: 'prereqs',
  minutes() { return 10; },
  later: false, // the next steps need these tools: no "Finish this later" while installing
  doneText: 'Your Mac is set up',
  ready(view) { return allReady(view); },

  render(ctx) {
    const host = h('div', { id: 'mac-checklist', 'aria-live': 'polite' });
    const action = h('div', { id: 'mac-action' });
    panel = null; expect = null;
    // Draw what we know at once, then keep it fresh.
    const mine = ++gen;
    queueMicrotask(() => { draw(ctx); drawButton(ctx); poll(ctx, true, mine); });
    return h('div', null,
      para({ class: 'lede' }, 'A few free tools let Claude do the technical work for you. The next steps need them, so ShipKit installs them all now — one button, and it tells you when it needs you.'),
      action,
      host,
      details('Having trouble?',
        para('If a row stays grey long after its installer finished, quit ShipKit and open it again — it checks everything from scratch.'),
        para('If an Apple window never appeared, look for it behind other windows, or in the Dock.')),
    );
  },
};
