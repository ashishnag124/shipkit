// Step 10: one button checks everything and saves Claude's memory, then shows what works
// (green) and what doesn't yet (amber, with "Fix this"). Optional extras below.
import { h, para, steps, button, callout, copyButton, details, textField, checkList } from '../ui.js';
import { SERVICE_STEP, SERVICE_NAME } from '../copy.js';

const st = (view) => (view && view.state) || {};

let result;            // last finish result; undefined = not loaded yet
let loading = false;
let run = null;        // { progress, label } while running
let runError = '';
let allowNote = '';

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

function results(ctx) {
  if (!result) return null;
  const connected = (result.connected || []).map(norm);
  const notYet = (result.notYet || []).map(norm);
  return h('div', { id: 'finish-results' },
    h('h3', null, 'Connected'),
    connected.length
      ? h('ul', { class: 'result-list connected' }, connected.map((c) => h('li', null, h('span', null, '✓ ', c.name))))
      : para('Nothing has passed its check yet.'),
    notYet.length ? h('div', null,
      h('h3', null, 'Not working yet'),
      h('ul', { class: 'result-list notyet' }, notYet.map((c) => h('li', null,
        h('span', null, h('span', { class: 'amber-dot', 'aria-hidden': 'true' }), ' ', c.name, c.detail ? ` — ${c.detail}` : ''),
        SERVICE_STEP[c.id] && SERVICE_STEP[c.id] !== 'finish'
          ? button('Fix this', () => ctx.goto(SERVICE_STEP[c.id]), { kind: 'secondary' })
          : null))),
      para({ class: 'sk-hint' }, 'Claude’s memory lists these as “not set up yet”, so Claude won’t assume they work. Fix one, then come back and check again.'))
      : callout('success', 'Everything you chose is connected and saved in Claude’s memory.'),
    ctx.level === 'comfortable' && Array.isArray(result.files) && result.files.length
      ? details('Files ShipKit wrote', { open: false }, checkList(result.files.map((f) => ({ status: 'ok', text: f }))))
      : null);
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

    const runArea = run
      ? h('div', { class: 'sk-job', role: 'status' },
        h('div', { class: 'sk-job-status' }, h('span', { class: 'sk-spinner', 'aria-hidden': 'true' }), h('span', null, run.label)),
        run.progress && run.progress.total ? para({ class: 'sk-hint' }, `${Math.min(run.progress.done + 1, run.progress.total)} of ${run.progress.total}`) : null)
      : h('div', { class: 'sk-row' }, button(result ? 'Check everything again and save' : 'Check everything and save', () => runFinish(ctx), { kind: result ? 'secondary' : 'primary' }));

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
      runError ? callout('pending', 'That didn’t finish', para(runError)) : null,
      results(ctx),

      result ? h('div', null,
        h('h3', null, 'What to do next'),
        steps([
          h('span', null, 'Open the ', h('b', null, 'Claude'), ' app (not Terminal) and start a new Claude Code session.'), // VERIFY wording vs current Claude app
          h('span', null, 'Type: ', h('span', { class: 'next-step' }, h('q', null, 'Setup’s done — do the test deploy.'))),
          'Claude makes a tiny test page and puts it online, so you can open it on your phone.',
          'After that, just describe what you want to build. Claude already knows your accounts.',
        ])) : null,

      h('h3', null, 'Fewer “Allow this?” questions (optional)'),
      para('Claude asks before running commands. You can let it run the read-only “is everything still connected?” checks without asking. These checks can’t change anything.'),
      permDone
        ? para({ class: 'sk-saved' }, '✓ Done — Claude can run those checks without asking.')
        : h('div', { class: 'sk-row' }, button('Let Claude run the checks without asking', async () => {
          const r = await ctx.call('claude.allowChecks');
          await ctx.patch({ status: { permissions: 'done' } });
          allowNote = !isNew && r && Array.isArray(r.added) ? `Added ${r.added.length} rule${r.added.length === 1 ? '' : 's'} (a backup was saved first).` : '';
          ctx.rerender();
        }, { kind: 'secondary' })),
      allowNote ? para({ class: 'sk-hint' }, allowNote) : null,

      ...otherTools,
    );
  },

  canContinue() {
    return result ? true : 'Click “Check everything and save” first.';
  },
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
