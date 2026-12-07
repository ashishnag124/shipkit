// Step 10: one button checks everything and saves Claude's memory, then shows what works
// (green), what is only waiting on someone else (calm), and what doesn't work yet (amber,
// each with its reason and "Fix this"). One main button at a time; the shell adds only Back.
import { h, para, steps, button, callout, copyButton, details, textField, checkList, externalLink, diagnosticsButton } from '../ui.js';
import { SERVICE_STEP, SERVICE_NAME, CLAUDE_PLAN } from '../copy.js';

const st = (view) => (view && view.state) || {};

let result;            // last finish result; undefined = not loaded yet
let loading = false;
let run = null;        // { progress, label } while running
let runError = '';
let allowNote = '';
let app;               // claude.appStatus → { app, cli }; undefined = not asked yet, null = couldn't tell

async function loadApp(ctx) {
  if (app !== undefined) return;
  app = null;
  try { app = (await ctx.call('claude.appStatus')) || null; } catch { app = null; }
  ctx.rerender();
}

function norm(x) {
  if (typeof x === 'string') return { id: x, name: SERVICE_NAME[x] || x };
  const id = x.service || x.id || '';
  return { id, name: SERVICE_NAME[id] || x.label || x.text || id, detail: x.text && SERVICE_NAME[id] ? x.text : '' };
}

async function load(ctx) {
  if (loading || result !== undefined) return;
  loading = true;
  try { result = (await ctx.call('finish.result')) || null; } catch { result = null; }
  loading = false;
  ctx.rerender();
}

async function runFinish(ctx) {
  runError = '';
  app = undefined; // ask again whether the Claude app is installed
  run = { label: 'Starting…' };
  ctx.rerender();
  try {
    if (!st(ctx.view).projectsDir) await ctx.patch({ projectsDir: '~/Projects' });
    let r = await ctx.call('finish.run');
    // finish.run may answer with a job to follow, or with the result itself.
    while (r && r.state === 'running') {
      run = { label: r.progress && r.progress.label ? `Checking ${r.progress.label}…` : 'Checking…', progress: r.progress };
      ctx.rerender();
      await new Promise((res) => setTimeout(res, 1200));
      r = await ctx.call('job.get', { key: r.key || 'finish' });
    }
    if (r && r.state === 'failed') throw new Error('The final check stopped before it finished.');
    result = (r && Array.isArray(r.connected)) ? r : await ctx.call('finish.result');
    // Saved. This step gets its ✓ only when nothing is under "Not working yet" (things only
    // waiting on someone else are fine). Services that failed stay amber on their own steps
    // (main marks them), so re-read the view for the sidebar.
    // A step whose every check just passed gets its ✓ too (the honest rule: a real pass).
    if (result) {
      const wasDone = (st(ctx.view).status || {}).finish === 'done';
      const status = { finish: sorted(ctx).notYet.length ? (wasDone ? 'recheck' : null) : 'done' };
      const ok = new Set(result.connected || []);
      const checked = [...ok, ...(result.notYet || [])].map((x) => (typeof x === 'string' ? x : x.service || x.id));
      for (const step of new Set(checked.map((svc) => SERVICE_STEP[svc]).filter((x) => x && x !== 'finish'))) {
        if (checked.filter((svc) => SERVICE_STEP[svc] === step).every((svc) => ok.has(svc))) status[step] = 'done';
      }
      await ctx.patch({ status });
    }
    await ctx.refresh();
  } catch (err) {
    if (err && err.connection) { run = null; return; }
    runError = (err && err.message) || 'The final check stopped before it finished.';
  }
  run = null;
  ctx.rerender();
  setTimeout(() => {
    const el = document.getElementById('finish-results');
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, 30);
}

const CORE = ['prereqs', 'github', 'cloudflare'];
const WAIT_NAME = { apple: 'Waiting for Apple', domain: 'Waiting for Cloudflare' };
const NEXT_PHRASE = 'Setup’s done — put a test page online for me.';

// Reason lines for a service from finish.result.details[service].items (what isn't working).
function reasons(id) {
  const d = result && result.details && result.details[id];
  return d && Array.isArray(d.items) ? d.items.filter((i) => i.status !== 'ok' && i.status !== 'skip') : [];
}

// What the result says, sorted: connected / untouched domain / waiting / not working.
function sorted(ctx) {
  const s = st(ctx.view);
  const d = s.domain || {};
  // Before main sends untouchedDomain: the "don't touch it" path is never shown as "Connected".
  const untouched = 'untouchedDomain' in result ? result.untouchedDomain || null
    : (d.dnsPlan === 'keep' && d.situation === 'elsewhere-live' && (result.connected || []).includes('domain') ? d.name || null : null);
  const waiting = new Set(Array.isArray(result.waiting) ? result.waiting : []);
  const connected = (result.connected || []).map(norm).filter((c) => !(untouched && c.id === 'domain'));
  const all = (result.notYet || []).map(norm);
  return { connected, untouched, waiting: all.filter((c) => waiting.has(c.id)), notYet: all.filter((c) => !waiting.has(c.id)) };
}

function results(ctx) {
  if (!result) return null;
  const { connected, untouched, waiting, notYet } = sorted(ctx);
  const fixable = notYet.filter((c) => SERVICE_STEP[c.id] && SERVICE_STEP[c.id] !== 'finish');
  return h('div', { id: 'finish-results' },
    h('h3', null, 'Connected'),
    connected.length
      ? h('ul', { class: 'result-list connected' }, connected.map((c) => h('li', null, h('span', null, '✓ ', c.name))))
      : para('Nothing has passed its check yet.'),
    untouched ? h('div', null,
      h('h3', null, 'Your domain'),
      h('ul', { class: 'result-list untouched' }, h('li', null, h('span', null, `${untouched} — left exactly as it is ✓`))),
      para({ class: 'sk-hint' }, 'ShipKit didn’t change anything about it. Your website and email carry on as before.')) : null,
    waiting.length ? h('div', null,
      h('h3', null, 'Waiting on someone else'),
      h('ul', { class: 'result-list waiting' }, waiting.map((c) => h('li', null,
        h('span', null, h('b', null, (c.id === 'apple' && (st(ctx.view).apple || {}).owner === 'other' ? 'Waiting for the owner to add you to Apple' : WAIT_NAME[c.id]) || `Waiting: ${c.name}`), ` — ${c.name}`),
        ...reasons(c.id).map((r) => h('span', { class: 'result-reason' }, r.text)),
        SERVICE_STEP[c.id] ? button('Open this step', () => ctx.goto(SERVICE_STEP[c.id]), { kind: 'link' }) : null))),
      para({ class: 'sk-hint' }, 'This is normal and nothing is wrong — it doesn’t stop your setup from counting as finished. Open ShipKit again once it’s through, and click Check everything again and save.')) : null,
    notYet.length ? h('div', null,
      h('h3', null, 'Not working yet'),
      h('ul', { class: 'result-list notyet' }, notYet.map((c) => {
        const why = reasons(c.id);
        const canFix = fixable.includes(c);
        return h('li', null,
          h('div', { class: 'result-main' },
            h('span', null, h('span', { class: 'amber-dot', 'aria-hidden': 'true' }), ' ', h('b', null, c.name)),
            ...(why.length ? why.map((r) => h('span', { class: 'result-reason' }, r.text)) : c.detail ? [h('span', { class: 'result-reason' }, c.detail)] : [])),
          canFix ? button('Fix this', () => ctx.goto(SERVICE_STEP[c.id]), { kind: fixable[0] === c ? 'primary' : 'secondary' }) : null);
      })),
      para({ class: 'sk-hint' }, 'Claude’s memory lists these as “not set up yet”, so Claude won’t assume they work. Fix one, then come back and check again.'),
      h('p', { class: 'sk-hint finish-help' }, 'Need a hand? ', diagnosticsButton('Copy diagnostics', { kind: 'link' }),
        ' and paste it into a message to someone who helps you with computers. It contains no passwords or keys.'))
      : null,
    !notYet.length && !waiting.length ? callout('success', 'Everything you chose is connected and saved in Claude’s memory.') : null,
    ctx.level === 'comfortable' && Array.isArray(result.files) && result.files.length
      ? details('Files ShipKit wrote', { open: false }, checkList(result.files.map((f) => ({ status: 'ok', text: f }))))
      : null);
}

// "What to do next": the test deploy only once the core services work.
function nextSteps(ctx) {
  const { connected } = sorted(ctx);
  const ok = new Set(connected.map((c) => c.id));
  const missing = CORE.find((id) => !ok.has(id));
  if (missing) {
    const name = SERVICE_NAME[missing] || missing;
    return h('div', null,
      h('h3', null, 'What to do next'),
      para(`Finish ${name} first, then come back here and click “Check everything again and save”. Claude needs ${missing === 'prereqs' ? 'these tools' : name} for its first test.`));
  }
  loadApp(ctx);
  // Only once ShipKit knows the Claude app is missing; if it couldn't tell, the plain step stays.
  const noApp = app && app.app === false;
  return h('div', null,
    h('h3', null, 'What to do next'),
    noApp ? callout('info', 'Get the Claude app first',
      para('Claude Code, which Set up your Mac installed, is the part of Claude that does the work on your Mac. The Claude app is the window where you talk to it — a separate download, and it isn’t on this Mac yet.'),
      steps([ // VERIFY against the current claude.ai/download
        h('span', null, 'Open ', externalLink('claude.ai/download', 'https://claude.ai/download'), ' and download the Claude app for Mac.'),
        'Open the downloaded file and drag Claude into your Applications folder.',
        'Open Claude from your Applications folder and sign in.',
      ]),
      para(CLAUDE_PLAN)) : null,
    steps([
      h('span', null, noApp ? 'Then open the ' : 'Open the ', h('b', null, 'Claude'), ' app and click ', h('b', null, 'Code'), '.'), // VERIFY wording vs current Claude app
      h('span', null, 'Type (or copy and paste) this:',
        h('div', { class: 'next-step' }, h('q', null, NEXT_PHRASE), copyButton(NEXT_PHRASE, 'Copy'))),
      'Claude makes a tiny test page and puts it online, so you can open it on your phone.',
      'After that, just describe what you want to build. Claude already knows your accounts.',
    ]));
}

export default {
  id: 'finish',
  title: 'Save & finish',
  applies() { return true; },
  service: null,
  minutes() { return 5; },

  render(ctx) {
    const s = st(ctx.view);
    const p = s.plans || {};
    const tools = Array.isArray(p.tools) ? p.tools : [];
    if (result === undefined) load(ctx);
    const isNew = ctx.level === 'new';
    const permDone = (s.status || {}).permissions === 'done';

    // One main button at a time: "Check everything and save" until there is a result; then
    // "Fix this" on the first thing that isn't working, or "Close ShipKit" if nothing is.
    const fixFirst = result && sorted(ctx).notYet.some((c) => SERVICE_STEP[c.id] && SERVICE_STEP[c.id] !== 'finish');
    const runArea = run
      ? h('div', { class: 'sk-job', role: 'status' },
        h('div', { class: 'sk-job-status' }, h('span', { class: 'sk-spinner', 'aria-hidden': 'true' }), h('span', null, run.label)),
        run.progress && run.progress.total ? para({ class: 'sk-hint' }, `${Math.min(run.progress.done + 1, run.progress.total)} of ${run.progress.total}`) : null)
      : h('div', { class: 'sk-row' }, button(result ? 'Check everything again and save' : 'Check everything and save', () => runFinish(ctx), { kind: result ? 'secondary' : 'primary' }));
    const closeArea = result && !run
      ? h('div', { class: 'finish-close' },
        para(fixFirst
          ? 'It’s safe to close ShipKit now — what works is saved. Open it again any time to fix the rest.'
          : 'Your setup is saved. Claude reads it every time you start something new. Open ShipKit again any time to change something.'),
        h('div', { class: 'sk-row' }, button('Close ShipKit', () => ctx.close(), { kind: fixFirst ? 'secondary' : 'primary' })))
      : null;

    const projects = isNew
      ? h('div', null,
        para(`New projects go in a folder called ${folderName(s.projectsDir)} in your home folder. ShipKit creates it when you save.`),
        details('Use a different folder', { open: false }, projectField(ctx, s)))
      : projectField(ctx, s);

    const otherTools = [];
    if (tools.includes('cursor') || tools.includes('codex') || tools.includes('claude-app')) {
      otherTools.push(h('h3', null, 'Your other AI apps'),
        tools.includes('codex') ? para('Codex reads the same summary automatically — nothing to do.') : null,
        tools.includes('cursor') ? para('Cursor: copy the summary, then in Cursor open Settings → Rules and paste it into your user rules.') : null, // VERIFY Cursor menu path
        tools.includes('claude-app') ? para('The Claude chat app: copy the summary, then paste it into your profile preferences in the Claude app’s Settings.') : null, // VERIFY menu path
        h('div', { class: 'sk-row' }, copyButton(async () => ((await ctx.call('profile.get')) || {}).text || '', 'Copy my setup summary')));
    }

    return h('div', null,
      para({ class: 'lede' }, 'This checks each account one last time, then writes a short summary into Claude’s memory on this Mac — which accounts work and how you like to work — so every new project starts ready. Passwords and keys are not included, only where they’re kept.'),
      h('h3', null, 'Where your projects go'),
      projects,
      h('h3', null, 'Check and save'),
      runArea,
      runError ? callout('attention', 'That didn’t finish', para(runError)) : null,
      results(ctx),

      result ? nextSteps(ctx) : null,
      ...otherTools,

      details('More options', { key: 'finish-more' },
        h('h4', null, 'Fewer “Allow this?” questions'),
        para('Lets Claude run its read-only health checks without asking each time. You can leave this off.'),
        permDone
          ? para({ class: 'sk-saved' }, '✓ Done — Claude can run those checks without asking.')
          : h('div', { class: 'sk-row' }, button('Let Claude run the checks without asking', async () => {
            const r = await ctx.call('claude.allowChecks');
            await ctx.patch({ status: { permissions: 'done' } });
            allowNote = !isNew && r && Array.isArray(r.added) ? `Added ${r.added.length} rule${r.added.length === 1 ? '' : 's'} (a backup was saved first).` : '';
            ctx.rerender();
          }, { kind: 'secondary' })),
        allowNote ? para({ class: 'sk-hint' }, allowNote) : null),

      closeArea,
    );
  },

  ownActions: true, // the buttons above are the only main ones; the shell shows just Back

};

function folderName(dir) {
  const d = String(dir || '~/Projects').replace(/\/+$/, '');
  return d.split('/').pop() || 'Projects';
}

function projectField(ctx, s) {
  return textField({
    name: 'projectsDir', label: 'Projects folder', value: s.projectsDir || '~/Projects', placeholder: '~/Projects',
    hint: 'A folder inside your home folder. “~” means your home folder.',
    onchange: async (v) => { await ctx.patch({ projectsDir: v || '~/Projects' }); ctx.rerender(); },
  });
}
