// Step 10: one button checks everything and saves Claude's memory, then shows what works
// (green), what is only waiting on someone else (calm), and what doesn't work yet (amber,
// each with its reason and "Fix this"). One main button at a time; the shell adds only Back.
import { h, para, steps, button, callout, copyButton, details, textField, checkList, externalLink, diagnosticsButton, jobPanel } from '../ui.js';
import { SERVICE_STEP, SERVICE_NAME, CLAUDE_PLAN } from '../copy.js';

const st = (view) => (view && view.state) || {};

let result;            // last finish result; undefined = not loaded yet
let loading = false;
let run = null;        // { progress, label } while running
let runError = '';
let autoRun = false;   // the checkup ShipKit started by itself on reopening (app.js)
let offline = false;   // finish.run found no internet: nothing was checked or changed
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
  offline = false;
  app = undefined; // ask again whether the Claude app is installed
  run = { label: 'Starting…' };
  ctx.rerender();
  try {
    if (!st(ctx.view).projectsDir) await ctx.patch({ projectsDir: '~/Projects' });
    let r = await ctx.call('finish.run');
    if (r && r.offline) { offline = true; run = null; ctx.rerender(); return; }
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
  // Bring the one main button into view (Fix this, Put a test page online, or Close ShipKit),
  // with the results just above it.
  setTimeout(() => {
    const main = document.querySelector('#step-body .sk-btn-primary');
    const el = main || document.getElementById('finish-results');
    if (el) el.scrollIntoView({ block: main ? 'center' : 'nearest', behavior: 'smooth' });
  }, 30);
}

const CORE = ['prereqs', 'github', 'cloudflare'];
const WAIT_NAME = { apple: 'Waiting for Apple', domain: 'Waiting for Cloudflare', emaildomain: 'Waiting for Resend' };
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
  // Since the last check: what stopped working goes first, out of "Not working yet".
  const stoppedIds = Array.isArray(result.stopped) ? result.stopped : [];
  const stopped = notYet.filter((c) => stoppedIds.includes(c.id));
  const still = notYet.filter((c) => !stoppedIds.includes(c.id));
  const fixable = [...stopped, ...still].filter((c) => SERVICE_STEP[c.id] && SERVICE_STEP[c.id] !== 'finish');
  const item = (c, label) => {
    const why = reasons(c.id);
    const canFix = fixable.includes(c);
    return h('li', null,
      h('div', { class: 'result-main' },
        h('span', null, h('span', { class: 'amber-dot', 'aria-hidden': 'true' }), ' ', h('b', null, label)),
        ...(why.length ? why.map((r) => h('span', { class: 'result-reason' }, r.text)) : c.detail ? [h('span', { class: 'result-reason' }, c.detail)] : [])),
      canFix ? button('Fix this', () => ctx.goto(SERVICE_STEP[c.id]), { kind: fixable[0] === c ? 'primary' : 'secondary' }) : null);
  };
  const nowWorking = (Array.isArray(result.nowWorking) ? result.nowWorking : []).map(norm);
  const days = trialDaysLeft(st(ctx.view));
  const returning = !!result.previousCheckedAt;
  const okItem = (text) => h('li', null, h('span', { class: 'sk-done-mark' }, '✓'), ' ', text);
  const connectedList = connected.length
    ? h('ul', { class: 'result-list connected' }, connected.map((c) => okItem(c.name)))
    : para('Nothing has passed its check yet.');
  // One green box when all is well (its title says so, the list is inside it); otherwise a
  // plain "Connected" list after what needs fixing.
  const goodTitle = notYet.length ? null
    : returning ? (nowWorking.length ? 'Everything works now.' : 'Everything still works.')
      : !waiting.length ? 'Everything you chose is connected and saved in Claude’s memory.' : null;
  // Order: what needs you first (Fix this), then waits, then what works.
  return h('div', { id: 'finish-results', class: 'stack' },
    returning ? h('div', { class: 'finish-changes stack' },
      para({ class: 'sk-hint' }, `Last checked: ${ago(result.previousCheckedAt)}.`),
      nowWorking.length ? h('ul', { class: 'result-list connected' }, nowWorking.map((c) => okItem(`${c.id === 'apple' ? 'Apple' : c.name} is ready now`))) : null,
      stopped.length ? h('ul', { class: 'result-list notyet stopped' }, stopped.map((c) => item(c, `${c.name} stopped working since last time`)))
        : notYet.length && !nowWorking.length ? para('Nothing has changed since last time.') : null,
      days === null ? null : para(days > 0 ? `Your Railway trial has ${days} day${days === 1 ? '' : 's'} left.` : 'Your Railway trial’s 30 days are up — open the Railway step to pick Free or Hobby.'))
      : null,
    notYet.length ? h('div', null,
      still.length ? h('h3', null, 'Not working yet') : null,
      still.length ? h('ul', { class: 'result-list notyet' }, still.map((c) => item(c, c.name))) : null,
      para({ class: 'sk-hint' }, still.length
        ? 'Claude’s memory lists these as “not set up yet”, so Claude won’t assume they work. Fix one, then come back and check again.'
        : `Claude’s memory lists ${stopped.map((c) => c.name).join(' and ')} as “not set up yet” for now, so Claude won’t assume it works. Fix it, then come back and check again.`),
      h('p', { class: 'sk-hint finish-help' }, 'Need a hand? ', diagnosticsButton('Copy diagnostics', { kind: 'link' }),
        ' and paste it into a message to someone who helps you with computers. It contains no passwords or keys.'))
      : null,
    waiting.length ? h('div', null,
      h('h3', null, 'Waiting on someone else'),
      h('ul', { class: 'result-list waiting' }, waiting.map((c) => h('li', null,
        h('span', null, h('b', null, (c.id === 'apple' && (st(ctx.view).apple || {}).owner === 'other' ? 'Waiting for the owner to add you to Apple' : WAIT_NAME[c.id]) || `Waiting: ${c.name}`), ` — ${c.name}`),
        ...reasons(c.id).map((r) => h('span', { class: 'result-reason' }, r.text)),
        SERVICE_STEP[c.id] ? button('Open this step', () => ctx.goto(SERVICE_STEP[c.id]), { kind: 'link' }) : null))),
      para({ class: 'sk-hint' }, 'This is normal and nothing is wrong — it doesn’t stop your setup from counting as finished. Open ShipKit again once it’s through — it checks everything again by itself.')) : null,
    goodTitle
      ? callout('success', goodTitle, returning && !waiting.length ? para('Everything you chose is connected and saved in Claude’s memory.') : null, connectedList)
      : h('div', null, h('h3', null, 'Connected'), connectedList),
    untouched ? h('div', null,
      h('h3', null, 'Your domain'),
      h('ul', { class: 'result-list untouched' }, h('li', null, h('span', null, `${untouched} — left exactly as it is ✓`))),
      para({ class: 'sk-hint' }, 'ShipKit didn’t change anything about it. Your website and email carry on as before.')) : null,
    ctx.level === 'comfortable' && Array.isArray(result.files) && result.files.length
      ? details('Files ShipKit wrote', { open: false }, checkList(result.files.map((f) => ({ status: 'ok', text: f }))))
      : null);
}

// "Put a test page online": ShipKit puts one small page on their Cloudflare account (main:
// testPage.start). The ✓ shows only for a URL main saved after a real deploy printed it.
let testJob = 'none'; // last seen state of the test-page job; a failure adds the paste-a-phrase fallback

function testPage(ctx) {
  const page = (st(ctx.view).cloudflare || {}).testPage;
  if (page && page.url) {
    return h('div', { class: 'stack' },
      para({ class: 'sk-saved' }, '✓ Your test page is online'),
      h('div', { class: 'sk-row' }, externalLink(page.url.replace(/^https:\/\//, ''), page.url), copyButton(page.url, 'Copy link')),
      para('Open the link on your phone too — copy it and send it to yourself in a message. It works anywhere.'),
      para({ class: 'sk-hint' }, 'Anyone with the link can see this page; it has nothing personal on it. You can ask Claude to remove it any time.'));
  }
  return h('div', { class: 'stack' },
    para('ShipKit can put one small page on your Cloudflare account, so you see it working before you leave. It’s free, and anyone with the link can see it — it has nothing personal on it.'),
    jobPanel({
      key: 'test-page',
      start: (opts) => ctx.call('testPage.start', opts || {}),
      labels: { start: 'Put a test page online', running: 'Putting your test page online…', done: '', failed: 'Not working yet', retry: 'Try again', unchanged: 'Nothing personal was shared.' },
      // When Cloudflare needs something set up first, opening it is the first thing to do.
      failAction: (j) => (/^https:\/\/dash\.cloudflare\.com\//.test(j.url || '') ? externalLink('Open Cloudflare', j.url, { kind: 'primary' }) : null),
      onDone: async () => { await ctx.refresh(); ctx.rerender(); },
      onUpdate: (j) => {
        if (j.state === testJob) return;
        testJob = j.state;
        if (j.state === 'failed') ctx.refresh().then(() => ctx.rerender()).catch(() => {});
      },
    }));
}

// "What to do next": the test page only once the core services work.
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
  const online = !!((st(ctx.view).cloudflare || {}).testPage || {}).url;
  return h('div', null,
    h('h3', null, 'Your test page (optional)'),
    testPage(ctx),
    h('h3', null, 'What to do next'),
    noApp ? callout('info', 'Get the Claude app first',
      para('Claude Code, which Set up your Mac installed, is the part of Claude that does the work on your Mac. The Claude app is the window where you talk to it — a separate download, and it isn’t on this Mac yet.'),
      steps([ // VERIFY against the current claude.ai/download
        h('span', null, 'Open ', externalLink('claude.ai/download', 'https://claude.ai/download'), ' and download the Claude app for Mac.'),
        'Open the downloaded file and drag Claude into your Applications folder.',
        'Open Claude from your Applications folder and sign in.',
      ]),
      para(CLAUDE_PLAN)) : null,
    // Carries on from the box's three steps, so the numbers don't start again at 1.
    steps([
      h('span', null, noApp ? 'Then open the ' : 'Open the ', h('b', null, 'Claude'), ' app and click ', h('b', null, 'Code'), '.'), // VERIFY wording vs current Claude app
      !online && testJob === 'failed' ? h('span', null, 'If your test page still isn’t online, type (or copy and paste) this and Claude will do it for you:',
        h('div', { class: 'next-step' }, h('q', null, NEXT_PHRASE), copyButton(NEXT_PHRASE, 'Copy'))) : null,
      'Describe what you want to build, in your own words. Claude already knows your accounts.',
    ].filter(Boolean), { start: noApp ? 4 : 1 }));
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
    // "Fix this" on the first thing that isn't working, else "Put a test page online" (or
    // "Open Cloudflare" if that failed), else "Close ShipKit".
    const fixFirst = result && sorted(ctx).notYet.some((c) => SERVICE_STEP[c.id] && SERVICE_STEP[c.id] !== 'finish');
    const closeIsMain = !fixFirst && !!((s.cloudflare || {}).testPage || {}).url;
    const runArea = run
      ? h('div', { class: 'sk-job', role: 'status' },
        autoRun ? para(h('b', null, `Welcome back${s.name ? `, ${s.name}` : ''} — checking that everything still works…`)) : null,
        h('div', { class: 'sk-job-status' }, h('span', { class: 'sk-spinner', 'aria-hidden': 'true' }), h('span', null, run.label)),
        run.progress && run.progress.total ? para({ class: 'sk-hint' }, `${Math.min(run.progress.done + 1, run.progress.total)} of ${run.progress.total}`) : null)
      : offline
        ? callout('attention', 'You’re not connected to the internet, so ShipKit can’t check right now',
          para('Nothing was changed. Connect to Wi-Fi, then try again.'),
          h('div', { class: 'sk-row' }, button('Try again', () => runFinish(ctx), { kind: 'primary' })))
        : h('div', { class: 'sk-row' }, button(result ? 'Check everything again and save' : 'Check everything and save', () => runFinish(ctx), { kind: result ? 'secondary' : 'primary' }));
    const closeArea = result && !run
      ? h('div', { class: 'finish-close' },
        para(fixFirst
          ? 'It’s safe to close ShipKit now — what works is saved. Open it again any time to fix the rest.'
          : 'Your setup is saved. Claude reads it every time you start something new. Open ShipKit again any time to change something.'),
        h('div', { class: 'sk-row' }, button('Close ShipKit', () => ctx.close(), { kind: closeIsMain ? 'primary' : 'secondary' })))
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

  // The checkup: app.js calls this once when ShipKit opens after setup was saved before.
  checkup(ctx) { autoRun = true; runFinish(ctx); },
};

// "3 days ago", "2 weeks ago", or a date.
function ago(iso) {
  const t = new Date(iso);
  const mins = Math.round((Date.now() - t) / 60000);
  if (isNaN(mins)) return 'not known';
  if (mins < 2) return 'a moment ago';
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return t.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

// Days left on Railway's 30-day trial, or null when they aren't on it.
function trialDaysLeft(s) {
  const rw = s.railway || {};
  const start = new Date(rw.trialStarted);
  if ((s.plans || {}).data !== 'railway' || rw.plan !== 'Trial' || isNaN(start)) return null;
  return 30 - Math.floor((Date.now() - start) / 86400e3);
}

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
