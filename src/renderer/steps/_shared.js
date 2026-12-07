// Helpers shared by the account steps (github, cloudflare, domain, railway, iphone).
// Built only on the documented ui.js helpers (docs/API.md); nothing here marks a
// step done — the shell owns Continue and the ✓ status.
import * as UI from '../ui.js';

const { h, steps, details, button, code, callout, checkList, para, choice } = UI;

export const st = (view) => (view && view.state) || {};
export const isVerified = (view, svc) => !!(view && view.verified && view.verified[svc] && view.verified[svc].ok);

// "Click **Skip** now" → a span with <b>Skip</b>. Text nodes only, never innerHTML.
export function rich(text) {
  const parts = String(text).split('**');
  return h('span', null, ...parts.map((p, i) => (i % 2 ? h('b', null, p) : p)));
}

// Numbered lists that keep counting across one screen: const n = counter(); n.list([...]).
export function counter(start = 1) {
  let next = start;
  return {
    list(items) {
      const el = steps(items.map((x) => (typeof x === 'string' ? rich(x) : x)), { start: next });
      next += items.length;
      return el;
    },
    get next() { return next; },
  };
}

// A titled block inside a step. `done` shows a quiet ✓ next to the title.
export function part(title, done, ...children) {
  return h('section', { class: `sk-part${done ? ' sk-part-done' : ''}` },
    h('h3', { class: 'sk-part-title' }, title, done ? h('span', { class: 'sk-done-mark' }, ' ✓') : ''),
    ...children);
}

// Terminal help is for a helper, never the person: always collapsed, in both comfort levels.
// Uses ui.js helperDetails() when the shell provides it.
export const HELPER_TITLE = 'For a helper: do this from Terminal';
export function helperBlock(...children) {
  if (typeof UI.helperDetails === 'function') return UI.helperDetails(...children);
  return details(HELPER_TITLE, { open: false }, ...children);
}

// One Terminal line with a Copy button. Only ever used inside helperBlock().
export function terminalLine(command, after) {
  return h('div', { class: 'sk-terminal' }, code(command), after ? para(after) : '');
}

// A caution that is not an error: calm, with its words in bold where they matter (amber is
// kept for "not working yet", red for real danger).
export function caution(...children) {
  return callout('info', ...children);
}

// "Do you already have a … account?" — saved in state as <svc>.hasAccount (true/false).
export function hasAccountChoice(ctx, svc, site) {
  const v = (st(ctx.view)[svc] || {}).hasAccount;
  return choice({
    name: `${svc}-has-account`, label: `Do you already have a ${site} account?`,
    value: v === true ? 'yes' : v === false ? 'no' : null,
    options: [{ value: 'yes', label: 'Yes, I have one' }, { value: 'no', label: 'No, not yet' }],
    onchange: async (x) => { await ctx.patch({ [svc]: { hasAccount: x === 'yes' } }); ctx.rerender(); },
  });
}
export function hasAccount(view, svc) {
  const v = (st(view)[svc] || {}).hasAccount;
  return v === true ? 'yes' : v === false ? 'no' : null;
}

// Has the person done this login? Main keeps <svc>.connected in state (false when the latest
// check failed, true after a login or a passing check); when it is there, it decides. Before
// it exists: the login job finished this session, or the last real check passed, or a login
// recorded who they are and no check has run since.
export function loginDone(view, svc, jobKeys, accountField) {
  const c = (st(view)[svc] || {}).connected;
  if (typeof c === 'boolean') return c;
  const jobs = (view && view.jobs) || {};
  if (jobKeys.some((k) => jobs[k] && jobs[k].state === 'done')) return true;
  const v = view && view.verified && view.verified[svc];
  if (v) return !!v.ok;
  return !!(accountField && (st(view)[svc] || {})[accountField]);
}

// A small collapsed block that stays open across re-renders (keyed by `key`).
const openMinis = new Set();
export function mini(key, summary, ...children) {
  const el = h('details', { class: 'sk-mini', open: openMinis.has(key) }, h('summary', null, summary), ...children);
  el.addEventListener('toggle', () => { if (el.open) openMinis.add(key); else openMinis.delete(key); });
  return el;
}

// Plain-words error shown under a button.
export function problem(err) {
  return callout('warning', (err && err.message) || 'Something went wrong. Please try again.');
}

// A button that runs an async task, disables itself meanwhile and reports errors in place.
export function asyncButton(label, task, { kind = 'secondary', busyLabel = 'Working…' } = {}) {
  const out = h('div', { class: 'sk-async-out' });
  const btn = button(label, async () => {
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = busyLabel;
    out.replaceChildren();
    try {
      await task(out);
    } catch (e) {
      out.replaceChildren(problem(e));
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  }, { kind });
  return h('div', { class: 'sk-async' }, btn, out);
}

// In-step "Check now" for a service. Uses the real check (check.run records the
// result); the last result is kept so a re-render doesn't lose it.
const lastChecks = new Map();
export function checkNow(ctx, service, label = 'Check now') {
  const box = h('div', { class: 'sk-check-result' });
  const show = (r) => {
    if (!r) return;
    // The reasons sit inside the box they belong to.
    box.replaceChildren(r.ok ? callout('success', 'This part works.', checkList(r.items || []))
      : callout('pending', 'Not working yet:', checkList(r.items || [])));
  };
  show(lastChecks.get(service));
  const run = asyncButton(label, async () => {
    const r = await ctx.call('check.run', { service });
    lastChecks.set(service, r);
    show(r);
    await ctx.refresh();
    ctx.rerender();
  }, { busyLabel: 'Checking…' });
  return h('div', { class: 'sk-check' }, run, box);
}
export function lastCheck(service) { return lastChecks.get(service); }
export function forgetCheck(service) { lastChecks.delete(service); }

// Runs a real check once without a click (e.g. Xcode is already installed), keeping the
// result for checkNow() to show. Same check.run as the button; it never fakes a pass.
const autoRan = new Set();
export function autoCheck(ctx, service, key = service) {
  if (autoRan.has(key)) return;
  autoRan.add(key);
  ctx.call('check.run', { service })
    .then(async (r) => { lastChecks.set(service, r); await ctx.refresh(); ctx.rerender(); })
    .catch(() => { /* the person can still press the check button */ });
}

// The .p8 picker. In the app, main shows a native file picker and the file's
// contents never reach this page. In browser dev mode (no window.shipkit) the
// devserver contract takes { filename, content } from a file input instead.
export function pickP8(call) {
  if (typeof window !== 'undefined' && window.shipkit) return call('apple.pickKey');
  return new Promise((resolve, reject) => {
    const input = h('input', { type: 'file', accept: '.p8', class: 'sk-hidden' });
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      input.remove();
      if (!f) { resolve({ cancelled: true }); return; }
      try { resolve(await call('apple.pickKey', { filename: f.name, content: await f.text() })); } catch (e) {
        // The mock devserver has its own fake picker and takes no arguments.
        try { resolve(await call('apple.pickKey')); } catch { reject(e); }
      }
    });
    document.body.append(input);
    input.click();
  });
}

export function today() { return new Date().toLocaleDateString('en-CA'); }
