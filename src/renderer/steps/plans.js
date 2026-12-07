// Step 2: what they'll build. One question at a time (answered ones collapse to a line with
// "Change"), extra options tucked away, and a cost table that follows the answers.
import { h, para, choice, multiChoice, textField, button, callout, details, term } from '../ui.js';
import { GLOSSARY, COST, REGISTRARS, OWNER, formatMinutes } from '../copy.js';

const st = (view) => (view && view.state) || {};
const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const OWN_DOMAIN = ['cloudflare', 'elsewhere-empty', 'elsewhere-live'];
const ELSEWHERE = ['elsewhere-empty', 'elsewhere-live'];

let editing = null;   // question key being changed
let whoisNote = null; // { text, kind } while looking up, or when the lookup found nothing
let nameError = '';

function cleanDomain(v) {
  return String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
}

// The questions, in order. `show` decides if it applies; `get` reads the answer.
function questions(s) {
  const p = s.plans || {}, d = s.domain || {}, ap = s.apple || {};
  return [
    {
      key: 'data', ask: 'Will your apps need to save information — like orders, sign-ups or lists?',
      get: () => p.data, set: (v) => ({ plans: { data: v, ...(p.merge ? {} : { merge: 'auto' }) } }),
      options: [
        { value: 'none', label: 'No — just web pages for now' },
        { value: 'cloudflare', label: 'Yes, simple things (forms, lists)', hint: 'Kept on Cloudflare, so there’s no extra account to open.', recommended: true },
        { value: 'railway', label: 'Yes, a real server or a bigger database', hint: `Adds an account at Railway: ${COST.railway.price.toLowerCase()}.` },
      ],
    },
    {
      key: 'ios', ask: 'Do you want to make iPhone apps?',
      get: () => p.ios, set: (v) => ({ plans: { ios: v } }),
      options: [
        { value: 'no', label: 'No' },
        { value: 'later', label: 'Maybe later', hint: 'Skip Apple for now. You can add it any time by opening ShipKit again.' },
        { value: 'now', label: 'Yes, set it up now', hint: 'Needs Apple’s developer membership: $99 a year, and Apple’s approval can take up to 2 days.' }, // VERIFY
      ],
    },
    {
      key: 'iosPath', ask: 'How should your iPhone apps be made?', show: () => p.ios === 'now',
      get: () => p.iosPath, set: (v) => ({ plans: { iosPath: v } }),
      options: [
        { value: 'expo', label: 'The simple way (Expo)', hint: 'Apple’s heavy building work happens online. Best for most people.', recommended: true },
        { value: 'native', label: 'Apple’s own tools (Swift and Xcode)', hint: 'For people who want to work in Xcode. Needs a very large download.' },
      ],
    },
    {
      key: 'owner', ask: 'Who will the iPhone app belong to?', show: () => p.ios === 'now',
      intro: 'This decides whose name Apple shows as the seller on the App Store, so it matters before you sign up with Apple.',
      get: () => ap.owner, set: (v) => ({ apple: { owner: v } }),
      options: Object.entries(OWNER).map(([value, o]) => ({ value, label: o.label, hint: o.hint })),
    },
    {
      key: 'situation', ask: 'Do you have your own web address (a domain, like yourname.com)?',
      get: () => d.situation, set: (v) => ({ domain: { situation: v } }),
      options: [
        { value: 'none', label: 'No, and I don’t need one now', hint: 'Projects get free addresses like myapp.yourname.workers.dev.' },
        { value: 'buy', label: 'No, but I’d like to buy one', hint: `${COST.domainBuy.price}, through Cloudflare. You choose the name later.` },
        { value: 'cloudflare', label: 'Yes, and it’s already on Cloudflare' },
        { value: 'elsewhere-empty', label: 'Yes, bought somewhere else, with nothing on it yet', hint: 'For example from GoDaddy or Namecheap, with no website or email using it.' },
        { value: 'elsewhere-live', label: 'Yes, and it has a website or email I use', hint: 'For example a Squarespace site, or email like you@yourdomain.com.' },
      ],
    },
    {
      key: 'domainName', ask: 'What is your domain?', type: 'text', show: () => OWN_DOMAIN.includes(d.situation),
      get: () => d.name,
    },
    {
      key: 'registrar', ask: 'Where did you buy it?', type: 'registrar', show: () => ELSEWHERE.includes(d.situation),
      get: () => d.registrar,
    },
    {
      key: 'dnsPlan', ask: 'Your website or email uses this domain. How careful should we be?', show: () => d.situation === 'elsewhere-live',
      get: () => d.dnsPlan, set: (v) => ({ domain: { dnsPlan: v } }),
      options: [
        { value: 'keep', label: 'Don’t touch it', recommended: true, hint: 'Your website and email stay exactly as they are. New projects get free web addresses you can link to from your site.' },
        { value: 'cloudflare', label: 'Move it to Cloudflare, carefully', hint: `Lets projects live at project.${d.name || 'yourdomain.com'}. ShipKit copies and double-checks every email record first. About 30 minutes, plus waiting.` },
      ],
    },
  ].filter((q) => !q.show || q.show());
}

function labelFor(q, v, s) {
  if (q.type === 'registrar') {
    const name = v === 'Other' ? 'a company not on this list' : v;
    return ((s.domain || {}).registrarFound) ? `Found for you: ${name}` : (v === 'Other' ? 'Somewhere else' : v);
  }
  if (q.type === 'text') return v;
  const o = (q.options || []).find((x) => x.value === v);
  return o ? o.label : v;
}

function costRows(s) {
  const p = s.plans || {}, d = s.domain || {};
  const rows = [COST.claude, COST.github, COST.cloudflare];
  if (p.data === 'cloudflare') rows.push(COST.cloudflareData);
  if (p.data === 'railway') rows.push(COST.railway);
  if (d.situation === 'buy') rows.push(COST.domainBuy);
  else if (OWN_DOMAIN.includes(d.situation) && d.dnsPlan !== 'keep') rows.push(COST.domainOwned);
  if (p.ios === 'now') {
    const owner = (s.apple || {}).owner;
    rows.push(owner === 'other' ? COST.appleOwner : owner === 'company' ? COST.appleCompany : COST.apple);
    if (p.iosPath === 'native') rows.push(COST.xcode); else if (p.iosPath === 'expo') rows.push(COST.expo);
  } else if (p.ios === 'later') rows.push(COST.appleLater);
  return rows;
}

function costTable(s) {
  const rows = costRows(s);
  const card = rows.filter((r) => r.card);
  const owner = (s.apple || {}).owner;
  const ownerPays = ((s.plans || {}).ios === 'now') && (owner === 'other' || owner === 'company');
  return h('div', { class: 'cost-box' },
    h('h3', null, 'What this will cost you'),
    h('table', { class: 'sk-table' },
      h('tbody', null, rows.map((r) => h('tr', null, h('td', null, r.what), h('td', { class: 'price' }, r.price))))),
    para({ class: 'sk-hint' }, card.length
      ? `Only ${card.map((r) => r.what.replace(/^A new /, 'the new ')).join(' and ')} will ask you for a card. Nothing else should — if a page asks, stop.`
      : `Nothing here asks you for a card${ownerPays ? ` — Apple asks ${owner === 'company' ? 'the company' : 'the business owner'} when they sign up` : ''}. If a page asks you for one, stop — you don’t need it.`));
}

// One time estimate for these answers, and what added the most to it.
function timeBox(ctx, s) {
  const view = ctx.view;
  const est = ctx.estimate();
  const without = (patch) => {
    const st2 = { ...s, plans: { ...(s.plans || {}), ...(patch.plans || {}) }, domain: { ...(s.domain || {}), ...(patch.domain || {}) } };
    return est.left - ctx.estimate({ ...view, state: st2 }).left;
  };
  const p = s.plans || {}, d = s.domain || {};
  const adds = [];
  const add = (mins, text) => { if (mins >= 10) adds.push(text.replace('{t}', formatMinutes(mins))); };
  if (p.ios === 'now') add(without({ plans: { ios: 'no' } }), 'iPhone apps add {t}, mostly waiting on Apple.');
  if (p.data === 'railway') add(without({ plans: { data: 'cloudflare' } }), 'Railway adds {t}.');
  if (d.situation && d.situation !== 'none') add(without({ domain: { situation: 'none' } }), d.dnsPlan === 'keep' ? 'Your domain adds {t}.' : 'Your domain adds {t}, plus waiting for Cloudflare.');
  return h('div', { class: 'time-box', role: 'status' },
    h('h3', null, 'How long this takes'),
    para(`${est.text.charAt(0).toUpperCase()}${est.text.slice(1)} of clicking for these choices.`),
    ...adds.map((t) => para({ class: 'sk-hint' }, t)));
}

export default {
  id: 'plans',
  title: 'What you’ll build',
  applies() { return true; },
  service: null,
  minutes() { return 4; },
  showsTime: true, // the time box below is this screen's one estimate

  render(ctx) {
    const s = st(ctx.view);
    const qs = questions(s);
    const out = [para({ class: 'lede' }, 'Your answers decide which steps you’ll see. One question at a time — you can change any answer later.')];

    const reveal = () => setTimeout(() => {
      const el = document.querySelector('.question.is-active');
      if (!el) return;
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const first = el.querySelector('input');
      if (first && !el.contains(document.activeElement)) first.focus({ preventScroll: true });
    }, 30);
    const answer = async (q, patch) => {
      await ctx.patch(patch);
      editing = null;
      ctx.rerender();
      reveal();
    };

    let activeShown = false;
    for (const q of qs) {
      const v = q.get();
      const isEditing = editing === q.key;
      if (v && !isEditing) {
        out.push(h('div', { class: 'answered' },
          h('div', null, h('span', { class: 'answered-q' }, q.key === 'registrar' && (s.domain || {}).registrarFound ? 'Where your domain’s name is held' : q.ask), h('span', { class: 'answered-a' }, labelFor(q, v, s))),
          button('Change', () => { editing = q.key; ctx.rerender(); reveal(); }, { kind: 'link' })));
        if (q.key === 'registrar' && (s.domain || {}).registrarFound) out.push(foundNote(v));
        continue;
      }
      out.push(renderQuestion(ctx, s, q, answer));
      activeShown = true;
      break;
    }

    if (!activeShown) out.push(callout('success', 'That’s everything. Check the costs below, then click Continue.'));

    const p = s.plans || {};
    out.push(details('More options (most people can skip these)', { open: false },
      choice({
        name: 'merge', label: 'When Claude finishes a change to your code…', value: p.merge || 'auto',
        options: [
          { value: 'auto', label: 'Add it once it works', hint: 'Fastest. Every version is kept, so anything can be undone.', recommended: true },
          { value: 'review', label: 'Show me first and wait for my OK' },
        ],
        onchange: async (v) => { await ctx.patch({ plans: { merge: v } }); },
      }),
      multiChoice({
        name: 'tools', label: 'Do you also use any of these? (optional)', values: p.tools || [],
        options: [
          { value: 'claude-app', label: 'The Claude app (chat)' },
          { value: 'cursor', label: 'Cursor' },
          { value: 'codex', label: 'OpenAI Codex' },
          { value: 'gemini', label: 'Gemini CLI' },
        ],
        onchange: async (vals) => { await ctx.patch({ plans: { tools: vals } }); },
      })));

    out.push(timeBox(ctx, s));
    out.push(costTable(s));
    return h('div', null, ...out);
  },

  canContinue(view) {
    const s = st(view);
    const missing = questions(s).find((q) => !q.get());
    if (missing) return `Please answer: “${missing.ask}”`;
    return true;
  },
};

// After "Not sure — find out for me": what was found, without alarming anyone who only knows
// the company that runs their website.
function foundNote(found) {
  const where = found === 'Other' ? 'a company that isn’t on ShipKit’s list' : found;
  return callout('info', `Your domain’s name is held at ${where}.`,
    para('That’s often set up by whoever built your website, and your website itself can be with a different company — that’s normal.'),
    para(found === 'Other' ? 'You don’t need to log in anywhere now.' : `You don’t need to log in to ${found} now.`));
}

function renderQuestion(ctx, s, q, answer) {
  const d = s.domain || {};
  const wrap = (...kids) => h('section', { class: 'question is-active' }, ...kids);

  if (q.type === 'text') {
    const field = textField({
      name: 'domain-name', label: q.ask, value: d.name || '', placeholder: 'yourname.com',
      hint: 'Just the name, like lindaspottery.com. Press Return when done.',
      onchange: async (raw) => {
        const v = cleanDomain(raw);
        if (!v) return;
        if (!DOMAIN_RE.test(v)) { nameError = 'That doesn’t look like a web address. It should look like yourname.com.'; ctx.rerender(); return; }
        nameError = '';
        await answer(q, { domain: { name: v } });
      },
    });
    return wrap(
      ctx.level === 'new' ? para('Your ', term(...GLOSSARY.domain), ' is the part after www. — for example lindaspottery.com.') : null,
      field,
      nameError ? para({ class: 'sk-err', role: 'alert' }, nameError) : null,
      h('div', { class: 'sk-row' }, button('OK', () => {}, { kind: 'secondary' })));
  }

  if (q.type === 'registrar') {
    const options = REGISTRARS.map((r) => ({ value: r, label: r === 'Squarespace' ? 'Squarespace (or Google Domains)' : r === 'Other' ? 'Somewhere else' : r }));
    options.push({ value: '__unsure', label: 'Not sure — find out for me', hint: 'ShipKit looks it up in the public records. Nothing is changed.' });
    return wrap(
      ctx.level === 'new' ? para('This is the company you pay each year to keep the name — usually where you bought it. It may not be the company that runs your website. ShipKit uses this to show you the right buttons later.') : null,
      choice({
        name: 'registrar', label: q.ask, value: d.registrar || null, options,
        onchange: async (v) => {
          if (v !== '__unsure') { whoisNote = null; await answer(q, { domain: { registrar: v, registrarFound: false } }); return; }
          whoisNote = { kind: 'info', text: 'Looking it up…' };
          ctx.rerender();
          let found;
          try { found = ((await ctx.call('domain.whois', { domain: d.name })) || {}).registrar || ''; } catch { found = ''; }
          if (found) {
            whoisNote = null;
            await answer(q, { domain: { registrar: found, registrarFound: true } });
          } else {
            whoisNote = { kind: 'pending', text: 'The public records didn’t say. Choose “Somewhere else” for now — the domain step shows steps that work anywhere. Your domain company’s emails or bills will also tell you.' };
            ctx.rerender();
          }
        },
      }),
      whoisNote ? callout(whoisNote.kind, whoisNote.text) : null);
  }

  return wrap(
    q.intro ? para(q.intro) : null,
    q.key === 'situation' && ctx.level === 'new' ? para('A ', term(...GLOSSARY.domain), ' is optional. Projects work fine without one.') : null,
    choice({ name: q.key, label: q.ask, value: q.get() || null, options: q.options, onchange: (v) => answer(q, q.set(v)) }));
}
