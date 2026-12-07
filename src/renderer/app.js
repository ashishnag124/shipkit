// The shell: step list, navigation and honest-status rules (HANDOFF §5, docs/API.md).
// Steps build their own bodies; only the shell marks a step done (after its check passes),
// pending ("Finish this later"), scrolls, resumes, and handles lost connections.
import { call, onConnection, isOnline } from './api.js';
import { h, configure, button, callout, checkList, para, details, diagnosticsButton, newVisit } from './ui.js';
import { GLOSSARY, GLOSSARY_ORDER, CONNECTION_LOST, UNEXPECTED, HELPER_NOTE, LATER_SAVED, formatMinutes, isOwnerPath } from './copy.js';
import welcome from './steps/welcome.js';
import plans from './steps/plans.js';
import waits from './steps/waits.js';
import mac from './steps/mac.js';
import github from './steps/github.js';
import cloudflare from './steps/cloudflare.js';
import domain from './steps/domain.js';
import railway from './steps/railway.js';
import email from './steps/email.js';
import iphone from './steps/iphone.js';
import finish from './steps/finish.js';

const STEPS = [welcome, plans, waits, mac, github, cloudflare, domain, email, railway, iphone, finish].filter(Boolean);

const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let view = null;          // last View from main
let currentId = null;     // step on screen
let result = null;        // { stepId, kind: 'checking'|'fail'|'passed'|'reason'|'error'|'finished', items, message, canLater }
let inlineReason = null;  // { stepId, message } for steps that show their own gate message next to the field
const readySeen = {};     // stepId → last ready(view) seen while that step was on screen
let banner = null;        // welcome-back text, or { later: true, text } after "Finish this later"
let navOpen = false;
let arrivedAt = 0;        // when the step on screen was opened (for not scrolling away from its heading)
const inflight = new Set(); // state.patch calls not yet finished

// ---------- helpers over the view ----------

function safe(fn, fallback) { try { return fn(); } catch (e) { console.error(e); return fallback; } }
const state = () => (view && view.state) || {};
const level = () => (state().level === 'comfortable' ? 'comfortable' : 'new');
const statusOf = (id) => (state().status || {})[id];
const isDone = (id) => statusOf(id) === 'done';
const isPending = (id) => ['pending', 'skipped'].includes(statusOf(id));
// 'recheck' = a later check failed a step that had been done. Not done; not the person's choice.
const isRecheck = (id) => statusOf(id) === 'recheck';
const applicable = () => STEPS.filter((s) => safe(() => (s.applies ? s.applies(view) : true), true));
const current = () => applicable().find((s) => s.id === currentId) || applicable()[0];
// ready(view) false = the person hasn't done the step's own action yet (e.g. not connected).
const readyOf = (step) => safe(() => (step.ready ? step.ready(view) !== false : true), true);
const waitingOf = (step) => safe(() => (step.waitingFor ? step.waitingFor(view) : null), null);

// Checks a step runs on Continue: service may be a string, an array, or a function of the view.
function servicesFor(step) {
  let s = step.service;
  if (typeof s === 'function') s = safe(() => s(view), null);
  if (!s) return [];
  return Array.isArray(s) ? s.filter(Boolean) : [s];
}

// One time estimate, used everywhere: minutes of the person's own time over applicable steps
// that aren't done. Waiting on someone else is never counted in those minutes: `wait` says it
// separately ("plus waiting on Apple, which can take days — …"), or is '' when nothing waits.
// A step they put off while it waits on someone else (Finish this later + waitingFor) counts
// nothing, and so does Save & finish once its check has run; `waitingOnly` is true when that
// leaves nothing for them to do although some steps aren't done.
export function estimate(v = view) {
  const list = STEPS.filter((s) => safe(() => (s.applies ? s.applies(v) : true), true));
  const mins = (s) => Number(safe(() => (s.minutes ? s.minutes(v) : 0), 0)) || 0;
  const total = list.reduce((a, s) => a + mins(s), 0);
  const status = (v && v.state && v.state.status) || {};
  const waits = (s) => ['pending', 'skipped'].includes(status[s.id]) && !!safe(() => (s.waitingFor ? s.waitingFor(v) : null), null);
  const checked = (s) => s.id === 'finish' && !!(v && v.jobs && v.jobs.finish && v.jobs.finish.state === 'done');
  const open = list.filter((s) => status[s.id] !== 'done');
  const left = open.filter((s) => !waits(s) && !checked(s)).reduce((a, s) => a + mins(s), 0);
  return { total, left, text: left > 0 ? formatMinutes(left) : 'nothing', waitingOnly: left === 0 && open.length > 0, wait: safe(() => waitText(v, list.map((s) => s.id)), '') };
}

// The estimate as shown: within a session it never goes up (a step's own minutes can shift
// with an answer, e.g. "No, not yet" on GitHub), unless an answer added a step — then `note`
// says which, until the next step change.
let shown = null;   // { left, ids } as last shown
let addedNote = '';
function shownEstimate() {
  const e = estimate(view);
  const ids = applicable().map((s) => s.id);
  let left = e.left;
  if (shown && left > shown.left) {
    const added = applicable().filter((s) => !shown.ids.includes(s.id)).map((s) => s.title);
    if (added.length) addedNote = `More time because you added ${added.length === 1 ? added[0] : `${added.slice(0, -1).join(', ')} and ${added[added.length - 1]}`}.`;
    else left = shown.left;
  }
  shown = { left, ids };
  return { ...e, left, text: left > 0 ? formatMinutes(left) : 'nothing', waitingOnly: left === 0 && e.waitingOnly, note: addedNote };
}

function waitText(v, ids) {
  const s = (v && v.state) || {};
  const status = s.status || {}, p = s.plans || {}, d = s.domain || {}, owner = (s.apple || {}).owner;
  const who = [];
  let weeks = false;
  if (ids.includes('iphone') && p.ios === 'now' && status.iphone !== 'done') {
    if (isOwnerPath(owner)) { who.push('the owner', 'Apple'); weeks = true; } else who.push('Apple');
  }
  const moves = d.situation === 'elsewhere-empty' || (d.situation === 'elsewhere-live' && d.dnsPlan === 'cloudflare');
  // Only while it really waits: they pressed "Check if it's switched", the registrar's own
  // nameservers were gone, and the domain isn't verified on Cloudflare yet.
  const cfWaits = !!d.nsCheckedAt && d.nsRegistrarStill !== true && !(v.verified && v.verified.domain && v.verified.domain.ok);
  if (ids.includes('domain') && moves && cfWaits && status.domain !== 'done') who.push('Cloudflare');
  if (!who.length) return '';
  const names = who.length === 1 ? who[0] : `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}`;
  const how = weeks ? 'can take a couple of weeks' : who.length === 1 && who[0] === 'Cloudflare' ? 'is usually under an hour' : 'can take days';
  return `plus waiting on ${names}, which ${how} — you can finish everything else meanwhile`;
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
  close: () => closeApp(),
  get level() { return level(); },
  // The gate message for steps with inlineReason: true (shown next to the field it is about).
  get reason() {
    const c = current();
    if (!inlineReason || !c || inlineReason.stepId !== c.id) return '';
    // Only while it still applies: once they fix it, the message goes away.
    return safe(() => c.canContinue(view), true) === inlineReason.message ? inlineReason.message : '';
  },
  estimate: () => shownEstimate(),
};

// ---------- rendering ----------

function afterViewChange() {
  configure({ level: level() });
  document.body.classList.toggle('level-new', level() === 'new');
  document.body.classList.toggle('level-comfortable', level() === 'comfortable');
  renderNav();
  renderTime();
  if (result && result.kind === 'reason') renderResult(false); // drops "One more thing" once answered
  watchReady();
}

// A "One more thing — please answer…" box only while that answer is still missing.
function reasonStillApplies(step, r) {
  const gate = safe(() => (step.canContinue ? step.canContinue(view) : true), true);
  return gate !== true && (typeof gate === 'string' ? gate : 'Please finish this step first.') === r.message;
}

// When the step on screen becomes ready (e.g. the login job finished), run its check once by
// itself. A pass shows ✓ and a Continue button; it never moves on without a click.
function watchReady() {
  const step = current();
  if (!step || !view || step.id !== currentId) return;
  const now = readyOf(step);
  const before = readySeen[step.id];
  readySeen[step.id] = now;
  if (before === undefined || before === now) return;
  if (now && servicesFor(step).length && !(result && result.stepId === step.id && result.kind === 'checking')) {
    runCheck(step, { auto: true });
    return;
  }
  if (!now && result && result.stepId === step.id && result.kind === 'passed') { result = null; renderResult(false); }
  renderActions();
}

function renderTime() {
  const e = shownEstimate();
  const cap = (t) => `${t.charAt(0).toUpperCase()}${t.slice(1)}`;
  const text = e.left > 0 ? `About ${e.text.replace(/^about /, '')} of your time left`
    : e.waitingOnly || e.wait ? 'Nothing left for you to do right now' : 'All steps checked';
  // With nothing left to do, the wait is the whole story: no "you can finish everything else".
  const wait = !e.wait ? '' : e.left > 0 ? `${cap(e.wait)}.` : `${cap(e.wait.replace(/^plus /, '').replace(/ — you can finish everything else meanwhile$/, ''))}.`;
  for (const id of ['time-left', 'time-left-side']) {
    const el = $(id);
    if (el) el.replaceChildren(h('span', { class: 'time-main' }, text), wait ? h('span', { class: 'time-wait' }, wait) : '', e.note && e.left > 0 ? h('span', { class: 'time-note' }, e.note) : '');
  }
}

function renderNav() {
  const list = applicable();
  const cur = current();
  const idx = Math.max(0, list.indexOf(cur));
  const offline = !isOnline();
  $('step-list').replaceChildren(...list.map((s, i) => {
    const st = isDone(s.id) ? 'done' : isPending(s.id) || isRecheck(s.id) ? 'pending' : '';
    const label = st === 'done' ? 'done' : isRecheck(s.id) ? 'needs checking again' : st === 'pending' ? 'not finished yet' : '';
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
  const later = typeof banner === 'object';
  host.replaceChildren(h('div', { class: ['welcome-back', later && 'later-saved'], role: 'status' },
    h('span', null, later ? banner.text : banner),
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
  if (readySeen[step.id] === undefined) readySeen[step.id] = readyOf(step);
  document.body.dataset.step = step.id;
  document.body.classList.toggle('step-shows-time', !!step.showsTime);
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

  if (scroll === 'top' || scroll === 'heading') arrivedAt = Date.now();
  if (scroll === 'top') {
    window.scrollTo(0, 0);
    $('step-heading').focus({ preventScroll: true });
  } else if (scroll === 'heading') {
    // A new step: the top of the page, so the step heading is never under the sticky bar.
    window.scrollTo(0, 0);
    $('step-heading').focus({ preventScroll: true });
  } else {
    window.scrollTo(0, y);
    if (focusId) { const el = document.getElementById(focusId); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); }
  }
  if (ctx.reason) {
    const bad = $('step-body').querySelector('[aria-invalid="true"]');
    if (bad) { bad.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' }); bad.focus({ preventScroll: true }); }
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
  const mine = result && result.stepId === step.id ? result : null;
  let right = null;
  if (step.ownActions || (mine && (mine.kind === 'fail' || (mine.kind === 'error' && mine.retry)))) {
    // The step (or the amber panel) holds the one main button: nothing here.
  } else if (mine && mine.kind === 'passed') {
    right = h('button', { type: 'button', class: 'sk-btn sk-btn-primary sk-btn-big', id: 'continue-btn', disabled: offline, onclick: () => goNext(step) }, 'Continue →');
  } else if (!readyOf(step) && !(mine && mine.kind === 'checking')) {
    // Not done yet: the step's own button (Connect / Install everything) is the only big one.
    right = step.later === false ? null : laterLink();
  } else {
    right = h('button', {
      type: 'button', class: 'sk-btn sk-btn-primary sk-btn-big', id: 'continue-btn', disabled: offline || (mine && mine.kind === 'checking'),
      onclick: () => onContinue(),
    }, last ? 'Finish' : continueLabel(step));
  }
  $('step-actions').replaceChildren(back, h('div', { class: 'sk-row' }, right));
}

// The Continue button runs the step's check silently when there is one (a pass just moves on),
// so it is plain "Continue →" unless the step asks for other words (continueLabel).
function continueLabel(step) {
  const own = safe(() => (typeof step.continueLabel === 'function' ? step.continueLabel(view) : step.continueLabel), null);
  return own || 'Continue →';
}

// "✓ GitHub is connected" / "✓ Welcome is done"; a step may give its own line (doneText).
function passedTitle(step) {
  const own = safe(() => (typeof step.doneText === 'function' ? step.doneText(view) : step.doneText), null);
  return `✓ ${own || `${step.title} is ${step.doneWord || 'done'}`}`;
}

function laterLink(primary = false) {
  return h('button', {
    type: 'button', class: primary ? 'sk-btn sk-btn-primary' : 'sk-btn sk-btn-link', id: primary ? null : 'later-link', disabled: !isOnline(),
    onclick: () => finishLater(),
  }, 'Finish this later');
}

// A failing item that is only waiting on someone else (Apple, Cloudflare…), as marked by main.
const isWaitItem = (i) => i && (i.waiting === true || i.wait === true || i.status === 'wait');
const hasWaitField = (items) => items.some((i) => i && ('waiting' in i || 'wait' in i || i.status === 'wait'));

function renderResult(scrollTo) {
  const host = $('step-result');
  const step = current();
  if (result && result.stepId === step.id && result.kind === 'reason' && !reasonStillApplies(step, result)) {
    result = null;
    renderActions();
  }
  if (!result || result.stepId !== step.id) { host.replaceChildren(); return; }
  const r = result;
  const again = (primary = true) => h('button', { type: 'button', class: `sk-btn ${primary ? 'sk-btn-primary' : 'sk-btn-secondary'}`, id: 'check-again-btn', disabled: !isOnline(), onclick: () => runCheck(step) }, 'Check again');
  let node;
  if (r.kind === 'checking') {
    node = h('div', { class: 'result result-checking', role: 'status' },
      h('span', { class: 'sk-spinner', 'aria-hidden': 'true' }), ' Checking that it really works… this can take up to a minute.');
  } else if (r.kind === 'passed') {
    node = h('div', { class: 'result result-ok', role: 'status' },
      h('h3', { class: 'result-title' }, passedTitle(step)),
      r.items && r.items.length && r.items.length <= 3 ? checkList(r.items) : null);
  } else if (r.kind === 'fail') {
    // Don't send them to the step they are on: drop " in the iPhone step" on iPhone apps, etc.
    const here = new RegExp(` in the (${[step.title, step.title.split(' ')[0]].map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}) step\\b`, 'i');
    const items = (r.items || []).map((i) => (i && typeof i.text === 'string' ? { ...i, text: i.text.replace(here, '') } : i));
    // Main flags every real wait on the item itself; no flags means nothing is only waiting.
    const waitText = hasWaitField(items) && items.every(isWaitItem) ? (waitingOf(step) || 'someone else, not you') : null;
    node = h('div', { class: 'result result-fail', role: 'alert' },
      h('h3', { class: 'result-title' }, h('span', { class: 'amber-dot', 'aria-hidden': 'true' }), 'Not working yet'),
      items.length ? checkList(items) : para('The check didn’t pass, but it didn’t say why.'),
      waitText ? para(`This is waiting for ${waitText}. Waiting is normal here — click Finish this later and carry on. ShipKit checks again when you come back.`) : null,
      waitText
        ? h('div', { class: 'sk-row' }, laterLink(true), again(false))
        : h('div', { class: 'sk-row' }, again(true), laterLink()));
  } else if (r.kind === 'reason') {
    node = h('div', { class: 'result result-fail', role: 'alert' },
      h('h3', { class: 'result-title' }, h('span', { class: 'amber-dot', 'aria-hidden': 'true' }), r.title || 'One more thing'),
      para(r.message),
      r.canLater ? h('div', { class: 'sk-row' }, laterLink()) : null);
  } else if (r.kind === 'error') {
    node = h('div', { class: 'result result-fail', role: 'alert' },
      h('h3', { class: 'result-title' }, h('span', { class: 'amber-dot', 'aria-hidden': 'true' }), UNEXPECTED),
      para(r.message),
      h('div', { class: 'sk-row' }, r.retry ? again(true) : null, r.canLater ? laterLink() : null),
      details('Details for a helper', { open: false }, para({ class: 'sk-hint' }, HELPER_NOTE), h('div', { class: 'sk-row' }, diagnosticsButton())));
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
  if (id !== currentId) { result = null; inlineReason = null; banner = null; addedNote = ''; renderBanner(); delete readySeen[id]; newVisit(); }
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
    const message = typeof gate === 'string' ? gate : 'Please finish this step first.';
    if (step.inlineReason) {
      inlineReason = { stepId: step.id, message };
      result = null;
      renderStep('keep');
      return;
    }
    result = { stepId: step.id, kind: 'reason', message, canLater: services.length > 0 };
    renderResult(true);
    return;
  }
  inlineReason = null;
  if (services.length) {
    if (!(await runCheck(step))) return;
  } else {
    if (!(await markDone(step))) return;
  }
  goNext(step);
}

// Runs the step's real check(s). Pass → ✓ saved; fail → the amber panel. Returns true on a pass.
// auto: started by watchReady — a pass shows ✓ with a Continue button instead of moving on.
async function runCheck(step, { auto = false } = {}) {
  if (auto) {
    const gate = safe(() => (step.canContinue ? step.canContinue(view) : true), true);
    if (gate !== true) { renderActions(); return false; }
  }
  const services = servicesFor(step);
  // A check that starts by itself just after the step opened stays where it is on the page,
  // so the step heading isn't scrolled away.
  const quiet = auto && Date.now() - arrivedAt < 2500;
  result = { stepId: step.id, kind: 'checking' };
  renderResult(!quiet); renderActions();
  let bad = [], ok = true, items = [];
  try {
    for (const service of services) {
      const r = await call('check.run', { service });
      items = items.concat((r && r.items) || []);
      if (!r || !r.ok) { ok = false; bad = bad.concat(((r && r.items) || []).filter((i) => i.status !== 'ok' && i.status !== 'skip')); }
    }
    await refresh(); // main may have flipped status after this check; the sidebar follows it
  } catch (err) {
    if (err && err.connection) { result = null; renderResult(false); renderActions(); return false; }
    result = { stepId: step.id, kind: 'error', message: plain(err), retry: true, canLater: true };
    renderResult(true); renderActions();
    return false;
  }
  if (step.id !== currentId) return false; // they moved on meanwhile
  if (!ok) {
    result = { stepId: step.id, kind: 'fail', items: bad };
    renderResult(true); renderActions();
    return false;
  }
  if (!(await markDone(step))) return false;
  if (auto) {
    result = { stepId: step.id, kind: 'passed', items: items.filter((i) => i.status === 'ok') };
    renderResult(!quiet); renderActions();
    const btn = $('continue-btn');
    if (btn && !$('step-body').contains(document.activeElement)) btn.focus({ preventScroll: true });
  }
  return true;
}

async function markDone(step) {
  const waiting = safe(() => (step.pending ? step.pending(view) : null), null);
  try { await patch({ status: { [step.id]: waiting ? 'pending' : 'done' } }); } catch (err) { showError(err); return false; }
  return true;
}

function goNext(step) {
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
  banner = { later: true, text: LATER_SAVED };
  renderBanner();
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
  if (isRecheck(step.id)) return `Welcome back${name} — ${step.title} stopped working since last time. Let’s check it again.`;
  if (isPending(step.id)) {
    const what = waitingOf(step);
    if (what) return `Welcome back${name} — last time you were waiting for ${what}. Let’s see if it’s ready.`;
    return `Welcome back${name} — last time you chose to finish “${step.title}” later. Let’s pick it up here.`;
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
  // Saved at least once before ("Check everything and save" finished): open on Save & finish
  // and check everything again by itself, once per app open. Mid-setup: resume as usual.
  const checkup = (state().status || {}).memory === 'done';
  const target = checkup ? finish : resumeTarget();
  currentId = target.id;
  banner = checkup ? null : welcomeBack(target);
  renderBanner();
  renderStep('top');
  document.body.classList.add('ready');
  if (checkup) finish.checkup(ctx);

  // Keep the step list, time and connection status fresh. Step bodies are not re-rendered
  // here (that would disturb typing); steps that show live data poll for themselves.
  setInterval(async () => { try { await refresh(); } catch { /* banner handles it */ } }, 5000);
}

start();
