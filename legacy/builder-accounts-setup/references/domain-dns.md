# Domain & DNS

One-liner: *"DNS is the internet's address book for your domain. If Cloudflare runs it, Claude can give projects addresses like project.yourname.com."*

Key fact: Cloudflare Workers can only use a custom domain when the domain's DNS is **on Cloudflare**. If DNS stays at the registrar, projects use free `*.workers.dev` addresses (linked from their site), or a host that accepts a plain CNAME (e.g. Railway) with the record added by hand.

Branch on `domain.situation`.

## buy — no domain yet
Confirm name and yearly price with them before purchase (it's their money).
> https://dash.cloudflare.com → **Domain Registration → Register Domains**. Search, check the price (~$10–15/yr for .com, no markup), buy, keep auto-renew on. Reply with the domain.

DNS is already on Cloudflare → DNS token (`cloudflare.md` §4).

## cloudflare — already there
DNS token (`cloudflare.md` §4).

## elsewhere-empty — bought elsewhere, nothing on it
1. Cloudflare → **Add a domain** (or Add → Connect a domain) → Quick scan → **Free** plan. Note the two assigned nameservers (`state.mjs set domain.ns1 …` / `ns2`).
2. GoDaddy: in Cloudflare's imported records, delete the **parking** records (A record for the root pointing to GoDaddy, CNAME `www` → root).
3. **DNSSEC off first** at the registrar (below). If left on, the domain stops resolving after the switch.
4. Change nameservers at the registrar (below). Then Cloudflare → **Check nameservers now**.
5. `check_setup.sh domain` until "active on Cloudflare" (minutes to hours). Then the DNS token.

## elsewhere-live — live website or email on it
**Default: don't move it** (`domain.dnsPlan keep`). Explain: site and email stay untouched; projects get `*.workers.dev` addresses to link from their site; if a project ever needs `x.theirdomain.com`, you'll give them one exact record to add at the registrar. Record anything not to touch in `domain.protect`. Done.

If they choose to move (`dnsPlan cloudflare`), do it in this order and don't skip:
1. **Snapshot**: `node ~/.config/ai-builder/bin/state.mjs dns-snapshot <domain>` (read-only; saves MX, TXT/SPF, DMARC, Google DKIM, root A, www).
2. Add the domain to Cloudflare (Quick scan, Free plan); record the two nameservers.
3. **Compare** before switching: `state.mjs dns-compare <domain> <ns1>` asks Cloudflare's assigned nameserver directly. Every MX/TXT/DKIM/DMARC row must say `same`. For anything `missing`/`different`, walk them through Cloudflare → DNS → Records → Add record, copying type and value exactly; re-compare. Set the existing website's root/www records to **DNS only** (grey cloud). If they use an email provider other than Google, ask them to find its DKIM record name in that provider's admin and check it the same way.
4. DNSSEC off at the registrar; wait for it to clear.
5. Change nameservers.
6. After it's active: they send an email to their domain address from another account and confirm it arrives.

## Registrar menus (they change — ask for a screenshot if it differs)

| Registrar | Nameservers | DNSSEC |
|---|---|---|
| GoDaddy | My Products → Domains → domain → **DNS** → **Nameservers** → Change Nameservers → *I'll use my own nameservers* → paste both → Save | Same DNS page → DNSSEC → off |
| Squarespace | account.squarespace.com/domains → domain → **DNS** → Domain Nameservers → *Use Custom Nameservers* → both → Save | Domain page → DNSSEC → off |
| Namecheap | Domain List → Manage → **Nameservers** → *Custom DNS* → both → ✓ | Advanced DNS → DNSSEC → off |
| Porkbun | Domain Management → domain → Details → **Authoritative Nameservers** → Edit | Same panel → DNSSEC → remove records |

## After it's on Cloudflare
- DNS token (`cloudflare.md` §4) and Zone ID.
- Convention: `<project>.<domain>`. Root domain, `www` and email records are off-limits without asking.
