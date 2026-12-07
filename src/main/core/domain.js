// Read-only domain lookups: who the registrar is, and the current nameservers. No Electron imports.
import { run, validDomain } from '../../../resources/scripts/lib.mjs';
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
