// Email sending with Resend (Email sending step). Main process only, no Electron imports.
// Every HTTP call goes through `fetchImpl` (mock mode and tests replace it). The Resend API key
// and the Cloudflare DNS token are read from secrets.env here and never leave main: not in
// results, job lines or errors.
//
// Resend API (checked 2026-12-07, docs/DECISIONS.md "Email sending with Resend"):
//   GET  /domains            → { object: 'list', data: [{ id, name, status, ... }] }
//   POST /domains { name }   → { id, name, status, records: [{ record, name, type, ttl, status, value, priority? }] }
//   GET  /domains/{id}       → the same shape as POST, plus object: 'domain'
//   POST /domains/{id}/verify → { object: 'domain', id }
//   POST /emails { from, to, subject, text } → { id }
//   errors → { statusCode, name, message }   (shape UNVERIFIED; only `name` is relied on)
// Cloudflare DNS records API:
//   GET  /zones/{zone}/dns_records?name.exact=<fqdn>&per_page=100 → { success, errors, result: [{ id, name, type, content, priority? }] }
//   POST /zones/{zone}/dns_records { type, name, content, ttl: 1, priority? } → { success, result }
import { patchState, readState, validDomain, isVerified, dnsOnCloudflare, secretPresence } from '../../../resources/scripts/lib.mjs';
import { readSecretValue, ZONE_ID_RE } from './domain.js';
import { PlainError } from './errors.js';

export const RESEND_API = 'https://api.resend.com';
const CF_API = 'https://api.cloudflare.com/client/v4';
export const EMAIL_TIMEOUT_MS = 15_000;
export const EMAIL_DOMAIN_KEY = 'email-domain';
export const TEST_SENDER = 'onboarding@resend.dev';
export const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

// The records ShipKit adds for sending, by name under the domain and type. The confirmation
// screen lists exactly these (src/renderer/copy.js EMAIL_RECORDS). If Resend asks for any other
// sending record, the job stops before changing anything. None is on the domain itself.
export const EMAIL_RECORDS = [
  { name: 'resend._domainkey', type: 'TXT' },
  { name: 'send', type: 'MX' },
  { name: 'send', type: 'TXT' },
];

// A job failure whose message is also the reason shown in the failure box.
const stop = (msg) => Object.assign(new PlainError(msg), { reason: msg });

async function http(fetchImpl, url, { method = 'GET', token, body, site }) {
  let res;
  try {
    res = await fetchImpl(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
      redirect: 'error',
    });
  } catch {
    throw stop(`ShipKit couldn't reach ${site}. Check your internet connection, then try again.`);
  }
  let json = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  return { status: res.status, body: json && typeof json === 'object' ? json : null };
}

const errName = (r) => (r.body && typeof r.body.name === 'string' ? r.body.name : '');

// Plain words for a Resend error that isn't specific to one call.
function resendProblem(r) {
  const name = errName(r);
  if (name === 'restricted_api_key') return stop('This Resend API key can only send emails. Make a new one with Full access and paste it in the Email sending step.');
  // An unknown or deleted key: 400 or 401 validation_error "API key is invalid" (docs, 2026-12-07).
  if (r.status === 401 || r.status === 403 || (r.status === 400 && /api key/i.test(String(r.body?.message || '')))) {
    return stop('Resend didn\'t accept the saved API key. Make a new one and paste it in the Email sending step.');
  }
  if (name === 'daily_quota_exceeded' || name === 'monthly_quota_exceeded') return stop('Your Resend plan\'s sending limit is used up for now. Try again tomorrow, or check your plan at resend.com.');
  if (r.status === 429) return stop('Resend is busy right now. Wait a minute, then try again.');
  return stop('Resend sent an answer ShipKit didn\'t expect. Try again in a minute.');
}

const resendKey = () => {
  const key = readSecretValue('RESEND_API_KEY');
  if (!key) throw stop('Paste your Resend API key first.');
  return key;
};

// "send" or "send.example.com" → { rel: 'send', fqdn: 'send.example.com' }. '@' or the domain → rel ''.
function names(raw, domain) {
  const n = String(raw || '').trim().toLowerCase().replace(/\.$/, '');
  if (!n || n === '@' || n === domain) return { rel: '', fqdn: domain };
  const rel = n.endsWith(`.${domain}`) ? n.slice(0, -(domain.length + 1)) : n;
  return { rel, fqdn: `${rel}.${domain}` };
}

// Resend's records → [{ record, type, name (under the domain), fqdn, value, priority }] (public DNS values, not secrets).
export function normRecords(records, domain) {
  return (Array.isArray(records) ? records : []).filter((r) => r && typeof r === 'object').map((r) => {
    const { rel, fqdn } = names(r.name, domain);
    return {
      record: String(r.record || ''),
      type: String(r.type || '').toUpperCase(),
      name: rel,
      fqdn,
      value: String(r.value ?? ''),
      ...(r.priority !== undefined && r.priority !== null ? { priority: Number(r.priority) } : {}),
    };
  });
}

// The domain at Resend by name: { id, name, status, records } or null.
async function findDomain(fetchImpl, key, domain) {
  const list = await http(fetchImpl, `${RESEND_API}/domains`, { token: key, site: 'Resend' });
  if (list.status !== 200) throw resendProblem(list);
  const hit = (Array.isArray(list.body?.data) ? list.body.data : []).find((x) => x && String(x.name).toLowerCase() === domain);
  if (!hit) return null;
  return getDomain(fetchImpl, key, String(hit.id));
}

async function getDomain(fetchImpl, key, id) {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw stop('Resend sent an answer ShipKit didn\'t expect. Try again in a minute.');
  const r = await http(fetchImpl, `${RESEND_API}/domains/${id}`, { token: key, site: 'Resend' });
  if (r.status === 404) return null;
  if (r.status !== 200 || !r.body) throw resendProblem(r);
  return { id, name: String(r.body.name || ''), status: String(r.body.status || ''), records: r.body.records };
}

// ---------- email.domain: read-only lookup at Resend ----------

// Can ShipKit add the records itself? Only when the domain is run by Cloudflare (its check
// passed), the Zone ID is known and the DNS token is saved.
export function cloudflareReady(s = readState(), secrets = secretPresence()) {
  const d = s.domain || {};
  return !!(validDomain(d.name || '') && dnsOnCloudflare(s) && isVerified(s, 'domain') && ZONE_ID_RE.test(d.zoneId || '') && secrets.CLOUDFLARE_DNS_API_TOKEN);
}

// Looks the person's domain up at their Resend account. Changes nothing at Resend or in DNS;
// remembers what it found (email.domainId, email.domainStatus) so the checks can follow it.
export async function lookupEmailDomain({ fetchImpl }) {
  const s = readState();
  const domain = String(s.domain?.name || '').toLowerCase();
  if (!validDomain(domain)) throw new PlainError('Type your domain in the Your domain step first.');
  const dom = await findDomain(fetchImpl, resendKey(), domain);
  if (!dom) {
    // Gone at Resend (or never there): forget an old id so the checks don't follow it.
    if (s.email?.domainId && s.email?.domain === domain) patchState({ email: { domainId: null, domainStatus: null, recordsAdded: false } });
    return { found: false, domain, status: null, records: [] };
  }
  patchState({ email: { domain, domainId: dom.id, domainStatus: dom.status, setup: s.email?.setup || (cloudflareReady(s) ? 'cloudflare' : 'elsewhere') } });
  return { found: true, domain, status: dom.status, records: normRecords(dom.records, domain).map(({ type, name, fqdn, value, priority }) => ({ type, name, fqdn, value, ...(priority !== undefined ? { priority } : {}) })) };
}

// ---------- email.setupDomain: the job (after the confirmation screen) ----------

const unquote = (v) => String(v || '').trim().replace(/"\s+"/g, '').replace(/^"|"$/g, '');
const host = (v) => String(v || '').trim().toLowerCase().replace(/\.$/, '');
function sameRecord(existing, r) {
  if (existing.type !== r.type) return false;
  if (r.type === 'MX') return host(existing.content) === host(r.value) && Number(existing.priority) === Number(r.priority ?? 10);
  if (r.type === 'TXT') return unquote(existing.content) === unquote(r.value);
  return host(existing.content) === host(r.value);
}

async function cfCall(fetchImpl, token, url, opts = {}) {
  const r = await http(fetchImpl, url, { ...opts, token, site: 'Cloudflare' });
  if (r.status === 401 || r.status === 403) throw stop('Cloudflare didn\'t accept the saved DNS token. Make a new one in the Your domain step, then try again.');
  if (!r.body || typeof r.body.success !== 'boolean') throw stop('Cloudflare sent an answer ShipKit didn\'t expect. Try again in a minute.');
  return r;
}

// Registers the domain at Resend (or reuses it), adds only Resend's sending records that are
// missing through Cloudflare's DNS API — never changing or deleting a record — asks Resend to
// verify, and checks back for a while. Any record already there with different contents: stop
// before adding anything. Ends 'done' when verified or still pending (a wait, not a failure).
export async function setupEmailDomain({ fetchImpl, pollMs = 10_000, tries = 12 }, task) {
  const s = readState();
  const domain = String(s.domain?.name || '').toLowerCase();
  if (!cloudflareReady(s)) throw stop('ShipKit can only add these records once your domain is run by Cloudflare and its DNS token is saved (Your domain step).');
  const key = resendKey();
  const token = readSecretValue('CLOUDFLARE_DNS_API_TOKEN');
  if (!token) throw stop('Save the Cloudflare DNS token in the Your domain step first.');
  const zone = s.domain.zoneId;
  patchState({ email: { domain, setup: 'cloudflare', problem: null } });
  try {
    task.progress(0, 4, `Adding ${domain} to your Resend account…`);
    let dom = await findDomain(fetchImpl, key, domain);
    if (!dom) {
      const r = await http(fetchImpl, `${RESEND_API}/domains`, { method: 'POST', token: key, body: { name: domain }, site: 'Resend' });
      if ((r.status === 403 || r.status === 409 || r.status === 422) && errName(r) === 'validation_error') {
        throw stop(`Resend says ${domain} is already added to a different Resend account. Sign in to that account, or ask whoever added it there. Nothing was changed on your domain.`);
      }
      if (r.status !== 200 && r.status !== 201) throw resendProblem(r);
      if (!r.body || typeof r.body.id !== 'string') throw stop('Resend sent an answer ShipKit didn\'t expect. Nothing was changed on your domain.');
      dom = { id: r.body.id, name: domain, status: String(r.body.status || ''), records: r.body.records };
      task.line(`Added ${domain} to your Resend account.`);
    } else task.line(`${domain} was already in your Resend account.`);
    patchState({ email: { domainId: dom.id, domainStatus: dom.status } });
    if (dom.status === 'verified') { patchState({ email: { recordsAdded: true } }); return { status: 'verified' }; }

    // Only the sending records (DKIM, SPF). Tracking or receiving records are never added.
    const all = normRecords(dom.records, domain);
    const sending = all.filter((r) => /^(DKIM|SPF)$/i.test(r.record) || !r.record);
    const unlisted = sending.filter((r) => !EMAIL_RECORDS.some((e) => e.name === r.name && e.type === r.type));
    if (!sending.length || unlisted.length) {
      throw stop(`Resend asked for ${unlisted.length ? `records ShipKit didn't list for you (${unlisted.map((r) => `${r.type} ${r.fqdn}`).join(', ')})` : 'no records ShipKit recognises'}, so ShipKit stopped. Nothing was changed on your domain. Whoever manages it can add Resend's records by hand (Resend → Domains shows them).`);
    }

    // Read first (changes nothing). Stop on any clash before adding a single record.
    task.progress(1, 4, 'Looking at your domain’s records on Cloudflare…');
    const toAdd = [];
    const clashes = [];
    for (const r of sending) {
      const q = new URLSearchParams({ 'name.exact': r.fqdn, per_page: '100' });
      const got = await cfCall(fetchImpl, token, `${CF_API}/zones/${zone}/dns_records?${q}`);
      if (!got.body.success || !Array.isArray(got.body.result)) throw stop('Cloudflare sent an answer ShipKit didn\'t expect. Nothing was changed on your domain.');
      const there = got.body.result.filter((x) => x && typeof x === 'object' && host(x.name) === r.fqdn);
      if (there.some((x) => sameRecord(x, r))) { task.line(`Already there: ${r.type} ${r.fqdn}`); continue; }
      if (there.some((x) => x.type === r.type || x.type === 'CNAME')) clashes.push(`${r.type} ${r.fqdn}`);
      else toAdd.push(r);
    }
    if (clashes.length) {
      throw stop(`Your domain already has a different ${clashes.join(' and ')} record, so ShipKit stopped and changed nothing. Ask whoever manages ${domain} whether it is still needed.`);
    }

    task.progress(2, 4, 'Adding the records…');
    for (const r of toAdd) {
      const body = { type: r.type, name: r.fqdn, content: r.value, ttl: 1, ...(r.type === 'MX' ? { priority: r.priority ?? 10 } : {}), ...(r.type === 'CNAME' ? { proxied: false } : {}) };
      const made = await cfCall(fetchImpl, token, `${CF_API}/zones/${zone}/dns_records`, { method: 'POST', body });
      if (!made.body.success) {
        throw stop(`Cloudflare didn't add the ${r.type} record ${r.fqdn}${toAdd.indexOf(r) ? ' (the ones before it were added)' : ''}. Nothing was replaced or deleted. Try again in a minute.`);
      }
      task.line(`Added ${r.type} record ${r.fqdn}`);
    }
    patchState({ email: { recordsAdded: true } });

    task.progress(3, 4, 'Asking Resend to check the records…');
    const v = await http(fetchImpl, `${RESEND_API}/domains/${dom.id}/verify`, { method: 'POST', token: key, site: 'Resend' });
    if (v.status !== 200) throw resendProblem(v);
    let status = dom.status;
    for (let i = 0; i < tries && !task.cancelled(); i++) {
      await task.sleep(pollMs);
      const now = await getDomain(fetchImpl, key, dom.id);
      status = now ? now.status : 'gone';
      patchState({ email: { domainStatus: status } });
      if (status === 'verified' || status === 'failed' || status === 'gone') break;
    }
    task.line(status === 'verified' ? `Resend verified ${domain}.` : `Resend hasn't seen the new records yet (${status}).`);
    return { status };
  } catch (e) {
    if (e?.plain) patchState({ email: { problem: e.message } });
    throw e;
  }
}

// ---------- email.test: one real test email, only on the person's click ----------

export async function sendTestEmail({ fetchImpl, to }) {
  const s = readState();
  if (!isVerified(s, 'email')) throw new PlainError('ShipKit needs to check your Resend API key first.');
  if (typeof to !== 'string' || !EMAIL_RE.test(to)) throw new PlainError('That doesn\'t look like an email address.');
  const em = s.email || {};
  const domain = isVerified(s, 'emaildomain') && em.domainStatus === 'verified' && validDomain(em.domain || '') ? em.domain : null;
  const from = domain ? `test@${domain}` : TEST_SENDER;
  const r = await http(fetchImpl, `${RESEND_API}/emails`, {
    method: 'POST',
    token: resendKey(),
    site: 'Resend',
    body: {
      from: `ShipKit test <${from}>`,
      to: [to],
      subject: 'Your apps can send email',
      text: 'This is a test email from ShipKit, sent through your Resend account. If you can read it, sending email works. You can delete it.',
    },
  });
  if (r.status === 200 && r.body && typeof r.body.id === 'string') return { accepted: true, from, to };
  const msg = String(r.body?.message || '');
  if (!domain && r.status === 403 && /own email address|testing emails/i.test(msg)) {
    throw new PlainError('Until your own domain is set up, Resend only sends test emails to the address you signed up to Resend with. Type that address and try again.');
  }
  if ((r.status === 422 || r.status === 400) && errName(r) === 'validation_error' && !/api key/i.test(msg)) {
    throw new PlainError('Resend didn\'t accept that email address. Check it and try again.');
  }
  if (domain && r.status === 403 && /domain/i.test(msg)) {
    throw new PlainError(`Resend won't send from ${domain} yet. Check that sending from your domain shows as verified, then try again.`);
  }
  throw new PlainError(resendProblem(r).message);
}
