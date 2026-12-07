// Step: Your domain. Paths (HANDOFF §5 item 7):
//   keep  — live domain, "Don't touch it": confirmation only; the choice is saved.
//   buy   — Cloudflare Registrar, price confirmed first, then Part 2.
//   cloudflare — already on Cloudflare: Part 2 only.
//   elsewhere-empty — Part 1 (move the address book) → wait → Part 2 once the nameserver check passes.
//   move  — live domain, "Move carefully": snapshot → add → compare → confirm → switch → test email → Part 2.
// The shell's Continue runs check_setup.sh domain. For "keep" that check passes only
// when the domain name is saved and the choice is "left as it is" — nothing else to verify.
import { h, para, term, callout, choice, textField, secretField, button, externalLink } from '../ui.js';
import { st, isVerified, rich, counter, part, asyncButton, problem, mini } from './_shared.js';

const DOMAIN_RE = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/i;
const cleanDomain = (v) => String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');

// Registrar click paths, one action per numbered line. Taken from legacy
// references/domain-dns.md and the round-2 window, with GoDaddy's "Domain Portfolio" wording
// from HANDOFF §5. VERIFY each against the live sites.
//   open: get to the domain's settings; dnssec: where DNSSEC is; ns: get to the nameserver
//   boxes; save: what to click once both nameservers are pasted in.
const REG = {
  GoDaddy: {
    site: ['godaddy.com', 'https://www.godaddy.com'],
    open: (d) => ['Sign in and go to **Domain Portfolio**.', `Click **${d}**, then **DNS**.`],
    dnssec: 'On that DNS page, look for **DNSSEC**. If it\'s on, turn it off.',
    ns: ['On the same DNS page, open **Nameservers** → **Change Nameservers**.', 'Choose **I\'ll use my own nameservers**.'],
    save: ['Click **Save**.', 'GoDaddy shows a warning: click **Continue**.', 'If GoDaddy emails you a verification code, type it in.'],
  },
  Squarespace: {
    site: ['account.squarespace.com/domains', 'https://account.squarespace.com/domains'],
    open: (d) => [`Sign in and click **${d}**.`],
    dnssec: 'On the domain\'s page, look for **DNSSEC**. If it\'s on, turn it off.',
    ns: ['Click **DNS** → **Domain Nameservers**.', 'Choose **Use Custom Nameservers**.'],
    save: ['Click **Save**.'],
  },
  Namecheap: {
    site: ['namecheap.com', 'https://www.namecheap.com'],
    open: (d) => ['Sign in and go to **Domain List**.', `Click **Manage** next to **${d}**.`],
    dnssec: 'Open the **Advanced DNS** tab. If **DNSSEC** is on, switch it off.',
    ns: ['Go back to **Domain List** → **Manage**.', 'Find **Nameservers** and choose **Custom DNS**.'],
    save: ['Click the green check mark.'],
  },
  Porkbun: {
    site: ['porkbun.com', 'https://porkbun.com'],
    open: (d) => ['Sign in and go to **Domain Management**.', `Open **Details** for **${d}**.`],
    dnssec: 'In that panel, find **DNSSEC**. If any records are listed there, remove them.',
    ns: ['In the same panel, find **Authoritative Nameservers** → **Edit**.', 'Delete what\'s there.'],
    save: ['Click **Submit**.'],
  },
  Other: {
    site: null,
    open: (d) => [`Sign in where you bought **${d}** and open that domain's settings.`],
    dnssec: 'Look for **DNSSEC**. If it\'s on, turn it off.',
    ns: ['Look for **Nameservers** (sometimes under **DNS settings**).', 'Choose **custom** nameservers.'],
    save: ['Save.'],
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
  zone: new Map(), // domain → { busy } | { error } — the automatic Zone ID lookup
  nameErr: '',
  emailLate: false,
  nsPressed: new Set(), // domains whose "Check if it's switched" was pressed this session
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
    return h('p', { class: 'sk-muted' }, `The company that holds your domain's name: ${reg === 'Other' ? 'somewhere else' : reg}. `,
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
  runNs(ctx, d).then(async () => {
    // A "waiting" remembered from before, but the registrar's own nameservers are still there: not a wait.
    if (d.nsCheckedAt && registrarStill(nsState(d))) await ctx.patch({ domain: { nsCheckedAt: null } }).catch(() => {});
    ctx.rerender();
  });
}
function nsActive(view, d) {
  const r = nsState(d);
  return isVerified(view, 'domain') || !!(r && r.onCloudflare);
}
// The registrar still has its own nameservers (nothing switched yet). Main says so with
// registrarStill; older mains don't, so fall back to "none of them is Cloudflare's".
function registrarStill(r) {
  if (!r || r.error || r.onCloudflare) return false;
  if (typeof r.registrarStill === 'boolean') return r.registrarStill;
  const ns = r.nameservers || [];
  return ns.length > 0 && !ns.some((x) => /\.ns\.cloudflare\.com\.?$/i.test(x));
}
function regName(r, d) {
  return (r && r.registrar) || (d.registrar && !['Other', 'Cloudflare'].includes(d.registrar) ? d.registrar : '');
}

// "Waiting for Cloudflare" shows only after the person has pressed "Check if it's switched",
// the registrar's own nameservers are gone and Cloudflare isn't active yet (remembered as
// domain.nsCheckedAt, so it survives reopening). If the registrar's own nameservers are still
// there, nothing was switched: say so, point at the steps, and don't treat it as a wait.
// The quiet lookup when the step opens only ever reveals success.
function nsCheckBlock(ctx, d) {
  const r = nsState(d);
  let result = '';
  if (r && r.error) result = problem(r);
  else if (r && r.onCloudflare) result = callout('success', `${d.name} is now run by Cloudflare.`);
  else if (r && registrarStill(r) && ui.nsPressed.has(d.name)) {
    const reg = regName(r, d);
    result = callout('attention', `Not switched yet — ${reg || 'the company that holds your domain\'s name'} still has its own nameservers.`,
      para(`Do the ${reg ? `${reg} ` : ''}steps above and save the new nameservers there. Only after you've saved them can it take up to an hour for this check to see the change; you can carry on with the next step meanwhile.`));
  } else if (r && d.nsCheckedAt && !registrarStill(r)) {
    result = callout('pending',
      h('b', null, 'Not switched yet. Waiting for Cloudflare (usually under an hour, sometimes longer).'),
      h('p', null, 'You don\'t need to keep ShipKit open, and you can carry on with the other steps. When you come back to this step, ShipKit checks again by itself. Cloudflare also emails you when your domain is active.'),
      r.nameservers && r.nameservers.length ? h('p', { class: 'sk-muted' }, `Right now the internet still sees: ${r.nameservers.join(', ')}`) : '');
  }
  return h('div', { class: 'sk-check' },
    asyncButton('Check if it\'s switched', async () => {
      await runNs(ctx, d);
      ui.nsPressed.add(d.name);
      const now = nsState(d);
      if (now && !now.error && !now.onCloudflare) {
        const still = registrarStill(now);
        if (!still && !d.nsCheckedAt) await ctx.patch({ domain: { nsCheckedAt: new Date().toISOString() } });
        if (still && d.nsCheckedAt) await ctx.patch({ domain: { nsCheckedAt: null } }); // not a wait after all
      }
      ctx.rerender();
    }, { kind: 'primary', busyLabel: 'Checking…' }),
    result);
}

// ---------- shared step lists ----------
function addToCloudflareSteps(d) {
  return [
    h('span', null, 'Open ', externalLink('Cloudflare', 'https://dash.cloudflare.com'), ' and click ', h('b', null, 'Add a domain'), ' (it may say ', h('b', null, 'Add'), ' → ', h('b', null, 'Connect a domain'), ').'),
    `Type **${d.name}**, keep **Quick scan for DNS records** selected, continue, and choose the **Free** plan.`,
    h('span', null, 'Cloudflare shows two ', term('nameservers'),
      ', like ', h('i', null, 'ada.ns.cloudflare.com'), '. Leave that browser tab open — you\'ll copy them in a moment.'),
  ];
}

function switchSteps(d) {
  const reg = REG[d.registrar] || REG.Other;
  return [
    ...(reg.site ? [h('span', null, 'In a new browser tab, open ', externalLink(reg.site[0], reg.site[1]), '.')] : []),
    ...reg.open(d.name),
    // VERIFY: "about an hour" after turning DNSSEC off (depends on the old DS record's TTL at the registry).
    h('span', null, rich(reg.dnssec), ' (', term('DNSSEC'), ' must be off first. If you just turned it off, wait about an hour before the next line — ShipKit keeps your place.)'),
    ...reg.ns,
    'In the Cloudflare tab, click **Copy** next to the first nameserver. Paste it into the first box.',
    'Do the same for the second nameserver.',
    ...reg.save,
    'Come back to ShipKit and click **Check if it\'s switched** below.',
  ];
}

// ---------- Part 2: the DNS token, then the Zone ID is found automatically ----------
// domain.zone (no args) looks up and saves the Zone ID using the saved DNS token.
async function findZone(ctx, d) {
  ui.zone.set(d.name, { busy: true });
  ctx.rerender();
  try {
    await ctx.call('domain.zone');
    ui.zone.delete(d.name);
    await ctx.refresh();
  } catch (e) {
    ui.zone.set(d.name, { error: (e && e.message) || 'ShipKit couldn\'t find your domain on Cloudflare.' });
  }
  ctx.rerender();
}

function zoneBlock(ctx, d) {
  if (d.zoneId) return callout('success', 'Found your domain on Cloudflare ✓');
  const z = ui.zone.get(d.name);
  if (!z) { findZone(ctx, d); return para('Looking for your domain on Cloudflare…'); }
  if (z.busy) return para('Looking for your domain on Cloudflare…');
  // Fallback: it isn't verified that an "Edit zone DNS" token may list zones. Only when the
  // lookup says Cloudflare "doesn't show <domain> for this token", offer the manual field.
  const manual = /doesn.t show/i.test(z.error || '')
    ? h('details', { class: 'sk-mini' }, h('summary', null, 'Enter the Zone ID yourself'),
      para(`In Cloudflare, click ${d.name}. On its Overview page, the right-hand column shows Zone ID — click Copy and paste it here. (It isn't a secret.)`),
      textField({
        label: 'Zone ID', value: '', placeholder: '32 letters and numbers',
        onchange: async (v) => {
          const id = String(v || '').trim().toLowerCase();
          if (!/^[a-f0-9]{32}$/.test(id)) { ui.zone.set(d.name, { ...z, manualErr: 'A Zone ID is 32 letters and numbers. Use the Copy button next to it.' }); ctx.rerender(); return; }
          await ctx.patch({ domain: { zoneId: id } });
          ui.zone.delete(d.name);
          ctx.rerender();
        },
      }),
      z.manualErr ? callout('warning', z.manualErr) : '')
    : '';
  return h('div', null, problem({ message: z.error }), button('Look again', () => findZone(ctx, d), { kind: 'secondary' }), manual);
}

function part2(ctx, view, d, n) {
  const saved = !!(view.secrets && view.secrets.CLOUDFLARE_DNS_API_TOKEN);
  return part('Part 2 — let Claude add web addresses for you', saved && !!d.zoneId,
    h('p', null, `So Claude can put projects at addresses like project.${d.name}, it needs a `,
      term('token'), '. This one can only edit the address book of this one domain — nothing else, and no payments.'),
    saved ? '' : n.list([
      h('span', null, 'Open ', externalLink('Cloudflare’s token page', 'https://dash.cloudflare.com/profile/api-tokens'), ' → ', h('b', null, 'Create Token'), ' → next to ', h('b', null, 'Edit zone DNS'), ', click ', h('b', null, 'Use template'), '.'),
      `Under **Zone Resources**, in the last box, choose **${d.name}**.`,
      'Click **Continue to summary** → **Create Token** → **Copy**, and paste it below.',
    ]),
    secretField({
      name: 'CLOUDFLARE_DNS_API_TOKEN', label: 'Cloudflare DNS token', present: saved,
      hint: 'To paste, click in the box, then hold the Command key and press V.',
      onsaved: async () => { ui.zone.delete(d.name); await ctx.refresh(); ctx.rerender(); },
    }),
    saved ? zoneBlock(ctx, d) : '');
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
      ', Claude will tell you the one exact setting to add, step by step, at ',
      d.registrar && !['Other', 'Cloudflare'].includes(d.registrar)
        ? `the company that holds your domain's name (${d.registrar}). If that name doesn't ring a bell, that's fine — Claude will help you find where to sign in.`
        : 'the company that holds your domain\'s name.'),
    protectField(ctx, d),
    para('ShipKit saves this choice for Claude, so Claude leaves your domain alone. That\'s all for this step.'),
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
      term('DNS'),
      ' moves to Cloudflare, so Claude can give projects addresses like ', h('i', null, `project.${d.name}`), '.'),
  ];
  if (active) {
    out.push(part('Part 1 — move the address book to Cloudflare', true, callout('success', `${d.name} is now run by Cloudflare.`)));
    out.push(part2(ctx, view, d, n));
    return out;
  }
  const godaddyTip = d.registrar === 'GoDaddy'
    ? mini('domain-godaddy-records', 'Cloudflare listed records that point to GoDaddy?',
      para('GoDaddy adds two placeholder records to unused domains (one for the domain itself and one for www) that only show its "parked domain" page. You can delete both in Cloudflare\'s list.'))
    : '';
  const regName = d.registrar && !['Other', 'Cloudflare'].includes(d.registrar) ? d.registrar : 'the company that holds your domain\'s name';
  out.push(part('Part 1 — move the address book to Cloudflare (do this now)', false,
    h('h4', { class: 'sk-subhead' }, 'In Cloudflare'),
    n.list(addToCloudflareSteps(d)),
    godaddyTip,
    h('h4', { class: 'sk-subhead' }, `At ${regName}`),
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
  // Don't-touch path: nothing of theirs is checked or changed, so a plain Continue.
  continueLabel(view) { return pathOf(st(view).domain || {}) === 'keep' ? 'Continue →' : null; },
  minutes(view) {
    const d = st(view).domain || {};
    if (isVerified(view, 'domain')) return 0;
    return { keep: 1, cloudflare: 5, buy: 10, 'elsewhere-empty': 20, move: 40 }[pathOf(d)] || 10;
  },
  // Only once they have pressed "Check if it's switched" and the registrar's own nameservers
  // were gone: before that, the nameserver change is theirs to do.
  waitingFor(view) {
    const d = st(view).domain || {};
    return ['elsewhere-empty', 'move'].includes(pathOf(d)) && d.name && d.nsCheckedAt && d.nsRegistrarStill !== true ? `Cloudflare to take over ${d.name}` : null;
  },
  // Ready once the person has done everything this path asks of them; the shell then runs
  // the real domain check. keep: the name is saved (nothing else to do). Others: the DNS
  // token is saved and the Zone ID was found with it (plus the purchase / test email).
  ready(view) {
    const d = st(view).domain || {};
    const path = pathOf(d);
    if (!d.name || !DOMAIN_RE.test(d.name)) return false;
    if (path === 'keep') return true;
    const token = !!(view.secrets && view.secrets.CLOUDFLARE_DNS_API_TOKEN);
    if (path === 'buy' && !d.purchased) return false;
    if (path === 'move' && !d.emailTested) return false;
    return token && !!d.zoneId;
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
