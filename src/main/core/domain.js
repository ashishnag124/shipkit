// Read-only domain lookups: who the registrar is, and the current nameservers. No Electron imports.
import { readFileSync } from 'node:fs';
import { SECRETS, run, validDomain } from '../../../resources/scripts/lib.mjs';
import { PlainError } from './errors.js';

const KNOWN = [['godaddy', 'GoDaddy'], ['squarespace', 'Squarespace'], ['google', 'Squarespace'], ['namecheap', 'Namecheap'], ['porkbun', 'Porkbun'], ['cloudflare', 'Cloudflare'], ['wix', 'Other'], ['tucows', 'Other']];

export function domainArg(d) {
  const v = typeof d === 'string' ? d.trim().toLowerCase().replace(/\.$/, '') : '';
  if (!validDomain(v)) throw new PlainError('Type your domain first, like yourname.com.');
  return v;
}

// Registrar text from whois output -> one of the names the UI knows.
export function parseWhois(stdout) {
  const raw = (String(stdout).match(/Registrar:[ \t]*(.+)/i) || [])[1]?.trim().slice(0, 200) || '';
  const hit = KNOWN.find(([k]) => raw.toLowerCase().includes(k));
  return { raw, registrar: hit ? hit[1] : raw ? 'Other' : '' };
}

export async function realWhois(domain, { env } = {}) {
  const r = await run('whois', [domain], { timeout: 20_000, env });
  if (r.error === 'not-found') throw new PlainError("Couldn't look it up on this computer.");
  return parseWhois(r.stdout);
}

export function parseNameservers(stdout) {
  return String(stdout).split('\n').map((l) => l.trim().toLowerCase().replace(/\.$/, '')).filter((l) => validDomain(l)).sort();
}

export async function realNameservers(domain, { env } = {}) {
  const r = await run('dig', ['+short', '+time=3', '+tries=2', 'NS', domain], { timeout: 20_000, env });
  if (r.error === 'not-found') throw new PlainError("The 'dig' tool isn't available on this computer.");
  return parseNameservers(r.stdout);
}

export const onCloudflare = (ns) => ns.length > 0 && ns.every((n) => n.endsWith('.ns.cloudflare.com'));

// The registrar's own default nameservers (checked with dig, 2026-12-06), so the UI can say
// "GoDaddy still has its own nameservers" instead of "waiting for Cloudflare".
const REGISTRAR_NS = [
  [/\.domaincontrol\.com$/, 'GoDaddy'], // ns07.domaincontrol.com
  [/\.registrar-servers\.com$/, 'Namecheap'], // dns1.registrar-servers.com
  [/\.ns\.porkbun\.com$/, 'Porkbun'], // curitiba.ns.porkbun.com
  [/\.squarespacedns\.com$/, 'Squarespace'], // ns01.squarespacedns.com
  [/\.googledomains\.com$/, 'Squarespace'], // ns-cloud-a1.googledomains.com (Google Domains moved to Squarespace)
];
// The registrar's name when every nameserver is that registrar's default, else null.
export function registrarDefaults(ns) {
  if (!ns.length) return null;
  const names = new Set(ns.map((n) => REGISTRAR_NS.find(([re]) => re.test(n))?.[1] ?? null));
  return names.size === 1 && !names.has(null) ? [...names][0] : null;
}

// ---------- Cloudflare Zone ID (domain.zone) ----------
// GET https://api.cloudflare.com/client/v4/zones?name=<domain> with the DNS token as Bearer.
// Checked against https://developers.cloudflare.com/api/resources/zones/methods/list/ (2026-12-06):
// envelope { success, errors: [{code, message}], messages, result: [zone], result_info }, zone
// { id (32 hex), name, status, ... }. The token never leaves main and is never in an error.
export const ZONE_ID_RE = /^[a-f0-9]{32}$/;
export const ZONE_TIMEOUT_MS = 15_000;
const CF_API = 'https://api.cloudflare.com/client/v4/zones';

// One value from secrets.env (NAME='value' lines, never executed), or ''.
export function readSecretValue(name) {
  let text;
  try { text = readFileSync(SECRETS, 'utf8'); } catch { return ''; }
  let value = '';
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
    if (m && m[1] === name) value = m[2].replace(/^'|'$/g, '').trim();
  }
  return value;
}

const ZONE_ERR = {
  rejected: "Cloudflare didn't accept the saved DNS token. Make a new token with the Edit zone DNS template and save it again.",
  notFound: (d) => `Cloudflare doesn't show ${d} for this token yet. Check that ${d} is added to the same Cloudflare account you made the token in, and that the token's Zone Resources include ${d}.`,
  network: "ShipKit couldn't reach Cloudflare. Check your internet connection, then try again.",
  odd: "Cloudflare sent an answer ShipKit didn't expect. Try again in a minute.",
};

// fetchImpl(url, init) -> Response. Returns the zone id or throws a PlainError.
export async function fetchZoneId(domain, token, { fetchImpl = globalThis.fetch, timeoutMs = ZONE_TIMEOUT_MS } = {}) {
  let res;
  let body;
  try {
    res = await fetchImpl(`${CF_API}?name=${encodeURIComponent(domain)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
  } catch {
    throw new PlainError(ZONE_ERR.network);
  }
  try { body = await res.json(); } catch { body = null; }
  if (res.status === 401 || res.status === 403) throw new PlainError(ZONE_ERR.rejected);
  if (!body || typeof body !== 'object' || typeof body.success !== 'boolean') throw new PlainError(ZONE_ERR.odd);
  if (!body.success) {
    const codes = Array.isArray(body.errors) ? body.errors.map((e) => e?.code) : [];
    // 400 with an auth error code (e.g. 6003/6111/9106/9109/10000) means the token was refused.
    if (res.status === 400 && codes.some((c) => [6003, 6111, 9106, 9109, 10000, 1000].includes(c))) throw new PlainError(ZONE_ERR.rejected);
    throw new PlainError(ZONE_ERR.odd);
  }
  if (!Array.isArray(body.result)) throw new PlainError(ZONE_ERR.odd);
  const zone = body.result.find((z) => z && typeof z === 'object' && typeof z.name === 'string' && z.name.toLowerCase() === domain);
  if (!zone) throw new PlainError(ZONE_ERR.notFound(domain));
  const id = typeof zone.id === 'string' ? zone.id.toLowerCase() : '';
  if (!ZONE_ID_RE.test(id)) throw new PlainError(ZONE_ERR.odd);
  return id;
}
