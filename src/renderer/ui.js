// Small DOM helpers shared by the shell and every step (docs/API.md "ui.js helpers").
// Every helper returns a DOM node. Text is always added as text nodes — never innerHTML.
//
// The shell calls configure({ call, level, onError }) before rendering, so helpers that
// talk to the app (secretField, externalLink, jobPanel, copy diagnostics) and helpers
// that depend on the comfort level (term, details, onlyNew) work without extra arguments.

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
export function term(word, definition) {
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

// kind: info | money | warning | success | pending. If the first child is a string and more
// children follow, it is shown as the callout's bold title.
const CALLOUT_ICON = { info: 'ℹ︎', money: '$', warning: '!', success: '✓', pending: '…' };
export function callout(kind, ...children) {
  const k = CALLOUT_ICON[kind] ? kind : 'info';
  let title = null;
  if (typeof children[0] === 'string' && children.length > 1) title = h('strong', { class: 'sk-callout-title' }, children.shift());
  return h('div', { class: `sk-callout sk-callout-${k}`, role: k === 'warning' ? 'note' : null },
    h('span', { class: 'sk-callout-icon', 'aria-hidden': 'true' }, CALLOUT_ICON[k]),
    h('div', { class: 'sk-callout-body' }, title, ...children));
}

// A collapsed block (e.g. "Having trouble?"). Open by default for "Explain everything".
// Optional first child { open: true|false } overrides that. (The options object is an addition.)
export function details(summary, ...children) {
  let open = cfg.level === 'new';
  if (children[0] && typeof children[0] === 'object' && !(children[0] instanceof Node) && !Array.isArray(children[0])) {
    const o = children.shift();
    if (typeof o.open === 'boolean') open = o.open;
  }
  return h('details', { class: 'sk-details', open }, h('summary', null, summary), h('div', { class: 'sk-details-body' }, ...children));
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
    const input = h('input', { type: 'password', id, autocomplete: 'off', spellcheck: 'false', placeholder: 'Paste here (⌘V)' });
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

export const BROWSER_NOTE = 'This opens in your browser. When you’re done there, come back to ShipKit.';

// Opens url in the person's browser (through main's allowlist), after saying so.
export async function openExternal(url, noteHost) {
  if (noteHost) {
    noteHost.replaceChildren(h('span', { class: 'sk-browser-note', role: 'status' }, BROWSER_NOTE));
    await new Promise((r) => setTimeout(r, 900));
  }
  return cfg.call('external.open', { url });
}

export function externalLink(label, url) {
  const note = h('span', { class: 'sk-browser-note-host' });
  const btn = h('button', { type: 'button', class: 'sk-link', title: BROWSER_NOTE }, label, h('span', { class: 'sk-ext', 'aria-hidden': 'true' }, ' ↗'));
  btn.addEventListener('click', async () => {
    try { await openExternal(url, note); } catch (err) { cfg.onError(err); }
  });
  return h('span', { class: 'sk-external' }, btn, note);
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
export function diagnosticsButton(label = 'Copy diagnostics') {
  const btn = button(label, async () => {
    const ok = await copyDiagnostics();
    btn.textContent = ok ? 'Copied ✓ — paste it in a message to whoever is helping you' : 'Couldn’t copy';
    setTimeout(() => { btn.textContent = label; }, 4000);
  }, { kind: 'secondary' });
  return btn;
}

// A button bound to a background job (install, login, finish).
//   key       job key, e.g. 'login-github' or 'mac-tools'
//   start     (opts) => Promise<JobView>; opts.restart is true for "Try again"
//   labels    { start, running, done, failed, retry, site, cancel, progress } — all optional plain words.
//             `progress` prefixes the live line: "Installing Python… 4 of 9".
//             `site` names the website for "Copy code & open <site>".
//   onDone    (job) => void, called once when this panel sees the job finish successfully
//   bigCode   show a one-time login code huge, with "Copy code & open <site>"
// Re-rendering is safe: a new panel picks up a running job via job.get.
export function jobPanel({ key, start, labels = {}, onDone, bigCode = false, disabled = false }) {
  const L = {
    start: 'Start', running: 'Working on it…', done: 'Done', failed: 'That didn’t finish.',
    retry: 'Try again', site: 'the website', cancel: 'Stop', progress: 'Installing', ...labels,
  };
  const root = h('div', { class: 'sk-job', 'aria-live': 'polite' });
  let job = null, timer = null, sawRunning = false, doneFired = false;

  const stop = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const poll = () => {
    stop();
    timer = setTimeout(async () => {
      if (!root.isConnected) { stop(); return; }
      try { set(await cfg.call('job.get', { key })); } catch { poll(); }
    }, 1500);
  };
  const run = async (opts = {}) => {
    try {
      const r = await start(opts);
      // A start that returns a finished result directly (no job state) counts as done.
      set(r && r.state ? r : { key, state: 'done', ...(r || {}) }, true);
    } catch (err) {
      set({ key, state: 'failed', error: err.message || String(err) });
    }
  };
  function set(next, started = false) {
    job = next || { key, state: 'none' };
    if (job.state === 'running') { sawRunning = true; poll(); } else stop();
    if (job.state === 'done' && (sawRunning || started) && !doneFired) {
      doneFired = true;
      if (onDone) Promise.resolve().then(() => onDone(job)).catch((e) => cfg.onError(e));
    }
    draw();
  }
  function draw() {
    const s = job ? job.state : 'none';
    if (s === 'running') {
      const kids = [h('div', { class: 'sk-job-status' }, h('span', { class: 'sk-spinner', 'aria-hidden': 'true' }), h('span', null, L.running))];
      const p = job.progress;
      if (p && p.total) {
        const pct = Math.max(0, Math.min(100, Math.round((p.done / p.total) * 100)));
        const bar = h('div', { class: 'sk-progress-bar' });
        bar.style.width = `${pct}%`;
        kids.push(h('div', { class: 'sk-progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(p.total), 'aria-valuenow': String(p.done) }, bar),
          h('div', { class: 'sk-progress-label' }, p.done >= p.total
            ? 'Finishing up…'
            : `${p.label ? `${L.progress} ${p.label}… ` : ''}${p.done + 1} of ${p.total}`));
      }
      if (bigCode && job.code) {
        const note = h('div', { class: 'sk-browser-note-host' });
        kids.push(h('div', { class: 'sk-bigcode-wrap' },
          h('div', { class: 'sk-bigcode-label' }, 'Your one-time code'),
          h('div', { class: 'sk-bigcode', 'aria-label': `One-time code ${job.code.split('').join(' ')}` }, job.code),
          button(`Copy code & open ${L.site}`, async () => {
            await copyText(job.code);
            if (job.url) await openExternal(job.url, note);
          }),
          note,
          h('small', { class: 'sk-hint' }, 'On that page, paste the code (⌘V) and approve. ShipKit notices by itself when you’re done.')));
      }
      kids.push(h('div', { class: 'sk-row' }, button(L.cancel, async () => set(await cfg.call('job.cancel', { key })), { kind: 'link' })));
      root.replaceChildren(...kids);
    } else if (s === 'done') {
      root.replaceChildren(h('div', { class: 'sk-job-done' }, h('span', { 'aria-hidden': 'true' }, '✓ '), L.done));
    } else if (s === 'failed') {
      const tail = Array.isArray(job.tail) ? job.tail.join('\n') : (job.tail || '');
      root.replaceChildren(
        callout('pending', L.failed, job.error ? para(job.error) : null,
          tail ? details('What the computer said', { open: false }, h('pre', { class: 'sk-pre' }, tail)) : null),
        h('div', { class: 'sk-row' }, button(L.retry, () => run({ restart: true })), diagnosticsButton()));
    } else {
      root.replaceChildren(button(L.start, () => run(), { disabled }));
    }
  }

  draw();
  // Pick up a job that is already running or finished (e.g. after a re-render or restart).
  cfg.call('job.get', { key }).then((j) => {
    if (j && j.state && j.state !== 'none') { if (j.state === 'running') sawRunning = true; set(j); }
  }).catch(() => {});
  return root;
}
