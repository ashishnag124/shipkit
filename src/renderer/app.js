// The shell: step list, navigation and honest-status rules (HANDOFF §5, docs/API.md).
// Steps build their own bodies; only the shell marks a step done (after its check passes),
// pending ("Finish this later"), scrolls, resumes, and handles lost connections.
import { call, onConnection, isOnline } from './api.js';
import { h, configure, button, callout, checkList, para, diagnosticsButton } from './ui.js';
import { GLOSSARY, GLOSSARY_ORDER, CONNECTION_LOST, UNEXPECTED, HELPER_NOTE, formatMinutes } from './copy.js';
import welcome from './steps/welcome.js';
import plans from './steps/plans.js';
import waits from './steps/waits.js';
import mac from './steps/mac.js';
import github from './steps/github.js';
import cloudflare from './steps/cloudflare.js';
import domain from './steps/domain.js';
import railway from './steps/railway.js';
import iphone from './steps/iphone.js';
import finish from './steps/finish.js';

const STEPS = [welcome, plans, waits, mac, github, cloudflare, domain, railway, iphone, finish].filter(Boolean);

const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let view = null;          // last View from main
let currentId = null;     // step on screen
let result = null;        // { stepId, kind: 'checking'|'fail'|'reason'|'error'|'finished', items, message, canLater }
let banner = null;        // welcome-back text
let navOpen = false;
const inflight = new Set(); // state.patch calls not yet finished

// ---------- helpers over the view ----------

function safe(fn, fallback) { try { return fn(); } catch (e) { console.error(e); return fallback; } }
const state = () => (view && view.state) || {};
const level = () => (state().level === 'comfortable' ? 'comfortable' : 'new');
const statusOf = (id) => (state().status || {})[id];
const isDone = (id) => statusOf(id) === 'done';
const isPending = (id) => ['pending', 'skipped'].includes(statusOf(id));
const applicable = () => STEPS.filter((s) => safe(() => (s.applies ? s.applies(view) : true), true));
const current = () => applicable().find((s) => s.id === currentId) || applicable()[0];

// Checks a step runs on Continue: service may be a string, an array, or a function of the view.
function servicesFor(step) {
  let s = step.service;
  if (typeof s === 'function') s = safe(() => s(view), null);
  if (!s) return [];
  return Array.isArray(s) ? s.filter(Boolean) : [s];
}

// One time estimate, used everywhere: minutes over applicable steps that aren't done.
export function estimate(v = view) {
  const list = STEPS.filter((s) => safe(() => (s.applies ? s.applies(v) : true), true));
  const mins = (s) => Number(safe(() => (s.minutes ? s.minutes(v) : 0), 0)) || 0;
  const total = list.reduce((a, s) => a + mins(s), 0);
  const left = list.filter((s) => (((v && v.state && v.state.status) || {})[s.id]) !== 'done').reduce((a, s) => a + mins(s), 0);
  return { total, left, text: left > 0 ? formatMinutes(left) : 'nothing' };
}

// ---------- calls ----------

function guardedCall(name, args) { return call(name, args); }

async function patch(p) {
  const pr = call('state.patch', { patch: p });
  inflight.add(pr);
  try {
    const v = await pr;
    if (v && v.state) view = v;
    afterViewChange();
    return view;
  } finally { inflight.delete(pr); }
}
async function refresh() {
  const v = await call('view.get');
  if (v && v.state) view = v;
  afterViewChange();
  return view;
}

const ctx = {
  get view() { return view; },
  call: guardedCall,
  patch,
  refresh,
  rerender: () => renderStep('keep'),
  goto: (id) => go(id),
  get level() { return level(); },
  estimate: () => estimate(),
};

// ---------- rendering ----------

function afterViewChange() {
  configure({ level: level() });
  document.body.classList.toggle('level-new', level() === 'new');
  document.body.classList.toggle('level-comfortable', level() === 'comfortable');
  renderNav();
  renderTime();
}

function renderTime() {
  const e = estimate();
  const text = e.left > 0 ? `About ${e.text.replace(/^about /, '')} of clicking left` : 'All steps checked';
  for (const id of ['time-left', 'time-left-side']) { const el = $(id); if (el) el.textContent = text; }
}

function renderNav() {
  const list = applicable();
  const cur = current();
  const idx = Math.max(0, list.indexOf(cur));
  const offline = !isOnline();
  $('step-list').replaceChildren(...list.map((s, i) => {
    const st = isDone(s.id) ? 'done' : isPending(s.id) ? 'pending' : '';
    const label = st === 'done' ? 'done' : st === 'pending' ? 'not finished yet' : '';
    return h('li', null, h('button', {
      type: 'button', class: ['nav-item', s.id === cur.id && 'is-current'],
      'aria-current': s.id === cur.id ? 'step' : null, disabled: offline,
      onclick: () => go(s.id),
    },
    h('span', { class: `nav-dot ${st}`, 'aria-hidden': 'true' }, st === 'done' ? '✓' : ''),
    h('span', { class: 'nav-title' }, `${i + 1}. ${s.title}`),
    label ? h('span', { class: 'sk-visually-hidden' }, ` (${label})`) : null));
  }));
  const toggle = $('nav-toggle');
  toggle.replaceChildren(
    h('span', { class: 'nav-toggle-text' }, `Step ${idx + 1} of ${list.length} · ${cur.title}`),
    h('span', { class: 'nav-toggle-caret', 'aria-hidden': 'true' }, navOpen ? '▴' : '▾'));
  toggle.setAttribute('aria-expanded', String(navOpen));
  toggle.disabled = offline;
  document.body.classList.toggle('nav-open', navOpen);
}

function renderBanner() {
  const host = $('banner');
  if (!banner) { host.replaceChildren(); return; }
  host.replaceChildren(h('div', { class: 'welcome-back', role: 'status' },
    h('span', null, banner),
    button('Dismiss', () => { banner = null; renderBanner(); }, { kind: 'link' })));
}

function renderStep(scroll) {
  const step = current();
  if (!step) return;
  currentId = step.id;
  const list = applicable();
  const idx = list.indexOf(step);
  const y = window.scrollY;
  const focusId = document.activeElement && document.activeElement.id;

  configure({ level: level(), call: guardedCall, onError: showError });
  $('step-meta').textContent = `Step ${idx + 1} of ${list.length}`;
  $('step-heading').textContent = step.title;

  let body;
  try { body = step.render(ctx); } catch (err) {
    console.error(err);
    body = h('div', null, callout('warning', UNEXPECTED, para(plain(err))), diagnosticsButton());
  }
  $('step-body').replaceChildren(body || '');
  renderResult(false);
  renderActions();
  renderNav();
  renderTime();

  if (scroll === 'top') {
    window.scrollTo(0, 0);
    $('step-heading').focus({ preventScroll: true });
  } else if (scroll === 'heading') {
    const head = $('step-heading');
    window.scrollTo(0, 0);
    head.scrollIntoView({ block: 'start' });
    head.focus({ preventScroll: true });
  } else {
    window.scrollTo(0, y);
    if (focusId) { const el = document.getElementById(focusId); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); }
  }
}

function renderActions() {
  const step = current();
  const list = applicable();
  const idx = list.indexOf(step);
  const offline = !isOnline();
  const last = idx === list.length - 1;
  const back = idx > 0
    ? h('button', { type: 'button', class: 'sk-btn sk-btn-secondary', disabled: offline, onclick: () => go(list[idx - 1].id) }, '← Back')
    : h('span');
  const cont = h('button', {
    type: 'button', class: 'sk-btn sk-btn-primary sk-btn-big', id: 'continue-btn', disabled: offline || (result && result.kind === 'checking'),
    onclick: () => onContinue(),
  }, last ? 'Finish' : servicesFor(step).length ? 'Check it & continue →' : 'Continue →');
  $('step-actions').replaceChildren(back, h('div', { class: 'sk-row' }, cont));
}

function renderResult(scrollTo) {
  const host = $('step-result');
  const step = current();
  if (!result || result.stepId !== step.id) { host.replaceChildren(); return; }
  const r = result;
  const later = () => h('button', { type: 'button', class: 'sk-btn sk-btn-secondary', disabled: !isOnline(), onclick: () => finishLater() }, 'Finish this later');
  const again = () => h('button', { type: 'button', class: 'sk-btn sk-btn-primary', disabled: !isOnline(), onclick: () => onContinue() }, 'Try again');
  let node;
  if (r.kind === 'checking') {
    node = h('div', { class: 'result result-checking', role: 'status' },
      h('span', { class: 'sk-spinner', 'aria-hidden': 'true' }), ' Checking that it really works… this can take up to a minute.');
  } else if (r.kind === 'fail') {
    node = h('div', { class: 'result result-fail', role: 'alert' },
      h('h3', { class: 'result-title' }, h('span', { class: 'amber-dot', 'aria-hidden': 'true' }), 'Not working yet'),
      r.items && r.items.length ? checkList(r.items) : para('The check didn’t pass, but it didn’t say why.'),
      para({ class: 'sk-hint' }, 'Fix what’s listed above, then try again. Or come back to it later — ShipKit will remind you.'),
      h('div', { class: 'sk-row' }, again(), later()));
  } else if (r.kind === 'reason') {
    node = h('div', { class: 'result result-fail', role: 'alert' },
      h('h3', { class: 'result-title' }, h('span', { class: 'amber-dot', 'aria-hidden': 'true' }), r.title || 'One more thing'),
      para(r.message),
      r.canLater ? h('div', { class: 'sk-row' }, later()) : null);
  } else if (r.kind === 'error') {
    node = h('div', { class: 'result result-fail', role: 'alert' },
      h('h3', { class: 'result-title' }, h('span', { class: 'amber-dot', 'aria-hidden': 'true' }), UNEXPECTED),
      para(r.message),
      para({ class: 'sk-hint' }, HELPER_NOTE),
      h('div', { class: 'sk-row' }, r.retry ? again() : null, diagnosticsButton(), r.canLater ? later() : null));
  } else if (r.kind === 'finished') {
    node = h('div', { class: 'result result-ok', role: 'status' },
      h('h3', { class: 'result-title' }, '✓ You’re all set'),
      para(r.message),
      h('div', { class: 'sk-row' }, h('button', { type: 'button', class: 'sk-btn sk-btn-primary', onclick: () => closeApp() }, 'Close ShipKit')));
  }
  host.replaceChildren(node || '');
  if (scrollTo && node) node.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
}

function plain(err) { return (err && err.message) || String(err || 'Unknown problem'); }

function showError(err) {
  console.error(err);
  if (!err || err.connection) return; // the lost-connection banner covers it
  const step = current();
  result = { stepId: step.id, kind: 'error', message: plain(err), canLater: servicesFor(step).length > 0 };
  renderResult(true);
}

// ---------- navigation ----------

function go(id) {
  if (!isOnline()) return;
  const list = applicable();
  if (!list.find((s) => s.id === id)) return;
  if (id !== currentId) { result = null; banner = null; renderBanner(); }
  currentId = id;
  navOpen = false;
  renderStep('heading');
}

function nextAfter(id) {
  const list = applicable();
  const i = list.findIndex((s) => s.id === id);
  return list[i + 1] ? list[i + 1].id : null;
}

async function settle() {
  // Let a field that was being typed in send its value before we judge the step.
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  await new Promise((r) => setTimeout(r, 0));
  while (inflight.size) await Promise.allSettled([...inflight]);
}

async function onContinue() {
  if (!isOnline()) return;
  const step = current();
  await settle();
  const gate = safe(() => (step.canContinue ? step.canContinue(view) : true), true);
  const services = servicesFor(step);
  if (gate !== true) {
    result = { stepId: step.id, kind: 'reason', message: typeof gate === 'string' ? gate : 'Please finish this step first.', canLater: services.length > 0 };
    renderResult(true);
    return;
  }
  if (services.length) {
    result = { stepId: step.id, kind: 'checking' };
    renderResult(true); renderActions();
    let bad = [], ok = true;
    try {
      for (const service of services) {
        const r = await call('check.run', { service });
        if (!r || !r.ok) { ok = false; bad = bad.concat(((r && r.items) || []).filter((i) => i.status === 'bad')); }
      }
      await refresh();
    } catch (err) {
      if (err && err.connection) { result = null; renderResult(false); renderActions(); return; }
      result = { stepId: step.id, kind: 'error', message: plain(err), retry: true, canLater: true };
      renderResult(true); renderActions();
      return;
    }
    if (!ok) {
      result = { stepId: step.id, kind: 'fail', items: bad };
      renderResult(true); renderActions();
      return;
    }
  }
  const waiting = safe(() => (step.pending ? step.pending(view) : null), null);
  try { await patch({ status: { [step.id]: waiting ? 'pending' : 'done' } }); } catch (err) { showError(err); return; }
  const next = nextAfter(step.id);
  if (next) { result = null; go(next); return; }
  result = { stepId: step.id, kind: 'finished', message: 'Your setup is saved. Claude will read it every time you start something new. You can close ShipKit now, and open it again any time to change something.' };
  renderStep('keep');
  renderResult(true);
}

async function finishLater() {
  const step = current();
  try { await patch({ status: { [step.id]: 'pending' } }); } catch (err) { showError(err); return; }
  result = null;
  const next = nextAfter(step.id);
  if (next) go(next); else renderStep('keep');
}

function closeApp() {
  window.close();
  // In a browser tab (dev mode) close() may be refused.
  setTimeout(() => { if (!window.closed) $('step-result').append(para({ class: 'sk-hint' }, 'You can close this window now.')); }, 300);
}

// ---------- resume ----------

function resumeTarget() {
  const list = applicable();
  return list.find((s) => !isDone(s.id)) || list[list.length - 1];
}

function welcomeBack(step) {
  const st = state().status || {};
  const returning = applicable().some((s) => st[s.id]);
  if (!returning || step.id === 'welcome') return null;
  const name = state().name ? `, ${state().name}` : '';
  if (isPending(step.id)) {
    const what = safe(() => (step.waitingFor ? step.waitingFor(view) : null), null) || `“${step.title}”`;
    return `Welcome back${name} — last time you were waiting for ${what}. Let’s see if it’s ready.`;
  }
  return `Welcome back${name} — let’s pick up where you left off: ${step.title}.`;
}

// ---------- connection ----------

let retryTimer = null;
function setConnectionUi(online) {
  const b = $('conn-banner');
  b.hidden = online;
  if (!online) b.replaceChildren(h('strong', null, 'Connection lost. '), CONNECTION_LOST);
  document.body.classList.toggle('offline', !online);
  if (view) { renderNav(); renderActions(); if (result) renderResult(false); }
  if (!online && !retryTimer) {
    retryTimer = setInterval(async () => {
      try { await refresh(); } catch { /* still offline */ }
    }, 2500);
  }
  if (online && retryTimer) { clearInterval(retryTimer); retryTimer = null; }
}

// ---------- help ----------

function setupHelp() {
  const dlg = $('help-dialog');
  const open = () => {
    configure({ level: level() });
    $('help-body').replaceChildren(
      para('Everything saves as you go. You can close ShipKit at any time and it will open where you left off.'),
      para(HELPER_NOTE),
      h('div', { class: 'sk-row' }, diagnosticsButton()),
      h('h3', null, 'Words you’ll see'),
      h('ul', { class: 'glossary' }, GLOSSARY_ORDER.map((k) => h('li', null, h('b', null, GLOSSARY[k][0]), h('span', { class: 'glossary-def' }, ` — ${GLOSSARY[k][1]}.`)))));
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  };
  for (const id of ['help-btn', 'help-btn-side']) { const b = $(id); if (b) b.addEventListener('click', open); }
  $('help-close').addEventListener('click', () => dlg.close());
}

// ---------- start ----------

async function start() {
  configure({ call: guardedCall, onError: showError, level: 'new' });
  onConnection(setConnectionUi);
  setupHelp();
  $('nav-toggle').addEventListener('click', () => { navOpen = !navOpen; renderNav(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && navOpen) { navOpen = false; renderNav(); $('nav-toggle').focus(); } });
  window.addEventListener('unhandledrejection', (e) => { showError(e.reason); });

  let v = null;
  while (!v) {
    try { v = await call('view.get'); } catch (err) {
      if (!err.connection) { $('step-body').replaceChildren(callout('warning', UNEXPECTED, para(plain(err))), diagnosticsButton()); return; }
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
  view = v;
  if (view.platform && view.platform !== 'darwin') {
    document.body.classList.add('not-mac');
    $('step-heading').textContent = 'ShipKit needs a Mac';
    $('step-body').replaceChildren(para('ShipKit sets up a Mac to build websites and iPhone apps with Claude. iPhone apps can only be made on a Mac, so ShipKit works only on macOS.'));
    return;
  }
  afterViewChange();
  const target = resumeTarget();
  currentId = target.id;
  banner = welcomeBack(target);
  renderBanner();
  renderStep('top');
  document.body.classList.add('ready');

  // Keep the step list, time and connection status fresh. Step bodies are not re-rendered
  // here (that would disturb typing); steps that show live data poll for themselves.
  setInterval(async () => { try { await refresh(); } catch { /* banner handles it */ } }, 5000);
}

start();
