// Helpers shared by the account steps (github, cloudflare, domain, railway, iphone).
// Built only on the documented ui.js helpers (docs/API.md); nothing here marks a
// step done — the shell owns Continue and the ✓ status.
import { h, steps, details, button, code, callout, checkList, para } from '../ui.js';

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

// Collapsed "Having trouble?" block; open by default for "Explain everything".
export function trouble(ctx, summary, ...children) {
  const el = details(summary || 'Having trouble?', ...children);
  if (el && el.tagName === 'DETAILS') el.open = ctx.level === 'new';
  return el;
}

// One Terminal line, explained, with a Copy button. Only ever used inside trouble().
export function terminalLine(command, after, { intro = true } = {}) {
  return h('div', { class: 'sk-terminal' },
    intro ? para('Open Terminal: press ⌘ and Space together, type Terminal, and press Return. Then paste this line and press Return:') : '',
    code(command),
    after ? para(after) : '');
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
    box.replaceChildren(
      r.ok ? callout('success', 'This part works.') : callout('pending', 'Not working yet:'),
      checkList(r.items || []));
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
