// Step 4: a self-refreshing checklist of what this Mac needs, one button per row.
import { h, para, steps, callout, code, jobPanel, details, term } from '../ui.js';
import { GLOSSARY } from '../copy.js';

const st = (view) => (view && view.state) || {};
const REFRESH_MS = 4000;

// Tool ids as mac_setup.sh status reports them (with the names the API doc uses as aliases).
const TOOL_NAMES = {
  git: 'git', gh: 'GitHub tool', node: 'Node.js', python3: 'Python 3', uv: 'uv (for Python)', jq: 'jq',
  wrangler: 'Cloudflare tool', watchman: 'watchman', pod: 'CocoaPods', eas: 'Expo tool', railway: 'Railway tool',
};
const ALIAS = { python3: 'python', pod: 'cocoapods' };

function wantedTools(s) {
  const p = s.plans || {};
  const t = ['git', 'gh', 'node', 'python3', 'uv', 'jq', 'wrangler'];
  if (p.ios === 'now') { t.push('watchman', 'pod'); if (p.iosPath !== 'native') t.push('eas'); }
  if (p.data === 'railway') t.push('railway');
  return t;
}

const BREW_INTEL = '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"';

let last = null;       // last mac.status result
let lastError = '';

function item(items, id) {
  return (items && (items[id] || items[ALIAS[id]])) || null;
}
const isOk = (it) => !!it && it.state === 'ok';

function row(id, title, ok, explain, action) {
  return h('li', { class: `mac-row ${ok ? 'is-ok' : 'is-missing'}`, 'data-row': id },
    h('span', { class: 'sk-check-mark', 'aria-hidden': 'true' }, ok ? '✓' : ''),
    h('span', { class: 'mac-row-title' }, title, h('span', { class: 'sk-visually-hidden' }, ok ? ' — ready' : ' — not installed yet')),
    h('div', { class: 'mac-row-body' }, explain, ok ? null : action));
}

function buildList(ctx, status) {
  const s = st(ctx.view);
  const items = (status && status.items) || {};
  const jobs = { ...((ctx.view && ctx.view.jobs) || {}), ...((status && status.jobs) || {}) };
  const intel = ctx.view && (ctx.view.arch === 'x64' || ctx.view.arch === 'x86_64');
  const refresh = () => poll(ctx, true, gen);
  const isNew = ctx.level === 'new';

  const clt = isOk(item(items, 'clt'));
  const brew = isOk(item(items, 'homebrew'));
  const tools = wantedTools(s);
  const toolsOk = tools.every((t) => isOk(item(items, t)));
  const claudeIt = item(items, 'claude');
  const claudeOk = isOk(claudeIt);
  const shellIt = item(items, 'shellenv');
  const shellOk = isOk(shellIt) || (!shellIt && jobs['mac-shellenv'] && jobs['mac-shellenv'].state === 'done');

  const rows = [];

  rows.push(row('clt', 'Apple’s developer tools', clt,
    para('Free tools from Apple that everything else needs.'),
    jobPanel({
      key: 'mac-clt', start: () => ctx.call('mac.start', { action: 'clt' }), onDone: refresh,
      labels: {
        start: 'Install Apple’s developer tools',
        running: 'Asking Apple…',
        done: 'Apple’s window should be open: click Install, then Agree. It takes 5–15 minutes. This row turns green by itself when it’s finished.',
      },
    })));

  let brewAction;
  if (intel) {
    brewAction = h('div', null,
      callout('info', 'This Mac needs one line typed in Terminal',
        para('On this kind of Mac (one with an Intel chip), Homebrew can only be installed from ', term(...GLOSSARY.terminal),
          '. It’s the official command from brew.sh, and it’s the only time ShipKit asks you to use Terminal.')),
      steps([
        'Open Terminal: press ⌘ and Space together, type Terminal, and press Return.',
        h('span', null, 'Click Copy below, click in the Terminal window, press ⌘V, then Return.', code(BREW_INTEL)),
        'When it asks for a password, type your Mac login password. Nothing appears while you type — that’s normal. Press Return.',
        'When it says “Press RETURN/ENTER to continue”, press Return. It then works for several minutes.',
        'When it’s finished, close Terminal. This row turns green by itself.',
      ]));
  } else {
    brewAction = jobPanel({
      key: 'mac-homebrew', start: () => ctx.call('mac.start', { action: 'homebrew' }), onDone: refresh, disabled: !clt,
      labels: {
        start: 'Install Homebrew',
        running: 'Downloading Homebrew’s official installer…',
        done: 'Apple’s installer is open: click Continue → Agree → Install, then type your Mac password. This row turns green by itself when it’s finished.',
      },
    });
  }
  rows.push(row('homebrew', 'Homebrew', brew,
    h('div', null,
      para(term(...GLOSSARY.homebrew), ' lets ShipKit install the other tools without asking for your password each time.'),
      !clt && !intel ? para({ class: 'sk-hint' }, 'Do Apple’s developer tools first — this button turns on when they’re ready.') : null),
    brewAction));

  rows.push(row('tools', 'Developer tools', toolsOk,
    h('div', null,
      para('The helpers Claude uses to talk to GitHub, Cloudflare and the others.'),
      h('ul', { class: 'mac-tools', 'aria-label': 'Tools' }, tools.map((t) => {
        const ok = isOk(item(items, t));
        return h('li', { class: ok ? 'ok' : '' }, `${ok ? '✓ ' : ''}${TOOL_NAMES[t]}`);
      })),
      !brew ? para({ class: 'sk-hint' }, 'Install Homebrew first — this button turns on when it’s ready.') : null),
    jobPanel({
      key: 'mac-tools', start: () => ctx.call('mac.start', { action: 'tools' }), onDone: refresh, disabled: !brew,
      labels: { start: 'Install all', running: 'Installing — this takes a few minutes. No password needed.', done: 'Installed.' },
    })));

  rows.push(row('claude', 'Claude Code', claudeOk,
    para(claudeIt ? 'The version of Claude that builds apps on your Mac.' : 'The version of Claude that builds apps on your Mac. ShipKit hasn’t checked for it yet.'),
    jobPanel({
      key: 'mac-claude', start: () => ctx.call('mac.start', { action: 'claude' }), onDone: refresh,
      labels: { start: 'Install Claude Code', running: 'Installing Claude Code…', done: 'Installed.' },
    })));

  rows.push(row('shellenv', 'Terminal settings', shellOk,
    para(isNew
      ? 'Adds two lines to a small settings file so new Terminal windows — and Claude — can find these tools.'
      : 'Adds ~/.local/bin and Homebrew’s shellenv line to ~/.zprofile (only once; safe to repeat).'),
    jobPanel({
      key: 'mac-shellenv', start: () => ctx.call('mac.start', { action: 'shellenv' }), onDone: refresh, disabled: !brew && !intel,
      labels: { start: 'Set it up', running: 'Updating…', done: 'Done.' },
    })));

  const ready = [clt, brew, toolsOk, claudeOk, shellOk].filter(Boolean).length;
  return { node: h('ul', { class: 'mac-list' }, rows), ready, total: 5 };
}

let timer = null;
let busy = false;
let gen = 0; // one refresh loop at a time: a newer render retires older loops
async function poll(ctx, now, mine = gen) {
  if (mine !== gen) return;
  clearTimeout(timer);
  const host = document.getElementById('mac-checklist');
  if (!host) return; // step left the screen
  if (!now) {
    timer = setTimeout(() => poll(ctx, true, mine), REFRESH_MS);
    return;
  }
  if (busy) return; // the request in flight reschedules the loop
  busy = true;
  try {
    const r = await ctx.call('mac.status').finally(() => { busy = false; });
    if (mine !== gen) { last = r; poll(ctx, true, gen); return; }
    lastError = '';
    const sig = JSON.stringify([r && r.items, r && r.jobs && Object.fromEntries(Object.entries(r.jobs).map(([k, j]) => [k, j && j.state]))]);
    const prevSig = last ? JSON.stringify([last.items, last.jobs && Object.fromEntries(Object.entries(last.jobs).map(([k, j]) => [k, j && j.state]))]) : null;
    last = r;
    if (sig !== prevSig) draw(ctx);
  } catch (err) {
    if (!err.connection) { lastError = err.message; draw(ctx); }
  }
  if (mine === gen && document.getElementById('mac-checklist')) timer = setTimeout(() => poll(ctx, true, mine), REFRESH_MS);
}

function draw(ctx) {
  const host = document.getElementById('mac-checklist');
  if (!host) return;
  if (!last) { host.replaceChildren(para({ class: 'mac-refresh' }, 'Looking at what’s installed…')); return; }
  const built = buildList(ctx, last);
  host.replaceChildren(
    para({ class: 'mac-refresh', role: 'status' }, `${built.ready} of ${built.total} ready. This list updates by itself every few seconds.`),
    built.node,
    lastError ? callout('pending', 'ShipKit couldn’t look just now', para(lastError)) : '');
}

export default {
  id: 'mac',
  title: 'Set up your Mac',
  applies() { return true; },
  service: 'prereqs',
  minutes() { return 10; },

  render(ctx) {
    const host = h('div', { id: 'mac-checklist', 'aria-live': 'polite' });
    // Draw what we know at once, then keep it fresh.
    const mine = ++gen;
    queueMicrotask(() => { draw(ctx); poll(ctx, true, mine); });
    return h('div', null,
      para({ class: 'lede' }, 'A few free tools let Claude do the technical work for you. Click each button in order — each one turns green when it’s done. You can wait here or carry on; they keep installing in the background.'),
      ctx.level === 'new' ? callout('info', 'Pop-ups from Apple are expected',
        para('Some buttons open Apple’s own installer windows. They’re safe — click Install or Continue, and type your Mac password if asked.')) : null,
      host,
      details('Having trouble?',
        para('If a row stays grey long after its installer finished, quit ShipKit and open it again — it checks everything from scratch.'),
        para('If an Apple window never appeared, look for it behind other windows, or in the Dock.')),
    );
  },
};
