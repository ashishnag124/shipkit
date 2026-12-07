// Small DOM helpers shared by the shell and every step (docs/API.md "ui.js helpers").
// Every helper returns a DOM node. Text is always added as text nodes — never innerHTML.
//
// The shell calls configure({ call, level, onError }) before rendering, so helpers that
// talk to the app (secretField, externalLink, jobPanel, copy diagnostics) and helpers
// that depend on the comfort level (term, details, onlyNew) work without extra arguments.

import { define, BROWSER_NOTE, COME_BACK_NOTE, JOB_FAILED, JOB_UNCHANGED, JOB_STUCK } from './copy.js';

export { BROWSER_NOTE };

let cfg = {
  call: async () => { throw new Error('ShipKit is still starting. Please try again in a moment.'); },
  level: 'new',
  onError: (err) => console.error(err),
};
export function configure(next) { cfg = { ...cfg, ...next }; }
export function level() { return cfg.level; }

// ---------- element builder ----------

// h('div', { class: 'x', onclick: fn, hidden: true }, 'text', node, [more], null)
// on<event> attrs become listeners; true/false attrs are set/omitted; null/undefined/false children skipped.
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class' || k === 'className') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value' && 'value' in el) el.value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'open') el[k] = !!v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === true || c === '') continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let uid = 0;
const nextId = (p) => `${p}-${++uid}`;
const slugId = (s) => String(s).replace(/[^a-zA-Z0-9_-]+/g, '-');

// ---------- text ----------

// para(text) or para({ class: 'sk-hint' }, ...children)
export function para(...children) {
  const first = children[0];
  const attrs = first && typeof first === 'object' && !(first instanceof Node) && !Array.isArray(first) ? children.shift() : null;
  return h('p', attrs, ...children);
}
export function heading(text) { return h('h3', { class: 'sk-heading' }, text); }

// Numbered list. Pass { start } to keep counting from an earlier list on the same screen.
export function steps(items, opts = {}) {
  const start = opts.start || 1;
  return h('ol', { class: 'sk-steps', start: start > 1 ? start : null },
    (items || []).filter((x) => x !== null && x !== undefined && x !== false).map((x) => h('li', null, x)));
}

// A word with its plain definition: inline for "Explain everything", a hover/focus tooltip otherwise.
// Without a definition the word is looked up in copy.js GLOSSARY, so wording matches everywhere.
export function term(word, definition) {
  if (definition === undefined || definition === null || definition === '') definition = define(word);
  if (!definition) return h('span', { class: 'sk-term' }, word);
  if (cfg.level === 'new') {
    return h('span', { class: 'sk-term sk-term-inline' }, h('b', null, word), h('span', { class: 'sk-term-def' }, ` (${definition})`));
  }
  return h('span', { class: 'sk-term sk-term-tip', tabindex: '0', title: definition, 'aria-label': `${word}: ${definition}` },
    word, h('span', { class: 'sk-tip', role: 'tooltip' }, definition));
}

// Renders its children only for "Explain everything". (Addition to the documented list.)
export function onlyNew(...children) {
  return cfg.level === 'new' ? h('div', { class: 'sk-only-new' }, ...children) : document.createTextNode('');
}

// kind: info | money | wait | warning | success | pending | attention. If the first child is a
// string and more children follow, it is shown as the callout's bold title.
// info, money and wait share one calm look; success is green (a real ✓ only); pending and
// attention are amber "not working yet"; warning is red (errors and real danger).
const CALLOUT_ICON = { info: 'ℹ︎', money: '$', wait: '…', warning: '!', success: '✓', pending: '…', attention: '!' };
export function callout(kind, ...children) {
  const k = CALLOUT_ICON[kind] ? kind : 'info';
  let title = null;
  if (typeof children[0] === 'string' && children.length > 1) title = h('strong', { class: 'sk-callout-title' }, children.shift());
  return h('div', { class: `sk-callout sk-callout-${k}`, role: k === 'warning' ? 'note' : null },
    h('span', { class: 'sk-callout-icon', 'aria-hidden': 'true' }, CALLOUT_ICON[k]),
    h('div', { class: 'sk-callout-body' }, title, ...children));
}

// A collapsed block (e.g. "Having trouble?"). Collapsed by default at both comfort levels.
// Optional first child { open: true|false, key } overrides that. (The options object is an addition.)
// Once the person opens or closes a block, it stays that way across re-renders of the same
// step: the state is kept by a stable key (the step on screen + `key`, or the summary and the
// start of the body text when no key is given).
const openState = new Map();
const detailsKey = (summary, body, key) => {
  const step = (document.body && document.body.dataset.step) || '';
  const sum = summary instanceof Node ? summary.textContent : String(summary);
  return `${step}|${key !== undefined && key !== null ? key : `${sum}|${body.textContent.slice(0, 80)}`}`;
};
export function details(summary, ...children) {
  let open = false, key = null;
  if (children[0] && typeof children[0] === 'object' && !(children[0] instanceof Node) && !Array.isArray(children[0])) {
    const o = children.shift();
    if (typeof o.open === 'boolean') open = o.open;
    if (o.key !== undefined) key = o.key;
  }
  const body = h('div', { class: 'sk-details-body' }, ...children);
  const k = detailsKey(summary, body, key);
  if (openState.has(k)) open = openState.get(k);
  const el = h('details', { class: 'sk-details', open }, h('summary', null, summary), body);
  el.addEventListener('toggle', () => { openState.set(k, el.open); });
  return el;
}

// The Terminal fallback for whoever is helping: collapsed until someone opens it.
// Optional first child { key } as for details().
export function helperDetails(...children) {
  const o = children[0] && typeof children[0] === 'object' && !(children[0] instanceof Node) && !Array.isArray(children[0]) ? children.shift() : {};
  return details('For a helper: do this from Terminal', { open: false, key: o.key }, ...children);
}

// One copyable line (e.g. a Terminal command), shown in monospace. (Addition.)
export function code(text, label = 'Copy') {
  return h('div', { class: 'sk-code-row' }, h('code', { class: 'sk-code' }, text), copyButton(text, label));
}

// ---------- controls ----------

// Button. If onclick returns a promise the button shows busy (disabled, "…") until it settles.
// Errors thrown by onclick go to the shell's error handler (plain words + Copy diagnostics).
export function button(label, onclick, opts = {}) {
  const kind = opts.kind || 'primary';
  const btn = h('button', { type: 'button', class: `sk-btn sk-btn-${kind}`, disabled: !!opts.disabled, 'aria-busy': opts.busy ? 'true' : null }, label);
  if (opts.busy) { btn.disabled = true; btn.classList.add('is-busy'); }
  if (onclick) {
    btn.addEventListener('click', async (e) => {
      let res;
      try { res = onclick(e); } catch (err) { cfg.onError(err); return; }
      if (res && typeof res.then === 'function') {
        btn.disabled = true; btn.classList.add('is-busy'); btn.setAttribute('aria-busy', 'true');
        try { await res; } catch (err) { cfg.onError(err); } finally {
          btn.disabled = false; btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy');
        }
      }
    });
  }
  return btn;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    // Fallback for contexts without the async clipboard API.
    const ta = h('textarea', { class: 'sk-offscreen', 'aria-hidden': 'true' });
    ta.value = text; document.body.append(ta); ta.select();
    let ok; try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove(); return ok;
  }
}

export function copyButton(text, label = 'Copy') {
  const btn = h('button', { type: 'button', class: 'sk-btn sk-btn-secondary sk-btn-small' }, label);
  btn.addEventListener('click', async () => {
    const ok = await copyText(typeof text === 'function' ? await text() : text);
    btn.textContent = ok ? 'Copied ✓' : 'Couldn’t copy';
    setTimeout(() => { btn.textContent = label; }, 1800);
  });
  return btn;
}

// Big radio cards. options: [{ value, label, hint, recommended }]. Optional `label` = the question (legend).
export function choice({ name, value, options, onchange, label, disabled }) {
  const group = name || nextId('choice');
  const legend = label ? h('legend', { class: 'sk-q' }, label) : null;
  return h('fieldset', { class: 'sk-choices', disabled: !!disabled }, legend,
    (options || []).map((o) => {
      const id = `${slugId(group)}-${slugId(o.value)}`;
      const on = value === o.value;
      return h('label', { class: ['sk-choice', on && 'is-on'], for: id },
        h('input', { type: 'radio', id, name: group, value: o.value, checked: on,
          onchange: (e) => { if (e.target.checked && onchange) onchange(o.value); } }),
        h('span', { class: 'sk-choice-text' },
          h('span', { class: 'sk-choice-label' }, o.label, o.recommended ? h('span', { class: 'sk-badge' }, 'Recommended') : null),
          o.hint ? h('span', { class: 'sk-choice-hint' }, o.hint) : null));
    }));
}

// Checkbox cards for "pick any". values: array of selected values. onchange(newArray). (Addition.)
export function multiChoice({ name, values, options, onchange, label }) {
  const group = name || nextId('multi');
  const sel = new Set(values || []);
  return h('fieldset', { class: 'sk-choices' }, label ? h('legend', { class: 'sk-q' }, label) : null,
    (options || []).map((o) => {
      const id = `${slugId(group)}-${slugId(o.value)}`;
      return h('label', { class: ['sk-choice', 'sk-choice-check', sel.has(o.value) && 'is-on'], for: id },
        h('input', { type: 'checkbox', id, value: o.value, checked: sel.has(o.value),
          onchange: (e) => {
            if (e.target.checked) sel.add(o.value); else sel.delete(o.value);
            e.target.closest('.sk-choice').classList.toggle('is-on', e.target.checked);
            if (onchange) onchange([...sel]);
          } }),
        h('span', { class: 'sk-choice-text' }, h('span', { class: 'sk-choice-label' }, o.label),
          o.hint ? h('span', { class: 'sk-choice-hint' }, o.hint) : null));
    }));
}

// Text input. onchange(value) fires when the person leaves the field or presses Return
// (not on every key, so re-renders never steal focus mid-word). oninput is optional.
export function textField({ label, value, placeholder, hint, onchange, oninput, type = 'text', name, autocomplete = 'off' }) {
  const id = name ? `f-${slugId(name)}` : nextId('f');
  const hintId = hint ? `${id}-hint` : null;
  const input = h('input', { type, id, name: name || null, value: value ?? '', placeholder: placeholder || null,
    autocomplete, spellcheck: 'false', 'aria-describedby': hintId,
    onchange: (e) => onchange && onchange(e.target.value.trim()),
    oninput: (e) => oninput && oninput(e.target.value),
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
  return h('div', { class: 'sk-field' },
    h('label', { for: id, class: 'sk-field-label' }, label),
    input,
    hint ? h('small', { id: hintId, class: 'sk-hint' }, hint) : null);
}

// Secret paste field. Sends the value once via secret.set; afterwards shows only "Saved ✓ / Replace".
export function secretField({ name, label, hint, present, onsaved }) {
  const id = `secret-${slugId(name)}`;
  const wrap = h('div', { class: 'sk-field sk-secret' });
  const msg = h('div', { class: 'sk-field-msg', role: 'status' });
  const showSaved = () => {
    wrap.replaceChildren(
      h('div', { class: 'sk-field-label' }, label),
      h('div', { class: 'sk-row' },
        h('span', { class: 'sk-saved' }, 'Saved ✓'),
        button('Replace', () => showInput(), { kind: 'link' })),
      h('small', { class: 'sk-hint' }, 'Kept only on this Mac, in a private file. It isn’t shown again — here or to Claude.'));
  };
  const showInput = () => {
    const input = h('input', { type: 'password', id, autocomplete: 'off', spellcheck: 'false', placeholder: 'Paste here' });
    const save = button('Save securely', async () => {
      msg.replaceChildren();
      try {
        const r = await cfg.call('secret.set', { name, value: input.value });
        input.value = '';
        showSaved();
        if (onsaved) await onsaved(r);
      } catch (err) {
        msg.replaceChildren(h('span', { class: 'sk-err' }, err.message || 'That didn’t save. Please copy it again and paste.'));
      }
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); });
    wrap.replaceChildren(
      h('label', { for: id, class: 'sk-field-label' }, label),
      h('div', { class: 'sk-row' }, input, save),
      hint ? h('small', { class: 'sk-hint' }, hint) : '',
      h('small', { class: 'sk-hint' }, 'Kept only on this Mac, in a private file. It isn’t shown again — here or to Claude.'),
      msg);
  };
  if (present) showSaved(); else showInput();
  return wrap;
}

// Opens url in the person's browser (through main's allowlist). The "opens in your browser"
// line is already on screen before the click (see externalLink).
export async function openExternal(url) {
  return cfg.call('external.open', { url });
}

// Where the "opens in your browser" line goes: its own line under the list item, paragraph or
// callout the link sits in — never inside the sentence.
function noteLineFor(el) {
  const block = el.closest('li, p, .sk-row, .sk-callout-body, .sk-field, td') || el.parentElement;
  if (!block) return null;
  const line = h('div', { class: 'sk-browser-line' }, h('span', { class: 'sk-browser-note' }, BROWSER_NOTE));
  const inList = block.tagName === 'LI' || block.classList.contains('sk-callout-body') || block.tagName === 'TD';
  if (inList) block.append(line); else block.after(line);
  return line;
}

// Once per screen, at both comfort levels: a quiet line under the first external link that
// can be seen (not one inside a closed "Having trouble?" block), shown before anything is clicked.
function placeBrowserNote() {
  const root = document.getElementById('step-body');
  if (!root || root.querySelector('.sk-browser-line')) return;
  const links = [...root.querySelectorAll('.sk-external > button')];
  const first = links.find((b) => !b.closest('details:not([open])'));
  if (first) noteLineFor(first);
}
let notePending = false;
function scheduleBrowserNote() {
  if (notePending) return;
  notePending = true;
  // After the shell (or a step's own redraw) has put the new nodes on screen.
  setTimeout(() => { notePending = false; placeBrowserNote(); }, 0);
}

// opts.kind ('primary' | 'secondary') shows it as a button instead of a link.
export function externalLink(label, url, opts = {}) {
  const btn = h('button', { type: 'button', class: opts.kind ? `sk-btn sk-btn-${opts.kind}` : 'sk-link', title: BROWSER_NOTE }, label, h('span', { class: 'sk-ext', 'aria-hidden': 'true' }, ' ↗'));
  btn.addEventListener('click', async () => {
    try { await openExternal(url); } catch (err) { cfg.onError(err); }
  });
  scheduleBrowserNote();
  return h('span', { class: 'sk-external' }, btn);
}

// [{ status: 'ok'|'bad'|'skip', text }] → ✓ / amber / grey rows.
export function checkList(items) {
  const mark = { ok: '✓', bad: '!', skip: '–' };
  return h('ul', { class: 'sk-checklist' }, (items || []).map((it) =>
    h('li', { class: `sk-check-${mark[it.status] ? it.status : 'skip'}` },
      h('span', { class: 'sk-check-mark', 'aria-hidden': 'true' }, mark[it.status] || '–'),
      h('span', { class: 'sk-visually-hidden' }, it.status === 'ok' ? 'Working: ' : it.status === 'bad' ? 'Not working yet: ' : 'Not needed: '),
      h('span', null, it.text))));
}

export async function copyDiagnostics() {
  const r = await cfg.call('diagnostics.get');
  return copyText((r && r.text) || '');
}
// opts.kind: 'secondary' (default) or 'link' for a quiet inline version.
export function diagnosticsButton(label = 'Copy diagnostics', opts = {}) {
  const btn = button(label, async () => {
    const ok = await copyDiagnostics();
    btn.textContent = ok ? 'Copied ✓ — paste it in a message to whoever is helping you' : 'Couldn’t copy';
    setTimeout(() => { btn.textContent = label; }, 4000);
  }, { kind: opts.kind || 'secondary' });
  return btn;
}

// A button bound to a background job (install, login, finish).
//   key       job key, e.g. 'login-github' or 'mac-all'
//   start     (opts) => Promise<JobView>; opts.restart is true for the retry button
//   labels    { start, running, done, failed, retry, site, cancel, progress } — all optional plain words.
//             `progress` prefixes the live line: "Installing Python… 4 of 9".
//             `site` names the website for "Copy code & open <site>".
//             `failed` is the title of the failure box; its body is job.reason (plain words from main).
//             `causes`  extra common reasons, finishing "This can happen when …", e.g. "the page was
//                       closed, the code ran out of time, or the browser was signed in to a different account".
//             `unchanged` the reassurance after a failure (default: nothing on the Mac, website or
//                       email was changed); pass a truer line for jobs that may have changed something.
//             `stuck`   shown from the second failure of this job (counted by main, so it survives a
//                       reload), with a Copy diagnostics button right in the failure box.
//             `done`    the line once the job finished; '' shows nothing (the step says it itself).
//             `count`   false hides "4 of 9" when the numbers wouldn't match what's on screen.
//   onDone    (job) => void, called once when this panel sees the job finish successfully
//   onUpdate  (job) => void, called on every job update (e.g. to refresh a checklist alongside)
//   bigCode   show a one-time login code huge, with "Copy code & open <site>"
//   small     show the start button as a small secondary button (e.g. "Retry this part")
//   failAction (job) => node|null: the first thing to do after this failure (e.g. "Open
//             Cloudflare"), shown as the main button in the failure box; Try again is then secondary.
// job.reason may be a string, or an array: [what happened, ...numbered steps to fix it].
// While a login job (key login-…) waits in the browser, "Open the page again" reopens the
// page it printed, through the same allowlisted external.open as every other link.
// Re-rendering is safe: a new panel picks up a running job via job.get. A failed job shows one
// failure box per panel; failures are counted per job key for this visit to the step (the shell
// calls newVisit() when the step changes), so a re-render never counts the same failure twice.
const codesShown = new Set();
const failures = new Map(); // job key → failures seen in this visit
export function newVisit() { failures.clear(); }
export function jobPanel({ key, start, labels = {}, onDone, onUpdate, bigCode = false, disabled = false, small = false, failAction = null }) {
  const L = {
    start: 'Start', running: 'Working on it…', done: 'Done', failed: 'That didn’t finish.',
    retry: 'Try again', site: 'the website', cancel: 'Stop', progress: 'Installing',
    unchanged: JOB_UNCHANGED, stuck: JOB_STUCK, ...labels,
  };
  const root = h('div', { class: 'sk-job', 'aria-live': 'polite' });
  let job = null, timer = null, sawRunning = false, doneFired = false, lastSig = null, failCounted = false;

  const stop = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const poll = () => {
    stop();
    timer = setTimeout(async () => {
      if (!root.isConnected) { stop(); return; }
      try { set(await cfg.call('job.get', { key })); } catch { poll(); }
    }, 1500);
  };
  const run = async (opts = {}) => {
    failCounted = false; sawRunning = false;
    try {
      const r = await start(opts);
      // A start that returns a finished result directly (no job state) counts as done.
      set(r && r.state ? r : { key, state: 'done', ...(r || {}) }, true);
    } catch (err) {
      set({ key, state: 'failed', reason: err.message || String(err) }, true);
    }
  };
  function set(next, started = false) {
    job = next || { key, state: 'none' };
    if (job.state === 'running') { sawRunning = true; poll(); } else stop();
    if (job.state === 'done' && (sawRunning || started) && !doneFired) {
      doneFired = true;
      if (onDone) Promise.resolve().then(() => onDone(job)).catch((e) => cfg.onError(e));
    }
    // Count a failure only when this panel saw it happen (not one picked up on a re-render).
    if (job.state === 'failed' && (sawRunning || started) && !failCounted) {
      failCounted = true;
      failures.set(key, (failures.get(key) || 0) + 1);
    }
    if (onUpdate) { try { onUpdate(job); } catch (e) { console.error(e); } }
    draw();
  }
  function draw() {
    const s = job ? job.state : 'none';
    const p = (job && job.progress) || null;
    const sig = JSON.stringify([s, p, job && job.code, job && job.url, job && job.waitingOn, job && job.reason, job && job.error, job && job.tail, disabled, failures.get(key) || 0, job && job.failures]);
    if (sig === lastSig) return; // nothing visible changed: keep focus and scroll where they are
    lastSig = sig;
    const hadFocus = root.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;

    if (s === 'running') {
      const kids = [h('div', { class: 'sk-job-status' }, h('span', { class: 'sk-spinner', 'aria-hidden': 'true' }), h('span', null, L.running))];
      if (job.waitingOn) {
        kids.push(h('div', { class: 'sk-waiting-on', role: 'status' }, h('strong', null, 'Waiting for you: '), job.waitingOn));
      }
      if (p && p.total) {
        const pct = Math.max(0, Math.min(100, Math.round((p.done / p.total) * 100)));
        const bar = h('div', { class: 'sk-progress-bar' });
        bar.style.width = `${pct}%`;
        kids.push(h('div', { class: 'sk-progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(p.total), 'aria-valuenow': String(p.done) }, bar),
          h('div', { class: 'sk-progress-label' }, p.done >= p.total
            ? 'Finishing up…'
            : `${p.label ? (/…$/.test(p.label) ? `${p.label} ` : `${L.progress} ${p.label}… `) : ''}${L.count === false ? '' : `${p.done + 1} of ${p.total}`}`.trim()));
      }
      let codeBox = null;
      if (bigCode && job.code) {
        codeBox = h('div', { class: 'sk-bigcode-wrap' },
          h('div', { class: 'sk-bigcode-label' }, 'Your one-time code'),
          h('div', { class: 'sk-bigcode', 'aria-label': `One-time code ${job.code.split('').join(' ')}` }, job.code),
          button(`Copy code & open ${L.site}`, async () => {
            await copyText(job.code);
            if (job.url) await openExternal(job.url);
          }),
          h('small', { class: 'sk-hint' }, 'On that page, paste the code (hold the Command key and press V) and approve. ShipKit notices by itself when you’re done.'),
          h('p', { class: 'sk-come-back' }, COME_BACK_NOTE));
        codeBox.querySelector('button').dataset.focusKey = 'code';
        kids.push(codeBox);
      }
      const reopen = key.startsWith('login-') && job.url ? externalLink('Open the page again', job.url) : null;
      kids.push(h('div', { class: 'sk-row' }, reopen, button(L.cancel, async () => set(await cfg.call('job.cancel', { key })), { kind: 'link' })));
      root.replaceChildren(...kids);
      if (codeBox && !codesShown.has(`${key}:${job.code}`)) {
        // The code is what they need next: bring it on screen (once) and put focus on its button.
        codesShown.add(`${key}:${job.code}`);
        setTimeout(() => {
          codeBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
          const b = codeBox.querySelector('button');
          if (b) b.focus({ preventScroll: true });
        }, 30);
      }
    } else if (s === 'done') {
      root.replaceChildren(L.done ? h('div', { class: 'sk-job-done' }, h('span', { 'aria-hidden': 'true' }, '✓ '), L.done) : '');
    } else if (s === 'failed') {
      const tail = Array.isArray(job.tail) ? job.tail.join('\n') : (job.tail || '');
      const first = failAction ? failAction(job) : null;
      const retry = button(L.retry, () => run({ restart: true }), { kind: small || first ? 'secondary' : 'primary' });
      retry.dataset.focusKey = 'retry';
      const times = Math.max(failures.get(key) || 0, job.failures || 0);
      const reason = job.reason || job.error || JOB_FAILED;
      // The box holds the reason and the buttons that act on it; extra help follows below it.
      root.replaceChildren(
        callout('attention', L.failed,
          Array.isArray(reason) ? [para(reason[0]), reason.length > 1 ? steps(reason.slice(1)) : null] : para(reason),
          L.causes ? para(`This can happen when ${String(L.causes).replace(/\.$/, '')}.`) : null,
          L.unchanged ? para(L.unchanged) : null,
          h('div', { class: 'sk-row' }, first, retry),
          times >= 2 && L.stuck ? para(h('b', null, L.stuck)) : null,
          times >= 2 && L.stuck ? h('div', { class: 'sk-row' }, diagnosticsButton()) : null),
        details('Details for a helper', { open: false },
          tail ? h('pre', { class: 'sk-pre' }, tail) : para('No extra details were recorded.'),
          para({ class: 'sk-hint' }, 'Copy diagnostics puts these details (no passwords or keys) on the clipboard, ready to paste into a message.'),
          h('div', { class: 'sk-row' }, diagnosticsButton())));
    } else {
      const b = button(L.start, () => run(), { disabled, kind: small ? 'secondary' : 'primary' });
      if (small) b.classList.add('sk-btn-small');
      root.replaceChildren(b);
    }
    if (hadFocus) { const el = root.querySelector(`[data-focus-key="${hadFocus}"]`); if (el) el.focus({ preventScroll: true }); }
  }

  draw();
  // Pick up a job that is already running or finished (e.g. after a re-render or restart).
  cfg.call('job.get', { key }).then((j) => {
    if (j && j.state && j.state !== 'none') { if (j.state === 'running') sawRunning = true; set(j); }
  }).catch(() => {});
  return root;
}
