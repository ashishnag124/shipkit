// Step: Email sending, with Resend. Parts: make the account → paste an API key (checked for
// real) → sending from their own domain → an optional test email. The shell's Continue runs
// the `email` check (the key works); sending from their domain is its own check
// (`emaildomain`), shown on Save & finish as connected, waiting or not working.
// Domain cases:
//   no domain       — nothing to set up; Resend only sends test emails to their own address.
//   Cloudflare-run  — one button, a confirmation listing every record, then main adds them.
//   anything else   — nothing is changed; a helper adds Resend's records where the domain is managed.
import { h, para, term, callout, secretField, button, externalLink, jobPanel, textField, code, details } from '../ui.js';
import { st, isVerified, counter, part, asyncButton, checkNow, autoCheck, lastCheck, forgetCheck } from './_shared.js';
import { COST, EMAIL_RECORDS } from '../copy.js';

const TEST_SENDER = 'onboarding@resend.dev';
const JOB = 'email-domain';
const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

// Screen-only memory (kept across re-renders, not saved).
const ui = { keyTries: 0, domainTries: 0, confirm: false, lookup: null, lookedUp: false, testTo: '', testErr: '', sent: null };

const onCloudflare = (d) => ['buy', 'cloudflare', 'elsewhere-empty'].includes(d.situation) || (d.situation === 'elsewhere-live' && d.dnsPlan === 'cloudflare');
const hasDomain = (d) => !!d.situation && d.situation !== 'none' && !!d.name && !(d.situation === 'buy' && !d.purchased);
// Same rule as main (src/main/core/email.js cloudflareReady): ShipKit may add the records itself.
const cloudflareReady = (view, d) => onCloudflare(d) && isVerified(view, 'domain') && /^[a-f0-9]{32}$/.test(d.zoneId || '') && !!(view.secrets || {}).CLOUDFLARE_DNS_API_TOKEN;
const sendsFromDomain = (view, em) => isVerified(view, 'emaildomain') && em.domainStatus === 'verified' && !!em.domain;

function accountPart(view, n) {
  const saved = !!(view.secrets || {}).RESEND_API_KEY;
  return part('Make your Resend account', saved, saved ? '' : n.list([
    // VERIFY: resend.com/signup and the confirmation email (2026-12-07, not tried with a real sign-up).
    h('span', null, 'Open ', externalLink('resend.com', 'https://resend.com/signup'), ' and sign up with your email address. Already have an account? Click ', h('b', null, 'Log in'), ' there instead.'),
    'Resend emails you a link to confirm your address. Click it, then come back to this ShipKit window.',
  ]));
}

function keyPart(ctx, view, n) {
  const saved = !!(view.secrets || {}).RESEND_API_KEY;
  const works = isVerified(view, 'email');
  // A new key is checked once by itself; the same real check as the button below.
  if (saved && !works) autoCheck(ctx, 'email', `email:${ui.keyTries}`);
  return part('Make an API key and paste it here', works,
    h('p', null, 'An ', term('API key'), ' lets your apps — and Claude — send email through your Resend account.'),
    saved ? '' : n.list([ // VERIFY click path against resend.com (docs checked 2026-12-07)
      'In Resend, click **API Keys** in the menu on the left.',
      'Click **Create API Key**. Name it **ShipKit**.',
      'Under **Permission**, choose **Full access**. ShipKit needs it to add your domain at Resend and check it; **Sending access** can only send.',
      'Click **Add**. Resend shows the key only once: click **Copy**.',
      'Paste it below and click **Save securely**.',
    ]),
    secretField({
      name: 'RESEND_API_KEY', label: 'Resend API key', present: saved,
      hint: 'It starts with re_. To paste, click in the box, then hold the Command key and press V.',
      onsaved: async () => { ui.keyTries += 1; forgetCheck('email'); ui.sent = null; await ctx.refresh(); ctx.rerender(); },
    }),
    saved && !works ? checkNow(ctx, 'email', 'Check the key') : '');
}

// ---------- sending from their own domain ----------

function recordsTable(records) {
  return h('table', { class: 'sk-table' },
    h('thead', null, h('tr', null, h('th', null, 'Type'), h('th', null, 'Name'), h('th', null, 'Value'))),
    h('tbody', null, ...records.map((r) => h('tr', null,
      h('td', null, r.type, r.priority !== undefined ? h('small', null, ` (priority ${r.priority})`) : ''),
      h('td', null, code(r.name || '@')),
      h('td', { class: 'sk-values' }, code(r.value))))));
}

// Runs the sending-domain check again (the result shows in the part itself, never as an
// amber box inside a calm wait).
function recheckDomain(ctx) {
  return asyncButton('Check again', async () => {
    ui.domainTries += 1;
    forgetCheck('emaildomain');
    await ctx.refresh();
    ctx.rerender();
  }, { busyLabel: 'Checking…' });
}

// The confirmation screen: exactly what will be added, before anything changes.
function confirmBlock(ctx, name) {
  return h('div', { class: 'sk-sub' },
    h('h4', { class: 'sk-subhead' }, 'Before anything changes'),
    h('p', null, `ShipKit will add ${name} to your Resend account, then add these three records to ${name}’s address book on Cloudflare (its `, term('DNS'), '):'),
    h('table', { class: 'sk-table' },
      h('thead', null, h('tr', null, h('th', null, 'Name'), h('th', null, 'Type'), h('th', null, 'What it’s for'))),
      h('tbody', null, ...EMAIL_RECORDS.map((r) => h('tr', null,
        h('td', { class: 'sk-values' }, `${r.name}.${name}`),
        h('td', null, r.type),
        h('td', null, `${r.what(name)} (${r.tech}).`))))),
    para('These are new records next to the ones you have. ShipKit doesn’t change or delete anything: not your website, not ', h('b', null, name), ' itself, and not your own email if you have one at ', name, '.'),
    para('If a record with one of these names is already there, ShipKit stops and tells you. If Resend asks for anything not on this list, ShipKit stops before changing your domain.'),
    para({ class: 'sk-hint' }, 'ShipKit doesn’t add an email policy for your whole domain (called DMARC). Resend suggests one once sending works — Claude can help with that later.'),
    h('div', { class: 'sk-row' },
      button('Yes, add these records', async () => {
        await ctx.call('email.setupDomain', { confirmed: true, restart: true });
        ui.confirm = false;
        await ctx.refresh();
        ctx.rerender();
      }, { kind: 'primary' }),
      button('Not now', () => { ui.confirm = false; ctx.rerender(); }, { kind: 'secondary' })));
}

function cloudflareCase(ctx, view, name, em) {
  const title = 'Sending from your own address';
  if (sendsFromDomain(view, em)) return part(title, true, para(`Your apps can send email from addresses like hello@${name}.`));
  const job = ((view.jobs || {})[JOB]) || { state: 'none' };
  const start = () => { ui.confirm = true; ctx.rerender(); };
  if (ui.confirm) return part(title, false, confirmBlock(ctx, name));
  if (job.state === 'running' || job.state === 'failed') {
    return part(title, false, jobPanel({
      key: JOB,
      start: (opts) => ctx.call('email.setupDomain', { confirmed: true, ...(opts || {}) }),
      labels: { start: `Set up ${name} for sending email`, running: `Setting up ${name} for sending email…`, done: '', failed: `${name} isn’t set up for sending yet`, retry: 'Try again', count: false, unchanged: 'ShipKit never replaces or deletes a record on your domain.' },
      small: true, // the shell's Continue stays the one filled button: this part is optional
      onDone: async () => { ui.domainTries += 1; forgetCheck('emaildomain'); await ctx.refresh(); ctx.rerender(); },
    }));
  }
  if (em.domainId && em.domain === name) {
    autoCheck(ctx, 'emaildomain', `emaildomain:${ui.domainTries}`);
    const r = lastCheck('emaildomain');
    if (!r) return part(title, false, para('Checking with Resend…'));
    if (r.ok) return part(title, true, para(`Your apps can send email from addresses like hello@${name}.`));
    if ((r.items || []).some((i) => i.waiting)) {
      return part(title, false, callout('wait', 'Waiting for Resend to see the new records — usually minutes, can take longer.',
        para('ShipKit added them. There’s nothing more for you to do: carry on, and ShipKit checks again when you come back to this step or save at the end.'),
        recheckDomain(ctx)));
    }
    // Not a wait: something to fix (a clash, a failure at Resend). Never hidden.
    const bad = (r.items || []).filter((i) => i.status === 'bad').map((i) => para(i.text));
    return part(title, false, callout('attention', `${name} isn’t set up for sending yet`, em.problem ? para(em.problem) : bad,
      h('div', { class: 'sk-row' }, button('Try again', start, { kind: 'secondary' }))));
  }
  return part(title, false,
    para(`So emails can come from addresses like hello@${name}, Resend needs a few records added to ${name}. Because Cloudflare runs ${name} for you, ShipKit can add them — you’ll see exactly what first.`),
    em.problem ? callout('attention', 'Last time this didn’t finish', para(em.problem)) : '',
    h('div', { class: 'sk-row' }, button(`Set up ${name} for sending email`, start, { kind: 'secondary' })));
}

function elsewhereCase(ctx, view, d, em) {
  const name = d.name;
  const title = 'Sending from your own address';
  if (onCloudflare(d)) {
    // On its way to Cloudflare: nothing to do here until the Your domain step is finished.
    return part(title, false,
      para(`Once ${name} is run by Cloudflare and connected in the Your domain step, come back here: ShipKit can then set it up for sending in one click.`),
      para(`Until then, Resend only sends test emails, from ${TEST_SENDER} to the address you signed up to Resend with.`),
      button('Go to Your domain', () => ctx.goto('domain'), { kind: 'link' }));
  }
  if (sendsFromDomain(view, em)) return part(title, true, para(`Your apps can send email from addresses like hello@${name}.`));
  const reg = d.registrar && !['Other', 'Cloudflare'].includes(d.registrar) ? d.registrar : '';
  const found = em.domainId && em.domain === name;
  if (found && !ui.lookedUp) {
    ui.lookedUp = true;
    ctx.call('email.domain').then((r) => { ui.lookup = r; ctx.rerender(); }).catch(() => {});
    autoCheck(ctx, 'emaildomain', `emaildomain:${ui.domainTries}`);
  }
  const r = lastCheck('emaildomain');
  const n = counter();
  return part(title, false,
    para(`ShipKit doesn’t change anything on ${name}. To send from an address like hello@${name}, a few records need adding where ${name} is managed${reg ? ` (at ${reg})` : ''}. That’s a job for whoever looks after your domain or website, and it can wait: you can finish this later — ask whoever manages your domain.`),
    para(`Until then, Resend only sends test emails, from ${TEST_SENDER} to the address you signed up to Resend with.`),
    found && r && !r.ok ? callout('wait', 'Not verified yet',
      para('Resend hasn’t seen the records yet. Once they have been added, click Check again.'),
      recheckDomain(ctx)) : '',
    details('For a helper: the records Resend needs', { open: false, key: 'email-helper' },
      n.list([ // VERIFY Resend's dashboard wording (docs checked 2026-12-07)
        `In Resend, click **Domains** → **Add domain**, type **${name}** and click **Add**.`,
        `Resend lists the records to add: a TXT record at resend._domainkey and two records (MX and TXT) at send — none on ${name} itself. Add them where ${name}’s DNS is managed. Don’t change or remove any record that is already there.`,
        'Click **Look it up at Resend** below: ShipKit shows the same records here, with Copy buttons, and keeps checking them.',
      ]),
      asyncButton('Look it up at Resend', async () => {
        ui.lookup = await ctx.call('email.domain');
        ui.domainTries += 1;
        forgetCheck('emaildomain');
        await ctx.refresh();
        ctx.rerender();
      }, { busyLabel: 'Looking…' }),
      ui.lookup && !ui.lookup.found ? para(`Resend doesn’t have ${name} yet — add it there first (line 1 above).`) : '',
      ui.lookup && ui.lookup.found && ui.lookup.records.length ? recordsTable(ui.lookup.records) : ''));
}

function domainPart(ctx, view) {
  const s = st(view);
  const d = s.domain || {};
  const em = s.email || {};
  if (!hasDomain(d)) {
    return part('Sending from your own address', false,
      para(`You don’t have your own domain set up, so for now Resend only sends test emails: from ${TEST_SENDER}, and only to the address you signed up to Resend with. That’s enough to try things out.`),
      para('To email other people, your apps need a domain. You can add one any time: open ShipKit again and change your answer in What you’ll build.'));
  }
  return cloudflareReady(view, d) ? cloudflareCase(ctx, view, d.name, em) : elsewhereCase(ctx, view, d, em);
}

// ---------- the optional test email (sends one real email, only on a click) ----------

function testPart(ctx, view) {
  const em = st(view).email || {};
  const own = sendsFromDomain(view, em);
  const from = own ? `test@${em.domain}` : TEST_SENDER;
  return part('Send yourself a test email (optional)', !!ui.sent,
    para(own
      ? `This sends one real email from ${from} to the address you type.`
      : `This sends one real email from ${TEST_SENDER}, Resend’s test address. Until your own domain is set up, Resend only sends it to the address you signed up to Resend with.`),
    textField({
      name: 'email-test-to', label: own ? 'Send it to' : 'The email address you signed up to Resend with', value: ui.testTo, placeholder: 'you@example.com', type: 'email',
      onchange: (v) => { ui.testTo = v; },
    }),
    ui.testErr ? callout('attention', ui.testErr) : '',
    ui.sent ? callout('success', 'Resend accepted the test email — check your inbox',
      para(`It’s on its way to ${ui.sent.to}. It usually arrives within a minute; if not, look in your spam folder. ShipKit can’t see your inbox, so it can’t tell you it arrived.`)) : '',
    asyncButton(ui.sent ? 'Send another real test email' : 'Send one real test email', async () => {
      const to = String(ui.testTo || '').trim();
      ui.testErr = ''; ui.sent = null;
      if (!EMAIL_RE.test(to)) { ui.testErr = 'Type an email address first, like you@example.com.'; ctx.rerender(); return; }
      try { ui.sent = await ctx.call('email.test', { to }); } catch (e) { ui.testErr = (e && e.message) || 'Resend didn’t accept the test email.'; }
      ctx.rerender();
    }, { busyLabel: 'Sending…' }));
}

export default {
  id: 'email',
  title: 'Email sending',
  applies(view) { return ((st(view).plans || {}).email) === 'yes'; },
  service: 'email',
  doneWord: 'connected',
  minutes(view) { return isVerified(view, 'email') ? 0 : 10; },
  // Ready once the key has passed its real check; the shell then checks it again for the ✓.
  ready(view) { return isVerified(view, 'email'); },
  // While the confirmation is on screen its buttons are the only main ones (the shell shows Back).
  get ownActions() { return ui.confirm; },

  render(ctx) {
    const { view } = ctx;
    const n = counter();
    return h('div', { class: 'sk-step' },
      h('p', null, term('Resend', 'a service that sends the emails your apps write'),
        ' sends email for your apps — like sign-in links, order confirmations or “you have a new order” messages. It doesn’t touch your own email or inbox.'),
      callout('money', h('b', null, 'Cost. '), `${COST.email.price}. No card needed. ShipKit and Claude will ask you before anything would cost money.`),
      accountPart(view, n),
      keyPart(ctx, view, n),
      isVerified(view, 'email') ? domainPart(ctx, view) : '',
      isVerified(view, 'email') ? testPart(ctx, view) : '');
  },
};
