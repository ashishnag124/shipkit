#!/usr/bin/env node
// Local setup window for builder-accounts-setup.
// - Listens on 127.0.0.1 only, on a random port, behind a one-time token
//   (in the link, and in a same-site cookie so reloading the tab works).
// - Saves answers to ~/.config/ai-builder/state.json and secrets via set_secret.sh.
// - Runs installs and account logins as background jobs the page can watch.
// - Never sends a secret value back to the page.
// Start: bash ~/.config/ai-builder/bin/open_setup.sh   (or node server.mjs [--no-open])
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, chmodSync, existsSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  HOME, CFG, PROFILE, readState, patchState, services, secretPresence, run, dnsSnapshot, dnsCompare,
  readSnapshot, SECRET_NAMES, validDomain,
} from "../lib.mjs";

process.env.PATH = [join(HOME, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", process.env.PATH].join(":");
const GUI = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(GUI, "..");
const TOKEN = randomBytes(24).toString("hex");
const CHECKS = ["prereqs", "github", "cloudflare", "railway", "domain", "apple", "expo", "xcode", "memory"];
const IDLE_MS = 4 * 60 * 60 * 1000;
const URLF = join(CFG, "setup-window.url"), PIDF = join(CFG, "setup-window.pid");
let port = 0, idleTimer;

function cleanup() { try { rmSync(URLF); } catch {} try { if (readFileSync(PIDF, "utf8").trim() === String(process.pid)) rmSync(PIDF); } catch {} for (const j of jobs.values()) try { j.proc?.kill(); } catch {} }
function quit(code = 0) { cleanup(); process.exit(code); }
process.on("SIGINT", () => quit(0)); process.on("SIGTERM", () => quit(0));
function bump() { clearTimeout(idleTimer); idleTimer = setTimeout(() => { console.log("Closing setup window after 4 idle hours."); quit(0); }, IDLE_MS); }

function send(res, code, body, type = "application/json", extra = {}) {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", ...extra });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}
const hostOk = (req) => [`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host || "");
const originOk = (req) => !req.headers.origin || [`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(req.headers.origin);
const cookieToken = (req) => (/(?:^|;\s*)setup_t=([a-f0-9]+)/.exec(req.headers.cookie || "") || [])[1];

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch { reject(new Error("bad json")); } });
    req.on("error", reject);
  });
}

function parseCheck(out) {
  const items = [];
  for (const line of out.split("\n")) {
    const m = line.match(/^(✅|❌|⚪)\s+(.*)$/u);
    if (m) items.push({ status: m[1] === "✅" ? "ok" : m[1] === "❌" ? "bad" : "off", text: m[2] });
  }
  return items;
}
async function check(svc) {
  const r = await run("bash", [join(SCRIPTS, "check_setup.sh"), "--record", svc], { timeout: 180000 });
  const items = parseCheck(r.stdout);
  const ok = !!readState().verified?.[svc]?.ok;
  return { service: svc, ok, items };
}

async function setSecret(name, value) {
  if (!SECRET_NAMES.includes(name)) throw new Error("Unknown secret name.");
  if (typeof value !== "string" || !value.trim()) throw new Error("Nothing to save — paste the value first.");
  const r = await run("bash", [join(SCRIPTS, "set_secret.sh"), name], { input: value });
  const msg = (r.stdout + r.stderr).trim();
  if (r.code !== 0) throw new Error(msg || "Couldn't save.");
  return msg;
}

// ---------- background jobs (installs and logins) ----------
const jobs = new Map();
const stripAnsi = (t) => t.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r/g, "\n");
const cleanEnv = () => { const e = { ...process.env }; for (const k of ["GH_TOKEN", "GITHUB_TOKEN", "CLOUDFLARE_API_TOKEN", "RAILWAY_TOKEN", "RAILWAY_API_TOKEN", "EXPO_TOKEN"]) delete e[k]; return e; };
const which = async (cmd) => { const r = await run("bash", ["-lc", `command -v ${cmd}`], { env: process.env }); return r.code === 0 ? r.stdout.trim() : null; };

function startJob(key, cmd, args, { env, timeoutMs = 15 * 60000, onDone } = {}) {
  const cur = jobs.get(key);
  if (cur && cur.state === "running") return cur;
  const job = { key, state: "running", out: "", code: null, url: null, started: Date.now() };
  let proc;
  try { proc = spawn(cmd, args, { env: env || process.env, stdio: ["pipe", "pipe", "pipe"] }); }
  catch (e) { job.state = "failed"; job.out = e.message; jobs.set(key, job); return job; }
  job.proc = proc;
  const feed = (b) => {
    job.out = (job.out + stripAnsi(String(b))).slice(-6000);
    const code = job.out.match(/code[^A-Z0-9]{0,20}([A-Z0-9]{4}-[A-Z0-9]{4})/i);
    if (code) job.code = code[1].toUpperCase();
    const url = job.out.match(/https:\/\/[^\s"'<>]+/g);
    if (url) job.url = url[url.length - 1];
  };
  proc.stdout.on("data", feed); proc.stderr.on("data", feed);
  proc.on("error", (e) => { job.state = "failed"; job.out += `\n${e.message}`; });
  const timer = setTimeout(() => { try { proc.kill(); } catch {} job.out += "\nTimed out."; }, timeoutMs);
  proc.on("close", async (c) => {
    clearTimeout(timer); job.exit = c; job.proc = null;
    if (c === 0 && onDone) { try { await onDone(job); } catch (e) { job.out += `\n${e.message}`; } }
    job.state = c === 0 ? "done" : "failed";
  });
  jobs.set(key, job);
  return job;
}
const jobView = (j) => j && { key: j.key, state: j.state, code: j.code, url: j.url, tail: j.out.split("\n").filter(Boolean).slice(-12).join("\n"), seconds: Math.round((Date.now() - j.started) / 1000) };

async function gitIdentity(apply) {
  const get = async (k) => (await run("git", ["config", "--global", "--get", k])).stdout.trim();
  const cur = { name: await get("user.name"), email: await get("user.email") };
  const u = await run("gh", ["api", "user", "--jq", "[.id,.login,(.name // .login)]|@tsv"], { env: cleanEnv() });
  if (u.code !== 0) return { current: cur, proposed: null };
  const [id, login, name] = u.stdout.trim().split("\t");
  const proposed = { name, email: `${id}+${login}@users.noreply.github.com` };
  patchState({ github: { username: login } });
  if (apply) {
    await run("git", ["config", "--global", "user.name", proposed.name]);
    await run("git", ["config", "--global", "user.email", proposed.email]);
    await run("git", ["config", "--global", "init.defaultBranch", "main"]);
    return { current: proposed, proposed, applied: true };
  }
  return { current: cur, proposed };
}

const LOGINS = {
  github: async () => ["gh", ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"], { ...cleanEnv(), GH_BROWSER: "/usr/bin/true" },
    async () => { await run("gh", ["auth", "setup-git"], { env: cleanEnv() }); const g = await gitIdentity(false); if (g.proposed && !g.current.email) await gitIdentity(true); }],
  cloudflare: async () => (await which("wrangler")) ? ["wrangler", ["login"], cleanEnv()] : ["npx", ["--yes", "wrangler", "login"], cleanEnv()],
  "cloudflare-device": async () => (await which("wrangler")) ? ["wrangler", ["login", "--device"], cleanEnv()] : ["npx", ["--yes", "wrangler", "login", "--device"], cleanEnv()],
  expo: async () => ["eas", ["login", "--browser"], cleanEnv()],
  // Railway's login wants a terminal; `script` gives it one on macOS.
  railway: async () => process.platform === "darwin" ? ["script", ["-q", "/dev/null", "railway", "login"], cleanEnv()] : ["railway", ["login"], cleanEnv()],
};
const MAC = { clt: ["clt"], homebrew: ["homebrew"], xcode: ["xcode"] };

function stateView() {
  const s = readState();
  const domain = s.domain?.name;
  return {
    state: s, services: services(s), secrets: secretPresence(), platform: process.platform, arch: process.arch,
    snapshot: domain && validDomain(domain) ? readSnapshot(domain) : null,
    jobs: Object.fromEntries([...jobs.values()].map((j) => [j.key, jobView(j)])),
  };
}

const READONLY_RULES = [
  "Bash(bash ~/.config/ai-builder/bin/check_setup.sh:*)", "Bash(bash ~/.config/ai-builder/bin/mac_setup.sh status:*)",
  "Bash(gh auth status:*)", "Bash(gh api user:*)", "Bash(npx --yes wrangler whoami:*)", "Bash(npx wrangler whoami:*)",
  "Bash(wrangler whoami:*)", "Bash(railway whoami:*)", "Bash(eas whoami:*)",
];

const api = {
  "GET /api/state": async () => stateView(),
  "POST /api/state": async (b) => { patchState(b.patch || {}); return stateView(); },
  "POST /api/secret": async (b) => ({ message: await setSecret(b.name, b.value), secrets: secretPresence() }),
  "POST /api/check": async (b) => { if (!CHECKS.includes(b.service)) throw new Error("Unknown check."); return check(b.service); },

  "GET /api/mac": async () => {
    const r = await run("bash", [join(SCRIPTS, "mac_setup.sh"), "status"], { timeout: 60000 });
    const items = {};
    for (const l of r.stdout.split("\n")) { const [id, st, ...rest] = l.split(" "); if (id) items[id] = { state: st, detail: rest.join(" ") }; }
    return { items, jobs: stateView().jobs };
  },
  "POST /api/mac": async (b) => {
    const s = readState();
    let args;
    if (b.action === "tools") { args = ["tools"]; if (s.plans?.ios === "now") args.push("ios"); if (s.plans?.data === "railway") args.push("railway"); }
    else if (MAC[b.action]) args = MAC[b.action];
    else throw new Error("Unknown action.");
    return jobView(startJob(`mac-${b.action}`, "bash", [join(SCRIPTS, "mac_setup.sh"), ...args], { timeoutMs: 60 * 60000 }));
  },

  "POST /api/login": async (b) => {
    const def = LOGINS[b.service]; if (!def) throw new Error("Unknown login.");
    if (b.restart) { const j = jobs.get(`login-${b.service}`); try { j?.proc?.kill(); } catch {} jobs.delete(`login-${b.service}`); }
    const [cmd, args, env, onDone] = await def();
    return jobView(startJob(`login-${b.service}`, cmd, args, { env, onDone }));
  },
  "POST /api/job": async (b) => jobView(jobs.get(String(b.key))) || { state: "none" },

  "POST /api/git-identity": async (b) => gitIdentity(!!b.apply),

  "POST /api/asc-key": async (b) => {
    const m = String(b.filename || "").match(/^AuthKey_([A-Z0-9]{8,12})\.p8$/);
    if (!m) throw new Error("Choose the file named like AuthKey_ABC123XYZ9.p8 from your Downloads folder.");
    const pem = String(b.content || "");
    if (!/-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/.test(pem) || pem.length > 2000) throw new Error("That file doesn't look like an App Store Connect key.");
    const keyId = m[1], dir = join(HOME, ".appstoreconnect", "private_keys");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    try { chmodSync(join(HOME, ".appstoreconnect"), 0o700); chmodSync(dir, 0o700); } catch {}
    const path = join(dir, `AuthKey_${keyId}.p8`);
    writeFileSync(path, pem.trim() + "\n", { mode: 0o600 }); chmodSync(path, 0o600);
    await setSecret("ASC_KEY_ID", keyId); await setSecret("ASC_KEY_PATH", path);
    if (readState().plans?.iosPath !== "native") { await setSecret("EXPO_ASC_KEY_ID", keyId); await setSecret("EXPO_ASC_API_KEY_PATH", path); }
    patchState({ apple: { keyId } });
    return { keyId, secrets: secretPresence() };
  },
  "POST /api/apple-ids": async (b) => {
    const expo = readState().plans?.iosPath !== "native", out = {};
    if (b.issuerId !== undefined) {
      const v = String(b.issuerId).trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) throw new Error("The Issuer ID looks like 57246542-96fe-1a63-e053-0824d011072a (letters, numbers and dashes).");
      await setSecret("ASC_ISSUER_ID", v); if (expo) await setSecret("EXPO_ASC_ISSUER_ID", v); out.issuer = true;
    }
    if (b.teamId !== undefined) {
      const v = String(b.teamId).trim().toUpperCase(), type = b.teamType === "COMPANY_OR_ORGANIZATION" ? "COMPANY_OR_ORGANIZATION" : "INDIVIDUAL";
      if (!/^[A-Z0-9]{10}$/.test(v)) throw new Error("The Team ID is 10 letters/numbers, like A1B2C3D4E5.");
      patchState({ apple: { teamId: v, teamType: type } });
      if (expo) { await setSecret("EXPO_APPLE_TEAM_ID", v); await setSecret("EXPO_APPLE_TEAM_TYPE", type); }
      out.team = true;
    }
    return { ...out, secrets: secretPresence(), state: readState() };
  },

  "POST /api/whois": async (b) => {
    const d = String(b.domain || "").trim().toLowerCase();
    if (!validDomain(d)) throw new Error("Type your domain first, like yourname.com.");
    const r = await run("whois", [d], { timeout: 20000 });
    if (r.error === "not-found") throw new Error("Couldn't look it up on this computer.");
    const raw = (r.stdout.match(/Registrar:\s*(.+)/i) || [])[1]?.trim() || "";
    const known = [["godaddy", "GoDaddy"], ["squarespace", "Squarespace"], ["google", "Squarespace"], ["namecheap", "Namecheap"], ["porkbun", "Porkbun"], ["cloudflare", "Cloudflare"], ["wix", "Other"], ["tucows", "Other"]];
    const hit = known.find(([k]) => raw.toLowerCase().includes(k));
    return { raw, registrar: hit ? hit[1] : raw ? "Other" : "" };
  },

  "POST /api/dns/snapshot": async (b) => ({ snapshot: await dnsSnapshot(String(b.domain || "")) }),
  "POST /api/dns/compare": async (b) => dnsCompare(String(b.domain || ""), String(b.ns || "")),

  "POST /api/permissions": async () => {
    const path = join(HOME, ".claude", "settings.json");
    let settings = {};
    if (existsSync(path)) {
      try { settings = JSON.parse(readFileSync(path, "utf8")); } catch { throw new Error("Claude's settings file couldn't be read, so I didn't change it. Ask Claude to look at ~/.claude/settings.json."); }
      writeFileSync(path + ".bak", readFileSync(path));
    }
    settings.permissions = settings.permissions || {};
    const allow = new Set(settings.permissions.allow || []); READONLY_RULES.forEach((r) => allow.add(r));
    settings.permissions.allow = [...allow];
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(settings, null, 2) + "\n");
    patchState({ status: { permissions: "done" } });
    return { ok: true };
  },

  "POST /api/finish": async () => {
    const s = readState();
    const dir = (s.projectsDir || "~/Projects").replace(/^~(?=\/|$)/, HOME);
    if (dir.startsWith(HOME + "/")) mkdirSync(dir, { recursive: true });
    const r = await run("bash", [join(SCRIPTS, "sync_profile.sh"), "--verify"], { timeout: 300000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
    patchState({ status: { memory: "done" } });
    const v = readState().verified || {};
    const svc = services(readState());
    return { connected: svc.filter((k) => v[k]?.ok), notYet: svc.filter((k) => !v[k]?.ok), tools: readState().plans?.tools || [] };
  },
  "GET /api/profile": async () => ({ text: existsSync(PROFILE) ? readFileSync(PROFILE, "utf8") : "" }),
  "POST /api/shutdown": async () => { setTimeout(() => quit(0), 200); return { bye: true }; },
};

const server = createServer(async (req, res) => {
  bump();
  if (!hostOk(req)) return send(res, 403, "Forbidden", "text/plain");
  const url = new URL(req.url, `http://127.0.0.1:${port}`);

  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
    if (url.searchParams.get("t") !== TOKEN && cookieToken(req) !== TOKEN) {
      return send(res, 403, "<main style='font:20px/1.5 system-ui;padding:3em;max-width:40em'><h1 style='font-size:26px'>This setup page has closed</h1><p>Your progress is saved. To open it again, go back to Claude and type:</p><p style='font-size:22px;background:#eef3fb;padding:12px 16px;border-radius:10px'><b>open my setup window</b></p></main>", "text/html; charset=utf-8");
    }
    const html = readFileSync(join(GUI, "index.html"), "utf8").replace("__SETUP_TOKEN__", TOKEN);
    return send(res, 200, html, "text/html; charset=utf-8", { "Set-Cookie": `setup_t=${TOKEN}; HttpOnly; SameSite=Strict; Path=/` });
  }

  const handler = api[`${req.method} ${url.pathname}`];
  if (!handler) return send(res, 404, { error: "Not found" });
  if (req.headers["x-setup-token"] !== TOKEN || !originOk(req)) return send(res, 403, { error: "Forbidden" });
  if (req.method === "POST" && !(req.headers["content-type"] || "").startsWith("application/json")) return send(res, 415, { error: "JSON only" });
  try { send(res, 200, await handler(req.method === "POST" ? await readBody(req) : {})); }
  catch (e) { send(res, 400, { error: e.message || "Something went wrong." }); }
});

server.listen(Number(process.env.PORT || 0), "127.0.0.1", async () => {
  port = server.address().port;
  const link = `http://127.0.0.1:${port}/?t=${TOKEN}`;
  mkdirSync(CFG, { recursive: true, mode: 0o700 });
  writeFileSync(URLF, link + "\n", { mode: 0o600 });
  writeFileSync(PIDF, String(process.pid) + "\n", { mode: 0o600 });
  console.log(`\nSetup window is running:\n\n  ${link}\n\nLeave this running until you click 'Close setup' in the window.\n`);
  bump();
  if (!process.argv.includes("--no-open") && process.platform === "darwin") await run("open", [link]);
});
