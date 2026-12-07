// Shared logic for ShipKit and the scripts it installs for Claude: state file,
// services, secrets (cleaning, writing, presence), DNS snapshot/compare,
// rendering the build-stack profile and writing it into AI tools' memory files.
// Node built-ins only. Never returns or logs secret values.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, chmodSync, copyFileSync, statSync, rmSync } from "node:fs";
import { execFile } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

export const HOME = process.env.HOME || homedir();
export const CFG = join(HOME, ".config", "ai-builder");
export const BIN = join(CFG, "bin");
export const STATE = join(CFG, "state.json");
export const SECRETS = join(CFG, "secrets.env");
export const PROFILE = join(CFG, "build-stack.md");
export const HERE = dirname(fileURLToPath(import.meta.url));

// Secret names the setup is allowed to write.
export const SECRET_NAMES = [
  "CLOUDFLARE_DNS_API_TOKEN",
  "ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_KEY_PATH",
  "EXPO_ASC_API_KEY_PATH", "EXPO_ASC_KEY_ID", "EXPO_ASC_ISSUER_ID", "EXPO_APPLE_TEAM_ID", "EXPO_APPLE_TEAM_TYPE",
  "RESEND_API_KEY", "ANTHROPIC_API_KEY",
];

export const STATE_KEYS = ["name", "level", "plans", "github", "cloudflare", "domain", "railway", "apple", "expo", "status", "projectsDir", "notes", "verified", "lastCheckedAt", "email"];

export function ensureCfg() {
  mkdirSync(CFG, { recursive: true, mode: 0o700 });
  try { chmodSync(CFG, 0o700); } catch { /* not ours to fix */ }
}

export function readState() {
  try { return JSON.parse(readFileSync(STATE, "utf8")); } catch { return { version: 1 }; }
}

function isObj(v) { return v && typeof v === "object" && !Array.isArray(v); }
const BAD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
function merge(a, b) {
  const out = { ...(isObj(a) ? a : {}) };
  for (const [k, v] of Object.entries(b || {})) {
    if (BAD_KEYS.has(k)) continue;
    out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : v;
  }
  return out;
}

// General patch (CLI and check results). Unknown top-level keys are dropped.
export function patchState(patch) {
  const clean = {};
  for (const k of STATE_KEYS) if (patch && k in patch) clean[k] = patch[k];
  const next = merge(readState(), clean);
  next.version = 1;
  next.updated = new Date().toISOString();
  ensureCfg();
  const tmp = STATE + ".tmp";
  writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, STATE);
  return next;
}

// Patch coming from the UI: must be a plain object of known keys, small, and can
// never set `verified` (only real checks may, via recordVerified), `lastCheckedAt`
// (only a finished "Check everything and save" may) or `email` (only main's Resend calls may:
// the domain registered there, its status, whether ShipKit added its records).
export const UI_PATCH_MAX_BYTES = 64 * 1024;
function isPlain(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}
function checkKeys(v, depth) {
  if (depth > 8) throw new Error("That change is nested too deeply.");
  if (Array.isArray(v)) { for (const x of v) checkKeys(x, depth + 1); return; }
  if (v && typeof v === "object") {
    for (const k of Object.keys(v)) { if (BAD_KEYS.has(k)) throw new Error(`"${k}" isn't allowed.`); checkKeys(v[k], depth + 1); }
  }
}
export function patchStateFromUi(patch) {
  if (!isPlain(patch)) throw new Error("A settings change must be an object.");
  let size;
  try { size = Buffer.byteLength(JSON.stringify(patch)); } catch { throw new Error("That settings change can't be saved."); }
  if (size > UI_PATCH_MAX_BYTES) throw new Error("That settings change is too large.");
  const clean = {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === "verified" || k === "lastCheckedAt" || k === "email") continue;
    if (!STATE_KEYS.includes(k)) throw new Error(`Unknown setting "${k}".`);
    clean[k] = v;
  }
  checkKeys(clean, 0);
  return patchState(clean);
}

// Record check results: {github: true, cloudflare: false, ...}.
export function recordVerified(results) {
  if (!isPlain(results)) throw new Error("Check results must be an object.");
  const at = new Date().toISOString(), v = {};
  for (const [k, ok] of Object.entries(results)) if (!BAD_KEYS.has(k)) v[k] = { ok: !!ok, at };
  return patchState({ verified: v });
}

export function getPath(obj, path) {
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function dnsOnCloudflare(s) {
  const d = s.domain || {};
  return d.situation === "buy" || d.situation === "cloudflare" ||
    d.situation === "elsewhere-empty" || (d.situation === "elsewhere-live" && d.dnsPlan === "cloudflare");
}

// Which checkable services this person chose.
export function services(s) {
  const p = s.plans || {};
  const list = ["prereqs", "github", "cloudflare"];
  if (p.data === "railway") list.push("railway");
  if (s.domain && s.domain.situation && s.domain.situation !== "none") list.push("domain");
  if (p.ios === "now") { list.push("apple", "xcode"); if (p.iosPath !== "native") list.push("expo"); }
  // Email sending: the key, and — once a domain is registered at Resend — sending from it.
  if (p.email === "yes") { list.push("email"); if (s.email && s.email.domainId) list.push("emaildomain"); }
  return list;
}

// Parse secrets.env text without executing it: NAME='value' lines only; anything
// else ($(...), backticks, export, comments) is plain text, never run.
function parseSecrets(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
    if (m) out.push([m[1], m[2].replace(/^'|'$/g, "")]);
  }
  return out;
}
function readSecretsText() {
  try { return readFileSync(SECRETS, "utf8"); } catch { return ""; }
}

// Returns {NAME: true} for non-empty values only.
export function secretPresence() {
  const out = {};
  for (const [name, value] of parseSecrets(readSecretsText())) if (value.trim()) out[name] = true;
  return out;
}

// Same cleaning and checks as set_secret.sh. Returns the cleaned value or throws
// an Error whose message is safe to show (it never contains the value).
// [[:space:]] as bash/sed see it in a UTF-8 locale on macOS: ASCII whitespace plus
// Unicode spaces such as U+00A0 (not U+200B or U+FEFF).
const SPACE = "[ \\t\\n\\v\\f\\r\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
// The app's wording; set_secret.sh keeps its own Terminal wording (--clipboard).
export const EMPTY_SECRET = "Nothing to save yet — copy the token from the website, then paste it here.";
const trimSpace = (v) => v.replace(new RegExp(`^${SPACE}+`), "").replace(new RegExp(`${SPACE}+$`), "");
export function cleanSecret(name, raw) {
  if (typeof name !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(name)) throw new Error("That isn't a valid secret name.");
  if (typeof raw !== "string") throw new Error(EMPTY_SECRET);
  // set_secret.sh: drop every CR, trim each line, join the lines.
  let v = raw.replace(/\r/g, "").split("\n").map(trimSpace).join("");
  if (v.startsWith(`${name}=`)) v = v.slice(name.length + 1);
  for (const q of ['"', "'", "\u201C", "\u201D", "\u2018", "\u2019"]) {
    if (v.startsWith(q)) v = v.slice(q.length);
    if (v.endsWith(q)) v = v.slice(0, -q.length);
  }
  v = trimSpace(v);
  if (!v) throw new Error(EMPTY_SECRET);
  if (v.includes("'")) throw new Error("That value contains a quote character, which isn't expected. Copy it again from the website.");
  if (!name.endsWith("_PATH") && new RegExp(SPACE).test(v)) throw new Error("That value has a space in the middle — it probably isn't the right thing. Copy just the token and try again.");
  return v;
}

// Save one secret into secrets.env (dir 700, file 600, atomic). Returns {name, length} only.
export function setSecret(name, raw) {
  if (!SECRET_NAMES.includes(name)) throw new Error("ShipKit doesn't save a secret with that name.");
  const value = cleanSecret(name, raw);
  ensureCfg();
  const kept = readSecretsText().split("\n");
  if (kept.length && kept[kept.length - 1] === "") kept.pop();
  const lines = kept.filter((l) => !l.startsWith(`${name}=`));
  lines.push(`${name}='${value}'`);
  const tmp = join(CFG, `.secrets.${process.pid}.${Date.now()}`);
  try {
    writeFileSync(tmp, lines.join("\n") + "\n", { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, SECRETS);
  } catch (e) {
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw new Error(`Couldn't save ${name}: ${e.code || "write failed"}.`, { cause: e });
  }
  return { name, length: [...value].length };
}

// ---------- Token-like strings: guard and redaction ----------
// Shapes of real credentials. Used to refuse writing them into memory files and
// to mask them in any output shown to the person.
export const TOKEN_PATTERNS = [
  /-----BEGIN [A-Z0-9 ]*-----[\s\S]*?(?:-----END [A-Z0-9 ]*-----|$)/g, // PEM blocks (to the end if unterminated)
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, // GitHub
  /\bsk-ant-[A-Za-z0-9_-]{10,}/g, // Anthropic
  /\b[sr]k_live_[A-Za-z0-9]{10,}/g, // Stripe live keys
  /\bre_[A-Za-z0-9_]{20,}/g, // Resend
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g, // JWT
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, // AWS access key IDs
];
export function looksSecret(text) {
  const t = String(text);
  return /-----BEGIN/.test(t) || TOKEN_PATTERNS.some((re) => { re.lastIndex = 0; return re.test(t); });
}

// Exact values stored in secrets.env (8+ characters), longest first. Internal:
// used only to mask them. `names` limits which secrets count.
function storedSecretValues(names) {
  const vals = parseSecrets(readSecretsText())
    .filter(([n, v]) => (!names || names.includes(n)) && v.length >= 8)
    .map(([, v]) => v);
  return [...new Set(vals)].sort((a, b) => b.length - a.length);
}

// Mask token-like strings and stored secret values. Never throws.
export const HIDDEN = "[hidden]";
export function redact(text, { names } = {}) {
  try {
    let t = text == null ? "" : String(text);
    for (const v of storedSecretValues(names)) t = t.split(v).join(HIDDEN);
    for (const re of TOKEN_PATTERNS) { re.lastIndex = 0; t = t.replace(re, HIDDEN); }
    return t;
  } catch {
    return "[output hidden]";
  }
}

export function run(cmd, args, { input, timeout = 60000, env } = {}) {
  return new Promise((resolve) => {
    const child = execFile(cmd, args, { timeout, env: env || process.env, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr), error: err && err.code === "ENOENT" ? "not-found" : undefined });
    });
    if (input !== undefined) { child.stdin.end(input); }
  });
}

// ---------- DNS snapshot / compare (read-only, uses `dig`) ----------
const DOMAIN_RE = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/i;
export function validDomain(d) { return typeof d === "string" && DOMAIN_RE.test(d.trim()); }
const domainArg = (d) => (typeof d === "string" ? d : "").trim().toLowerCase();

function dnsQueries(domain) {
  return [
    ["Email servers (MX)", domain, "MX"],
    ["Text records (TXT, incl. SPF)", domain, "TXT"],
    ["Email policy (DMARC)", `_dmarc.${domain}`, "TXT"],
    ["Google email signature (DKIM)", `google._domainkey.${domain}`, "TXT"],
    ["Main site address (A)", domain, "A"],
    ["www (CNAME)", `www.${domain}`, "CNAME"],
    ["www (A)", `www.${domain}`, "A"],
  ];
}

async function dig(name, type, server) {
  const args = ["+short", "+time=3", "+tries=2", type, name];
  if (server) args.unshift(`@${server}`);
  const r = await run("dig", args, { timeout: 20000 });
  if (r.error === "not-found") throw new Error("The 'dig' tool isn't available on this computer.");
  return r.stdout.split("\n").map((l) => l.trim()).filter(Boolean).sort();
}

export async function dnsSnapshot(domain) {
  domain = domainArg(domain);
  if (!validDomain(domain)) throw new Error("That doesn't look like a domain name (example: lindaspottery.com).");
  const records = [];
  for (const [label, name, type] of dnsQueries(domain)) records.push({ label, name, type, values: await dig(name, type) });
  const snap = { domain, taken: new Date().toISOString(), records };
  ensureCfg();
  writeFileSync(join(CFG, `dns-snapshot-${domain}.json`), JSON.stringify(snap, null, 2) + "\n", { mode: 0o600 });
  return snap;
}

export function readSnapshot(domain) {
  domain = domainArg(domain);
  if (!validDomain(domain)) return null;
  try { return JSON.parse(readFileSync(join(CFG, `dns-snapshot-${domain}.json`), "utf8")); } catch { return null; }
}

// Compare the saved snapshot with what Cloudflare's assigned nameserver will answer.
export async function dnsCompare(domain, ns) {
  domain = domainArg(domain); ns = domainArg(ns).replace(/\.$/, "");
  if (!validDomain(domain)) throw new Error("Invalid domain.");
  if (!validDomain(ns) || !ns.endsWith(".ns.cloudflare.com")) throw new Error("Enter one of the two Cloudflare nameservers, e.g. ada.ns.cloudflare.com");
  const snap = readSnapshot(domain);
  if (!snap) throw new Error("Take a snapshot of your current records first.");
  const rows = [];
  for (const rec of snap.records) {
    const now = await dig(rec.name, rec.type, ns);
    const before = rec.values;
    let result;
    if (before.length === 0 && now.length === 0) result = "none";
    else if (JSON.stringify(before) === JSON.stringify(now)) result = "same";
    else if (now.length === 0) result = "missing";
    else if (rec.type === "A" || (rec.type === "CNAME" && before.length === 0)) result = "proxied?";
    else result = "different";
    rows.push({ label: rec.label, name: rec.name, type: rec.type, before, cloudflare: now, result });
  }
  return { domain, ns, rows, problems: rows.filter((r) => r.result === "missing" || r.result === "different").length };
}

// ---------- Profile rendering ----------
// Only services whose check passed (state.verified) are described as connected.
const LEVEL_TEXT = {
  new: "I'm new to coding. Explain what you're doing in plain language, define any technical term the first time you use it, and give me links I can click. One step at a time. Never ask me to type commands into Terminal if you can run them yourself.",
  comfortable: "I'm comfortable with computers and the Terminal. Be concise; batch steps when you can.",
};
const NAMES = { prereqs: "developer tools on this Mac", github: "GitHub", cloudflare: "Cloudflare", railway: "Railway", domain: "my domain", apple: "App Store Connect key", expo: "Expo", xcode: "Xcode", email: "email sending (Resend)", emaildomain: "sending email from my domain (Resend)" };

export function isVerified(s, svc) { return !!(s.verified && s.verified[svc] && s.verified[svc].ok); }

export function renderProfile(s) {
  const p = s.plans || {}, gh = s.github || {}, cf = s.cloudflare || {}, d = s.domain || {}, rw = s.railway || {}, ap = s.apple || {}, ex = s.expo || {}, em = s.email || {};
  const svc = services(s);
  const V = (k) => isVerified(s, k);
  const proj = s.projectsDir || "~/Projects";
  const onCF = dnsOnCloudflare(s);
  const iosNow = p.ios === "now", expo = p.iosPath !== "native";
  const L = [];
  const today = new Date().toLocaleDateString("en-CA");
  const connected = svc.filter(V), pending = svc.filter((k) => !V(k));

  L.push(`# My build stack${s.name ? ` — ${s.name}` : ""}`, "");
  L.push(`_Updated ${today} by ShipKit from \`~/.config/ai-builder/state.json\`. "Connected" below means a real check passed on that date. To change anything, open ShipKit (\`open -a ShipKit\`) or ask Claude to "continue my setup"._`, "");
  L.push("When I start or work on any software project, use the **connected** accounts and tools below — don't ask me which service to use and don't ask me to log in again. Anything under **Not set up yet** is NOT working: don't assume it is. If a project needs it, offer to finish that part of setup first.", "");
  L.push(`**About me:** ${LEVEL_TEXT[s.level] || LEVEL_TEXT.new}`, "");
  L.push(`**Projects folder:** each project lives in \`${proj}/<project-name>\` (create it if needed).`, "");

  L.push(`## Connected (checked ${today})`);
  if (!connected.length) L.push("- Nothing yet.");
  if (V("prereqs")) L.push(`- **Tools on this Mac:** Homebrew, git, GitHub CLI (\`gh\`), Node.js, Python 3 with \`uv\`, \`jq\`, Cloudflare \`wrangler\`${iosNow ? ", watchman, CocoaPods" + (expo ? ", Expo `eas`" : "") : ""}${p.data === "railway" ? ", `railway`" : ""}. Install other developer tools with \`brew install …\` (no password needed); for Python projects use \`uv\` (\`uv init\`, \`uv add\`, \`uv run\`) rather than the system Python.`);
  if (V("github")) {
    const merge = p.merge === "review"
      ? "Open a PR with `gh pr create` and wait for me to OK it before merging."
      : "Open a PR with `gh pr create`, then merge it with `gh pr merge --squash --delete-branch` once it builds and it's the change I asked for.";
    L.push(`- **Code — GitHub** (\`${gh.username || "my account"}\`, via \`gh\`): new repos are **private** unless I say otherwise (\`gh repo create <name> --private --add-readme --clone\`). Work on a branch. ${merge}`);
  }
  if (V("cloudflare")) L.push(`- **Websites — Cloudflare Workers** with static assets, deployed with \`npx wrangler deploy\`${cf.email ? ` (logged in as ${cf.email})` : ""}. Use for static sites, single-page apps and light APIs (not Cloudflare Pages).${p.data === "cloudflare" ? " **Saving data:** Cloudflare D1 (`npx wrangler d1 create <name>` + a binding in `wrangler.jsonc`)." : ""}`);
  if (V("railway")) L.push(`- **Servers & databases — Railway** via \`railway\`${rw.email ? ` (${rw.email})` : ""}. Postgres: \`railway add --database postgres\`. Plan: ${rw.plan || "Trial"}.${rw.trialStarted ? ` Trial started ${rw.trialStarted} — services stop when the 30-day trial ends unless I pick Free or Hobby; if it's after ${addDays(rw.trialStarted, 25)} and I'm still on Trial, remind me.` : ""} Tell me before anything would cost more.`);
  if (V("domain") && onCF) L.push(`- **Domain — \`${d.name}\`** on Cloudflare DNS${d.zoneId ? ` (Zone ID ${d.zoneId})` : ""}. New projects go on \`<project>.${d.name}\`.`);
  if (iosNow && V("apple")) L.push(`- **iPhone — App Store Connect key** works (Team ID ${ap.teamId || "not saved"}, ${ap.teamType === "COMPANY_OR_ORGANIZATION" ? "organization" : "individual"}). TestFlight uploads are fine when I ask for a build.`);
  if (iosNow && expo && V("expo")) L.push(`- **iPhone builds — Expo/EAS**${ex.username ? ` (\`${ex.username}\`)` : ""}.`);
  if (iosNow && V("xcode")) L.push("- **Xcode** is installed and selected (simulator and local builds work).");
  if (V("email")) {
    L.push(V("emaildomain") && em.domain
      ? `- **Email sending — Resend** (API key works). Sending domain \`${em.domain}\` is verified: send from an address on it, like \`My App <hello@${em.domain}>\`.`
      : `- **Email sending — Resend** (API key works). No verified sending domain yet${em.domain ? ` (\`${em.domain}\` is added at Resend but not verified)` : ""}: Resend only sends test emails, from \`onboarding@resend.dev\` to the address of my Resend account. Don't use it for real users until a domain is verified.`);
  }
  L.push("");

  L.push("## My choices");
  L.push(`- Saving data: ${p.data === "railway" ? "Railway (real server/database)" : p.data === "cloudflare" ? "keep it simple on Cloudflare (D1)" : "none yet — suggest Cloudflare D1 if a project needs it"}.`);
  if (d.situation && d.situation !== "none" && d.name) {
    if (onCF) L.push(`- Domain \`${d.name}\`${d.registrar ? ` (registered at ${d.registrar})` : ""}: DNS ${V("domain") ? "is on Cloudflare" : "is being moved to Cloudflare — **not active yet**, so don't create DNS records or custom domains until the health check passes"}.`);
    else L.push(`- Domain \`${d.name}\`${d.registrar ? ` at ${d.registrar}` : ""}: **left exactly as it is** — DNS is not on Cloudflare. Publish projects at their free \`*.workers.dev\` address so I can link to them from my site. If a project needs \`<name>.${d.name}\`, give me the exact record to add at ${d.registrar || "my registrar"}, step by step.`);
    if (d.protect) L.push(`- Never touch on \`${d.name}\`: ${d.protect}.`);
    L.push(`- Never change the root domain, \`www\`, or email (MX/TXT/DKIM/DMARC) records without asking.`);
  } else if (d.situation === "none") L.push("- No custom domain: use free `*.workers.dev` addresses.");
  if (iosNow) {
    const owner = { me: "me personally", mine: "my own business (sole proprietor)", company: "a company (organization enrollment)", other: "someone else's business" }[ap.owner];
    L.push(`- iPhone apps: ${expo ? "Expo (React Native) — cloud builds with EAS" : "native Swift/Xcode"}${owner ? `; apps belong to ${owner}` : ""}. Bundle IDs: \`com.${slug(gh.username || s.name || "me")}.<appname>\`.`);
  } else if (p.ios === "later") L.push("- iPhone apps: not set up. If I ask for one, run the iPhone part of setup first.");
  L.push("");

  const recipes = [];
  if (V("cloudflare")) recipes.push("- **New website:** `npm create cloudflare@latest` (or a Vite app) → `wrangler.jsonc` with `\"assets\": {\"directory\": \"./dist\"}` → `npx wrangler deploy`. Give me the live link.");
  if (V("cloudflare") && V("domain") && onCF) {
    recipes.push(`- **Subdomain:** add \`"routes": [{"pattern": "<project>.${d.name}", "custom_domain": true}]\` to \`wrangler.jsonc\` and redeploy.`);
    recipes.push(`- **DNS record for something hosted elsewhere:** load secrets, then \`curl -s -X POST "https://api.cloudflare.com/client/v4/zones/${d.zoneId || "<ZONE_ID>"}/dns_records" -H "Authorization: Bearer $CLOUDFLARE_DNS_API_TOKEN" -H "Content-Type: application/json" --data '{"type":"CNAME","name":"<sub>","content":"<target>","proxied":false}'\`. Show me the record first.`);
  }
  if (V("railway")) recipes.push(`- **Backend on Railway:** \`railway init\` → \`railway up\`. Env vars: \`railway variables --set KEY=value\`. Custom domain: \`railway domain api.${d.name || "<domain>"}\` → ${onCF ? "add the CNAME it prints (DNS only)" : `give me the exact record to add at ${d.registrar || "my registrar"}`}.`);
  if (iosNow && V("apple")) {
    if (expo) recipes.push("- **iPhone build (Expo):** each new app needs (1) an app record in App Store Connect (Apps → + → New App, matching bundle ID) — walk me through it; (2) the **first** `eas build --platform ios` run by me in Terminal (Apple asks for my Apple ID and a 2FA code once). After that run `eas build --platform ios --auto-submit` with the secrets loaded (EAS reads `EXPO_ASC_*` and `EXPO_APPLE_TEAM_*`).");
    else recipes.push("- **iPhone build (native):** archive with `xcodebuild`, upload with `xcrun altool --upload-app … --apiKey $ASC_KEY_ID --apiIssuer $ASC_ISSUER_ID`. Creating the App Store Connect app record is manual — walk me through it.");
  }
  if (V("email")) recipes.push(`- **Sending email (Resend):** \`npm install resend\`, then \`new Resend(env.RESEND_API_KEY).emails.send({ from, to, subject, html })\` on the server side only (never in browser code). Put \`RESEND_API_KEY\` into that project's own secrets as below. It is a full-access key: for an app other people use, offer to make a sending-only key for it instead (Resend → API Keys → Create API Key → Sending access).`);
  if (recipes.length) L.push("## Recipes", ...recipes, "");

  if (pending.length) {
    L.push("## Not set up yet — don't assume these work");
    for (const k of pending) L.push(`- ${NAMES[k] || k}${s.verified && s.verified[k] ? ` (last check failed ${localDay(s.verified[k].at)})` : " (never checked)"}`);
    L.push("- To finish: `open -a ShipKit` opens ShipKit where they left off.", "");
  }

  L.push("## Where credentials live (never print, log, or commit these)");
  const logins = [V("github") && "`gh`", V("cloudflare") && "`wrangler`", V("railway") && "`railway`", V("expo") && "`eas`"].filter(Boolean);
  if (logins.length) L.push(`- ${logins.join(", ")} keep their own logins — just run the commands.`);
  const names = Object.keys(secretPresence());
  if (names.length) L.push(`- \`~/.config/ai-builder/secrets.env\` (private file) holds: ${names.join(", ")}. Load it only inside the command that needs it: \`set -a; . ~/.config/ai-builder/secrets.env; set +a; <command>\`. Never cat/echo/grep it. To add or replace a value: \`bash ~/.config/ai-builder/bin/set_secret.sh NAME --clipboard\` after I copy it (never ask me to paste secrets into chat).`);
  if (ap.keyId) L.push(`- App Store Connect key file: \`~/.appstoreconnect/private_keys/AuthKey_${ap.keyId}.p8\`.`);
  L.push("- Per-project secrets go in that project's gitignored `.env` or the host's settings (`wrangler secret put`, `railway variables`) — never in the repo.", "");

  L.push("## Health check");
  L.push("If anything login-related fails: `bash ~/.config/ai-builder/bin/check_setup.sh --record` (or name one service). Fix only what shows ❌. To reconnect an account, open ShipKit (`open -a ShipKit`) — it has Connect buttons — rather than asking me to use Terminal.", "");

  L.push("## Always ask me first");
  L.push("- Anything that costs money: upgrading a plan, buying a domain, paid add-ons.");
  L.push("- Deleting repos, projects, databases, Workers, or DNS records.");
  L.push("- Changing the root domain, `www`, or email DNS records.");
  L.push("- Making a repo public, or submitting an app for App Store review / public release.");
  if (Array.isArray(s.notes) && s.notes.length) { L.push("", "## Notes"); for (const n of s.notes) L.push(`- ${n}`); }
  // State fields are free text: mask anything token-shaped and any stored credential
  // value (IDs and paths in secrets.env are not masked; the profile names them on purpose).
  return redact(L.join("\n") + "\n", { names: CREDENTIAL_NAMES });
}
const CREDENTIAL_NAMES = ["CLOUDFLARE_DNS_API_TOKEN", "RESEND_API_KEY", "ANTHROPIC_API_KEY"];

// Same local-date format as the "Connected (checked …)" heading.
function localDay(iso) { const t = new Date(iso); return isNaN(t) ? "" : t.toLocaleDateString("en-CA"); }
function addDays(iso, n) { const t = new Date(iso); if (isNaN(t)) return iso; t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); }
function slug(x) { return String(x).toLowerCase().replace(/[^a-z0-9]+/g, "") || "me"; }

export function writeProfile(s = readState()) {
  ensureCfg();
  const text = renderProfile(s);
  if (looksSecret(text)) throw new Error(`The profile appears to contain a secret value; not saving. Secrets belong only in ${CFG}/secrets.env.`);
  const tmp = PROFILE + ".tmp";
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, PROFILE);
  return text;
}

// ---------- Memory files (CLAUDE.md, AGENTS.md, GEMINI.md) ----------
export const START = "<!-- ai-builder:start -->";
export const END = "<!-- ai-builder:end -->";
const MANAGED = "<!-- Managed by ShipKit; edits inside these markers are overwritten. -->";

// Put the profile between the markers at the end of targetPath, keeping every
// other line. Backs up to .bak first if the file had content; writes in place so
// a symlinked file stays a symlink. Same result as the old sync_profile.sh upsert.
export function upsertBlock(targetPath, profileText) {
  const text = String(profileText);
  if (looksSecret(text)) throw new Error(`The profile appears to contain a secret value; not saving. Secrets belong only in ${CFG}/secrets.env.`);
  mkdirSync(dirname(targetPath), { recursive: true, mode: 0o700 });
  let old = "";
  try { old = readFileSync(targetPath, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (old.length) copyFileSync(targetPath, targetPath + ".bak");
  const lines = old.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  const keep = [];
  let skip = false; // like the awk script: an unclosed start marker skips to the end
  for (const l of lines) {
    if (l === START) { skip = true; continue; }
    if (l === END) { skip = false; continue; }
    if (!skip) keep.push(l);
  }
  const body = keep.join("\n").replace(/\n+$/, "");
  const out = (body.trim() ? body + "\n\n" : "") + `${START}\n${MANAGED}\n${text}${text.endsWith("\n") ? "" : "\n"}${END}\n`;
  writeFileSync(targetPath, out, { mode: 0o600 });
  return targetPath;
}

function isDir(p) { try { return statSync(p).isDirectory(); } catch { return false; } }

// Render, guard and write build-stack.md, then upsert it into ~/.claude/CLAUDE.md
// and, when used, ~/.codex/AGENTS.md and ~/.gemini/GEMINI.md. Returns paths written.
export function writeMemoryFiles(s = readState()) {
  const text = writeProfile(s);
  const tools = Array.isArray(s.plans && s.plans.tools) ? s.plans.tools : [];
  const written = [PROFILE, upsertBlock(join(HOME, ".claude", "CLAUDE.md"), text)];
  if (isDir(join(HOME, ".codex")) || tools.includes("codex")) written.push(upsertBlock(join(HOME, ".codex", "AGENTS.md"), text));
  if (isDir(join(HOME, ".gemini")) || tools.includes("gemini")) written.push(upsertBlock(join(HOME, ".gemini", "GEMINI.md"), text));
  return written;
}

export function fileExists(p) { return existsSync(p); }
