// Step: Your domain. Paths (HANDOFF §5 item 7):
//   keep  — live domain, "Don't touch it": confirmation only; the choice is saved.
//   buy   — Cloudflare Registrar, price confirmed first, then Part 2.
//   cloudflare — already on Cloudflare: Part 2 only.
//   elsewhere-empty — Part 1 (move the address book) → wait → Part 2 once the nameserver check passes.
//   move  — live domain, "Move carefully": snapshot → add → compare → confirm → switch → test email → Part 2.
// The shell's Continue runs check_setup.sh domain. For "keep" that check passes only
// when the domain name is saved and the choice is "left as it is" — nothing else to verify.
import { h, para, term, callout, choice, textField, secretField, button, externalLink } from '../ui.js';
import { st, isVerified, rich, counter, part, asyncButton, problem } from './_shared.js';

const DOMAIN_RE = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/i;
const cleanDomain = (v) => String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');

// Registrar click paths. Taken from legacy references/domain-dns.md and the round-2
// window, with GoDaddy's "Domain Portfolio" wording from HANDOFF §5. Re-verify.
const REG = {
  GoDaddy: {
    site: ['godaddy.com', 'https://www.godaddy.com'],
    open: (d) => `Sign in and go to **Domain Portfolio**. Click **${d}**, then **DNS**.`,
    dnssec: 'On that DNS page, look for **DNSSEC**. If it\'s on, turn it off.',
    ns: 'On the same DNS page, open **Nameservers** → **Change Nameservers** → choose **I\'ll use my own nameservers**. Paste the two Cloudflare nameservers, one in each box, and click **Save**. GoDaddy shows a warning: click **Continue**. It may email you a verification code — type it in.',
  },
  Squarespace: {
    site: ['account.squarespace.com/domains', 'https://account.squarespace.com/domains'],
    open: (d) => `Sign in and click **${d}**.`,
    dnssec: 'On the domain\'s page, look for **DNSSEC**. If it\'s on, turn it off.',
    ns: 'Click **DNS** → **Domain Nameservers** → **Use Custom Nameservers**. Enter both Cloudflare nameservers and click **Save**.',
  },
  Namecheap: {
    site: ['namecheap.com', 'https://www.namecheap.com'],
    open: (d) => `Sign in, go to **Domain List**, and click **Manage** next to **${d}**.`,
    dnssec: 'Open the **Advanced DNS** tab. If **DNSSEC** is on, switch it off.',
    ns: 'Go back to **Domain List** → **Manage**, find **Nameservers**, and choose **Custom DNS**. Enter both Cloudflare nameservers and click the green check mark.',
  },
  Porkbun: {
    site: ['porkbun.com', 'https://porkbun.com'],
    open: (d) => `Sign in, go to **Domain Management**, and open **Details** for **${d}**.`,
    dnssec: 'In that panel, find **DNSSEC**. If any records are listed there, remove them.',
    ns: 'In the same panel, find **Authoritative Nameservers** → **Edit**. Replace what\'s there with the two Cloudflare nameservers and click **Submit**.',
  },
  Other: {
    site: null,
    open: (d) => `Sign in where you bought **${d}** and open that domain's settings.`,
    dnssec: 'Look for **DNSSEC**. If it\'s on, turn it off.',
    ns: 'Look for **Nameservers** (sometimes under **DNS settings**). Choose **custom** nameservers, enter both Cloudflare nameservers, and save.',
  },
};
const REG_NAMES = ['GoDaddy', 'Squarespace', 'Namecheap', 'Porkbun', 'Other'];

// Screen-only memory (kept across re-renders, not saved).
const ui = {
  nsAuto: new Set(), // domains whose nameservers were looked up automatically once
  ns: new Map(), // domain → { nameservers, onCloudflare } | { error }
  cmp: new Map(), // domain → dns.compare result
  buy: { name: '', price: '', confirmed: false },
  regPicker: false,
  zoneErr: '',
  nameErr: '',
  emailLate: false,
};

function pathOf(d) {
  if (d.situation === 'elsewhere-live') return d.dnsPlan === 'cloudflare' ? 'move' : 'keep';
  return d.situation; // buy | cloudflare | elsewhere-empty
}

function nameField(ctx, d, label = 'Your domain name') {
  return h('div', null,
    textField({
      label, value: d.name || '', placeholder: 'example.com',
      hint: 'Just the name, like lindaspottery.com — no "www".',
      onchange: async (v) => {
        const name = cleanDomain(v);
        if (!DOMAIN_RE.test(name)) { ui.nameErr = 'That doesn\'t look like a domain name. Example: lindaspottery.com'; ctx.rerender(); return; }
        ui.nameErr = '';
        await ctx.patch({ domain: { name } });
        ctx.rerender();
      },
    }),
    ui.nameErr ? callout('warning', ui.nameErr) : '');
}

// ---------- registrar ----------
function registrarPart(ctx, d) {
  const reg = d.registrar && d.registrar !== 'Cloudflare' ? d.registrar : '';
  if (reg && !ui.regPicker) {
    return h('p', { class: 'sk-muted' }, `Your domain is registered at ${reg}. `,
      button('Not right? Change it', () => { ui.regPicker = true; ctx.rerender(); }, { kind: 'link' }));
  }
  return h('div', null,
    h('p', { class: 'sk-q' }, 'Where did you buy ', h('b', null, d.name), '?'),
    choice({
      name: 'domain-registrar', value: reg || null,
      options: REG_NAMES.map((r) => ({ value: r, label: r === 'Other' ? 'Somewhere else' : r })),
      onchange: async (v) => { ui.regPicker = false; await ctx.patch({ domain: { registrar: v } }); ctx.rerender(); },
    }),
    asyncButton('Not sure — find out for me', async (out) => {
      const r = await ctx.call('domain.whois', { domain: d.name });
      if (r.registrar && r.registrar !== 'Cloudflare') {
        ui.regPicker = false;
        await ctx.patch({ domain: { registrar: r.registrar } });
        ctx.rerender();
      } else {
        out.replaceChildren(callout('info', 'We couldn\'t tell from the public records. Look for a yearly renewal email for this domain — it says which company it\'s from. If you can\'t find one, choose "Somewhere else".'));
      }
    }, { busyLabel: 'Looking it up…' }));
}

// ---------- nameserver check (read-only dig) ----------
function nsState(d) { return ui.ns.get(d.name); }
async function runNs(ctx, d) {
  try { ui.ns.set(d.name, await ctx.call('domain.nameservers', { domain: d.name })); } catch (e) { ui.ns.set(d.name, { error: e.message }); }
}
function autoNs(ctx, d) {
  if (!d.name || ui.nsAuto.has(d.name)) return;
  ui.nsAuto.add(d.name);
  runNs(ctx, d).then(() => ctx.rerender());
}
function nsActive(view, d) {
  const r = nsState(d);
  return isVerified(view, 'domain') || !!(r && r.onCloudflare);
}
function nsCheckBlock(ctx, d) {
  const r = nsState(d);
  let result = '';
  if (r && r.error) result = problem(r);
  else if (r && r.onCloudflare) result = callout('success', `${d.name} is now run by Cloudflare.`);
  else if (r) {
    result = callout('pending',
      h('b', null, 'Waiting for Cloudflare (usually under an hour, sometimes longer).'),
      h('p', null, 'You don\'t need to keep ShipKit open. Press ', h('b', null, 'Finish this later'),
        ' below. When you come back, ShipKit brings you to this step and checks again. Cloudflare also emails you when your domain is active.'),
      r.nameservers && r.nameservers.length ? h('p', { class: 'sk-muted' }, `Right now the internet still sees: ${r.nameservers.join(', ')}`) : '');
  }
  return h('div', { class: 'sk-check' },
    asyncButton('Check nameservers now', async () => { await runNs(ctx, d); ctx.rerender(); }, { busyLabel: 'Checking…' }),
    result);
}

// ---------- shared step lists ----------
function addToCloudflareSteps(d) {
  return [
    h('span', null, 'Open ', externalLink('Cloudflare', 'https://dash.cloudflare.com'), ' and click ', h('b', null, 'Add a domain'), ' (it may say ', h('b', null, 'Add'), ' → ', h('b', null, 'Connect a domain'), ').'),
    `Type **${d.name}**, keep **Quick scan for DNS records** selected, and continue.`,
    'Choose the **Free** plan.',
    h('span', null, 'Cloudflare shows two ', term('nameservers', 'The two addresses that tell the internet which company runs your domain\'s address book.'),
      ', like ', h('i', null, 'ada.ns.cloudflare.com'), '. Leave that page open — you\'ll need them in a moment.'),
  ];
}

function switchSteps(d) {
  const reg = REG[d.registrar] || REG.Other;
  const open = reg.site
    ? h('span', null, 'Open ', externalLink(reg.site[0], reg.site[1]), '. ', rich(reg.open(d.name)))
    : reg.open(d.name);
  return [
    open,
    h('span', null, rich('**Turn off DNSSEC first.** '),
      term('DNSSEC', 'A security seal on your domain\'s address book. It must be off while the address book moves, or the domain stops working.'),
      ': ', rich(reg.dnssec), ' If you had to turn it off, wait a few hours before the next step so the change settles.'),
    h('span', null, rich('**Change the nameservers.** '), rich(reg.ns)),
    'Back on the Cloudflare page, click **Check nameservers now**.',
  ];
}

// ---------- Part 2: the DNS token and Zone ID ----------
function part2(ctx, view, d, n) {
  const saved = !!(view.secrets && view.secrets.CLOUDFLARE_DNS_API_TOKEN);
  return part('Part 2 — let Claude add web addresses for you', saved && !!d.zoneId,
    h('p', null, `So Claude can put projects at addresses like project.${d.name}, it needs a `,
      term('token', 'A long password for one tool. This one can only edit the address book of this one domain — nothing else, and no payments.'), '.'),
    n.list([
      h('span', null, 'Open ', externalLink('Cloudflare → API Tokens', 'https://dash.cloudflare.com/profile/api-tokens'), ' and click ', h('b', null, 'Create Token'), '.'),
      'Next to **Edit zone DNS**, click **Use template**.',
      `Under **Zone Resources**, keep "Include → Specific zone" and pick **${d.name}**. (Not in the list? Your domain isn't active on Cloudflare yet — come back later.)`,
      'Click **Continue to summary** → **Create Token** → **Copy**, and paste it below. It is saved privately on this Mac and never shown again.',
    ]),
    secretField({
      name: 'CLOUDFLARE_DNS_API_TOKEN', label: 'Cloudflare DNS token', present: saved,
      hint: 'Paste with ⌘V.',
      onsaved: async () => { await ctx.refresh(); ctx.rerender(); },
    }),
    n.list([`In Cloudflare, click **${d.name}**. On its **Overview** page, the right-hand column shows **Zone ID** — click **Copy** and paste it below. (This one isn't a secret.)`]),
    textField({
      label: 'Zone ID', value: d.zoneId || '', placeholder: '32 letters and numbers',
      onchange: async (v) => {
        const id = String(v || '').trim();
        if (id && !/^[a-f0-9]{32}$/i.test(id)) { ui.zoneErr = 'A Zone ID is 32 letters and numbers. Copy it again with the Copy button next to it.'; ctx.rerender(); return; }
        ui.zoneErr = '';
        await ctx.patch({ domain: { zoneId: id } });
        ctx.rerender();
      },
    }),
    ui.zoneErr ? callout('warning', ui.zoneErr) : '');
}

function protectField(ctx, d) {
  return textField({
    label: 'Anything on this domain Claude must never touch? (optional)',
    value: d.protect || '', placeholder: 'e.g. my Squarespace website and my Google email',
    onchange: async (v) => { await ctx.patch({ domain: { protect: String(v || '').trim() } }); },
  });
}

// ---------- paths ----------
function renderKeep(ctx, d) {
  if (d.dnsPlan !== 'keep' && !ui.keepSaving) {
    ui.keepSaving = true; // the "don't touch" choice is always saved
    ctx.patch({ domain: { dnsPlan: 'keep' } }).finally(() => { ui.keepSaving = false; });
  }
  const name = d.name || 'your domain';
  return [
    d.name ? '' : nameField(ctx, d),
    callout('success', h('b', null, `Nothing to change. Your website and email on ${name} stay exactly as they are.`)),
    h('p', null, 'New projects get free addresses like ', h('i', null, 'myapp.yourname.workers.dev'),
      ', which you can link to from your website. If a project ever needs an address like ', h('i', null, `shop.${name}`),
      `, Claude will give you one exact setting to add at ${d.registrar && d.registrar !== 'Other' ? d.registrar : 'the company you bought it from'}, step by step.`),
    protectField(ctx, d),
    para('This choice is saved in Claude\'s memory, so Claude leaves your domain alone. Press Continue.'),
    button('I\'d rather move it to Cloudflare after all', () => ctx.goto('plans'), { kind: 'link' }),
  ];
}

function renderBuy(ctx, view, d, n) {
  const out = [];
  if (!d.purchased) {
    out.push(
      callout('money', h('b', null, 'This costs money. '), 'A .com name usually costs about $10–15 a year. Cloudflare charges what it pays, with no markup. You\'ll see the exact price — and agree to it — before you pay.'),
      part('Find a name', false, n.list([
        h('span', null, 'Open ', externalLink('Cloudflare', 'https://dash.cloudflare.com'), ' and click ', h('b', null, 'Domain Registration'), ' → ', h('b', null, 'Register Domains'), ' (on the left).'),
        'Search for the name you want and look at the price per year. **Don\'t buy yet.**',
      ])));
    const b = ui.buy;
    const confirmBtn = button('Yes, I\'m happy to pay this', () => {
      const name = cleanDomain(b.name);
      if (!DOMAIN_RE.test(name) || !String(b.price).trim()) { ui.nameErr = 'Type the name and the yearly price first.'; ctx.rerender(); return; }
      ui.nameErr = ''; b.name = name; b.confirmed = true; ctx.rerender();
    }, { kind: 'primary' });
    out.push(part('Before you pay', b.confirmed,
      textField({ label: 'The name you picked', value: b.name, placeholder: 'example.com', onchange: (v) => { b.name = v; } }),
      textField({ label: 'Price per year that Cloudflare shows', value: b.price, placeholder: 'e.g. $10.44', onchange: (v) => { b.price = v; } }),
      ui.nameErr ? callout('warning', ui.nameErr) : '',
      b.confirmed ? callout('success', `OK — ${b.name} for ${b.price} a year.`) : confirmBtn));
    if (b.confirmed) {
      out.push(part('Buy it', false,
        n.list([
          `Back on Cloudflare, buy **${b.name}**. Cloudflare asks for a card here — that's expected for this purchase only.`,
          'Leave **auto-renew** on, so you don\'t lose the name next year.',
        ]),
        button('I\'ve bought it', async () => { await ctx.patch({ domain: { name: b.name, purchased: true } }); ctx.rerender(); }, { kind: 'primary' })));
    }
    return out;
  }
  out.push(callout('success', `You own ${d.name}, and Cloudflare already runs its address book.`), part2(ctx, view, d, n));
  return out;
}

function renderEmpty(ctx, view, d, n) {
  if (!d.name) return [nameField(ctx, d)];
  autoNs(ctx, d);
  const active = nsActive(view, d);
  const out = [
    h('p', null, `Your domain stays registered where it is. Only its `,
      term('DNS', 'The internet\'s address book: it says where your domain\'s website and email live.'),
      ' moves to Cloudflare, so Claude can give projects addresses like ', h('i', null, `project.${d.name}`), '.'),
  ];
  if (active) {
    out.push(part('Part 1 — move the address book to Cloudflare', true, callout('success', `${d.name} is now run by Cloudflare.`)));
    out.push(part2(ctx, view, d, n));
    return out;
  }
  const godaddyTip = d.registrar === 'GoDaddy'
    ? h('details', { class: 'sk-mini' }, h('summary', null, 'Cloudflare listed records that point to GoDaddy?'),
      para('GoDaddy adds two placeholder records to unused domains (one for the domain itself and one for www) that only show its "parked domain" page. You can delete both in Cloudflare\'s list.'))
    : '';
  out.push(part('Part 1 — move the address book to Cloudflare (do this now)', false,
    n.list(addToCloudflareSteps(d)),
    godaddyTip,
    registrarPart(ctx, d),
    d.registrar ? n.list(switchSteps(d)) : '',
    d.registrar ? nsCheckBlock(ctx, d) : ''));
  out.push(h('p', { class: 'sk-muted' }, 'Part 2 appears here once Cloudflare is running your domain.'));
  return out;
}

const RESULT_TEXT = {
  same: '✓ Same',
  none: '— Not used',
  missing: 'Missing at Cloudflare',
  different: 'Different at Cloudflare',
  'proxied?': 'Needs DNS only (see below)',
};
const EMAIL_ROW = (r) => r.type === 'MX' || r.type === 'TXT';

function snapshotTable(snap) {
  return h('table', { class: 'sk-table' },
    h('thead', null, h('tr', null, h('th', null, 'Record'), h('th', null, 'Right now'))),
    h('tbody', null, ...(snap.records || []).map((r) => h('tr', null,
      h('td', null, r.label, h('br'), h('small', null, r.name)),
      h('td', { class: 'sk-values' }, r.values.length ? r.values.join('\n') : '(none)')))));
}

function compareTable(cmp) {
  return h('table', { class: 'sk-table' },
    h('thead', null, h('tr', null, h('th', null, 'Record'), h('th', null, 'Right now'), h('th', null, 'At Cloudflare'), h('th', null, 'Result'))),
    h('tbody', null, ...cmp.rows.map((r) => h('tr', { class: `sk-r-${r.result === 'same' || r.result === 'none' ? 'ok' : 'bad'}` },
      h('td', null, r.label, h('br'), h('small', null, r.name)),
      h('td', { class: 'sk-values' }, r.before.length ? r.before.join('\n') : '(none)'),
      h('td', { class: 'sk-values' }, r.cloudflare.length ? r.cloudflare.join('\n') : '(none)'),
      h('td', null, RESULT_TEXT[r.result] || r.result)))));
}

function compareOk(cmp) {
  // Email rows must match exactly; the existing website's rows must be "DNS only"
  // (Cloudflare answering with its own proxy addresses shows up as "proxied?").
  return !!cmp && cmp.problems === 0 && !cmp.rows.some((r) => r.result === 'proxied?') &&
    cmp.rows.filter(EMAIL_ROW).every((r) => r.result === 'same' || r.result === 'none');
}

function renderMove(ctx, view, d, n) {
  if (!d.name) return [nameField(ctx, d)];
  const snap = view.snapshot && (!view.snapshot.domain || view.snapshot.domain === d.name) ? view.snapshot : null;
  const cmp = ui.cmp.get(d.name);
  const out = [
    callout('warning', h('b', null, 'Your email depends on this, so we go carefully. '),
      'First we save a copy of your current settings, then check Cloudflare has every one of them. Nothing changes until you say "Yes, switch" further down.'),
  ];

  // 1. Snapshot (read-only)
  out.push(part('Save a copy of your current settings', !!snap,
    para('This only reads public information. It changes nothing.'),
    asyncButton(snap ? 'Save a fresh copy' : `Save a copy of ${d.name}'s settings`, async () => {
      await ctx.call('dns.snapshot', { domain: d.name });
      await ctx.refresh();
      ctx.rerender();
    }, { kind: snap ? 'secondary' : 'primary', busyLabel: 'Reading…' }),
    snap ? h('details', { class: 'sk-mini' }, h('summary', null, `See the copy (saved ${new Date(snap.taken).toLocaleString()})`), snapshotTable(snap)) : ''));
  if (!snap) return out;

  // 2. Add to Cloudflare + one assigned nameserver
  out.push(part(`Add ${d.name} to Cloudflare`, !!d.ns1,
    para('Adding it doesn\'t change anything yet. Your website and email keep working exactly as now.'),
    d.ns1 && (cmp || d.switchConfirmed)
      ? h('details', { class: 'sk-mini' }, h('summary', null, 'Show these steps again'), n.list(addToCloudflareSteps(d)))
      : n.list(addToCloudflareSteps(d)),
    textField({
      label: 'Paste one of the two Cloudflare nameservers here', value: d.ns1 || '', placeholder: 'ada.ns.cloudflare.com',
      onchange: async (v) => {
        const ns = cleanDomain(v).replace(/\.$/, '');
        if (!ns.endsWith('.ns.cloudflare.com')) { ui.nameErr = 'It should end in .ns.cloudflare.com — copy it from the Cloudflare page.'; ctx.rerender(); return; }
        ui.nameErr = '';
        ui.cmp.delete(d.name);
        await ctx.patch({ domain: { ns1: ns } });
        ctx.rerender();
      },
    }),
    ui.nameErr ? callout('warning', ui.nameErr) : ''));
  if (!d.ns1) return out;

  // 3. Compare (read-only, asks Cloudflare's nameserver directly)
  const ok = compareOk(cmp);
  const needsProxyFix = cmp && cmp.rows.some((r) => r.result === 'proxied?');
  out.push(part('Check Cloudflare copied everything', ok || (d.switchConfirmed && !cmp),
    d.switchConfirmed && !cmp ? para('Checked before you switched. You can compare again any time.') : para('This asks Cloudflare what it would answer for each setting and compares it with your copy. Every email row must say Same.'),
    asyncButton(cmp ? 'Compare again' : 'Compare with Cloudflare', async () => {
      ui.cmp.set(d.name, await ctx.call('dns.compare', { domain: d.name, ns: d.ns1 }));
      ctx.rerender();
    }, { kind: cmp ? 'secondary' : 'primary', busyLabel: 'Comparing…' }),
    cmp ? (ok ? h('details', { class: 'sk-mini' }, h('summary', null, 'See the comparison'), compareTable(cmp)) : compareTable(cmp)) : '',
    cmp && !ok ? h('div', null,
      callout('pending', 'Not ready yet. Fix the rows that aren\'t Same, then compare again.'),
      cmp.problems ? n.list([
        `In Cloudflare, click **${d.name}** → **DNS** → **Records** → **Add record**.`,
        'Copy the type, name and value exactly from the "Right now" column, and click **Save**.',
        'Come back here and click **Compare again**.',
      ]) : '') : '',
    needsProxyFix ? callout('info', h('p', null, 'For your existing website (the rows for ', h('b', null, d.name), ' and ', h('b', null, 'www'),
      '): in Cloudflare\'s DNS records, click the orange cloud next to each so it turns grey and says ',
      term('DNS only', 'Cloudflare just points visitors to your current website, exactly as now, instead of passing them through Cloudflare.'),
      '. Then your website keeps working as it does today. Click Compare again afterwards.')) : '',
    cmp ? h('p', { class: 'sk-muted' }, 'Email from a company other than Google? Its signature setting (DKIM) has a name this check can\'t guess. Ask whoever set up your email to confirm it\'s in Cloudflare before you switch.') : ''));
  if (!ok && !d.switchConfirmed) return out;

  // 4. Explicit confirmation before anything changes for the live domain
  if (!d.switchConfirmed) {
    out.push(part('Ready to switch?', false,
      callout('warning',
        h('p', null, h('b', null, 'This is the step that changes your live domain.')),
        h('p', null, `You'll tell ${d.registrar && d.registrar !== 'Other' ? d.registrar : 'the company you bought it from'} to let Cloudflare run ${d.name}'s address book. Cloudflare has every email setting (checked above), so your email and website should carry on as they are. The change spreads over the next hour or so.`)),
      h('div', { class: 'sk-row' },
        button(`Yes, switch ${d.name} to Cloudflare`, async () => { await ctx.patch({ domain: { switchConfirmed: true } }); ctx.rerender(); }, { kind: 'primary' }),
        button('Keep my domain as it is instead', async () => { await ctx.patch({ domain: { dnsPlan: 'keep' } }); ctx.rerender(); }, { kind: 'secondary' }))));
    return out;
  }

  // 5. Switch
  autoNs(ctx, d);
  const active = nsActive(view, d);
  out.push(part('Switch', active,
    active ? callout('success', `${d.name} is now run by Cloudflare.`) : h('div', null,
      registrarPart(ctx, d),
      d.registrar ? n.list(switchSteps(d)) : '',
      d.registrar ? nsCheckBlock(ctx, d) : '')));
  if (!active) return out;

  // 6. Test email
  out.push(part('Send yourself a test email', !!d.emailTested,
    d.emailTested ? para('Your email works.') : h('div', null,
      n.list([
        `From a different account (for example your phone's email), send a message to your address at **${d.name}**.`,
        'Check it arrives in your usual inbox.',
      ]),
      h('div', { class: 'sk-row' },
        button('It arrived', async () => { await ctx.patch({ domain: { emailTested: true } }); ctx.rerender(); }, { kind: 'primary' }),
        button('It hasn\'t arrived', () => { ui.emailLate = true; ctx.rerender(); }, { kind: 'secondary' })),
      ui.emailLate ? callout('pending', 'Give it up to an hour — the switch takes time to spread. Then try again. Still nothing? Click Compare again above and add anything missing in Cloudflare.') : '')));
  if (!d.emailTested) return out;

  out.push(part2(ctx, view, d, n), protectField(ctx, d));
  return out;
}

function renderOnCloudflare(ctx, view, d, n) {
  if (!d.name) return [nameField(ctx, d)];
  return [para(`${d.name} is already on Cloudflare, so there's just one part left.`), part2(ctx, view, d, n)];
}

export default {
  id: 'domain',
  title: 'Your domain',
  applies(view) {
    const d = st(view).domain || {};
    return !!d.situation && d.situation !== 'none';
  },
  service: 'domain',
  minutes(view) {
    const d = st(view).domain || {};
    if (isVerified(view, 'domain')) return 0;
    return { keep: 1, cloudflare: 5, buy: 10, 'elsewhere-empty': 20, move: 40 }[pathOf(d)] || 10;
  },
  waitingFor(view) {
    const d = st(view).domain || {};
    return ['elsewhere-empty', 'move'].includes(pathOf(d)) && d.name ? `Cloudflare to take over ${d.name}` : null;
  },
  canContinue(view) {
    const d = st(view).domain || {};
    if (pathOf(d) === 'move' && !d.emailTested) return 'Finish the switch and send yourself a test email first.';
    return true;
  },
  render(ctx) {
    const { view } = ctx;
    const d = st(view).domain || {};
    const n = counter();
    const path = pathOf(d);
    const body = { keep: () => renderKeep(ctx, d), buy: () => renderBuy(ctx, view, d, n), cloudflare: () => renderOnCloudflare(ctx, view, d, n), 'elsewhere-empty': () => renderEmpty(ctx, view, d, n), move: () => renderMove(ctx, view, d, n) }[path];
    return h('div', { class: 'sk-step' },
      ...(body ? body() : [para('Choose what to do with your domain in "What you\'ll build" first.'), button('Go there', () => ctx.goto('plans'), { kind: 'secondary' })]));
  },
};
