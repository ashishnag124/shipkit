# ShipKit — build brief for Claude Code

You are taking over a project mid-flight. Read this whole file, then `docs/REVIEWS.md`, then skim `legacy/builder-accounts-setup/` before writing any code. Work in this folder (it becomes the repo). Use a task list. Ask me (Ashish) only when a decision is genuinely mine or something can't be done without me (certificates, secrets, real-Mac clicks); otherwise make the call, note it in `docs/DECISIONS.md`, and keep going.

---

## 1. What ShipKit is

A **Mac desktop app** that gets a non-technical person fully set up so **Claude Code** can build, ship and share real web and iPhone apps for them — and then tells Claude about it, so every future Claude Code session already knows which accounts and tools to use.

It installs the developer toolkit, walks them through creating and connecting accounts (GitHub, Cloudflare, their domain, optional Railway, Apple App Store Connect + Expo/Xcode), **verifies each one with a real check**, stores secrets privately on the Mac, and writes a "build stack" profile into Claude Code's global memory.

Audience: my family first (think a 62-year-old who has never opened Terminal, and a 35-year-old impatient skimmer — see personas in `docs/REVIEWS.md`), then anyone. Distributed from a **public GitHub repo** via GitHub Releases (and a download link on my website, e.g. ashishnag.com), **not** the Mac App Store.

### Success bar
- Both review personas score **≥ 7/10 on Usability, Simplicity and Overall** (currently 4–5). Iterate until they do (§9).
- A brand-new Mac with only ShipKit downloaded ends with: toolkit installed, chosen accounts connected and verified, secrets private, Claude Code memory written with only verified facts — **without the person ever typing into Terminal** except where truly unavoidable (and then with one copyable line and a clear explanation).

---

## 2. Decisions already made (don't relitigate)

| Topic | Decision |
|---|---|
| App type | **Electron** (reuses the existing HTML UI and Node logic; bundles its own Node so nothing must be installed first). |
| Packaging | **electron-builder**. macOS targets **dmg + zip** (zip is required for auto-update). Build **arm64 and x64** (or universal — pick one, document why). |
| Signing | **Developer ID Application** signing + **notarization** with my Apple Developer account. Hardened runtime. Not sandboxed (it must run installers and CLIs). |
| Releases | GitHub Actions on a **macos** runner builds, signs, notarizes, staples and publishes to **GitHub Releases** on tag push (`v*`). |
| Updates | **electron-updater** with the GitHub provider; check on launch, prompt to restart. (Squirrel.Mac requires the app to be signed.) |
| Repo | New **public** repo `shipkit` under the GitHub account `gh` is logged in as on this Mac. MIT license unless I say otherwise. |
| Name | **ShipKit**. Bundle ID `com.<my-github-username>.shipkit` unless you find a better existing convention of mine. |
| Platform | macOS only (iPhone work requires a Mac). Show a friendly "Mac only" message elsewhere. |

Why signing matters (for the README): since macOS Sequoia, unsigned/unnotarized apps can't be opened by Control-click; users must go to System Settings → Privacy & Security → Open Anyway. That's a dead end for the target audience.

---

## 3. Starting point — what's in `legacy/builder-accounts-setup/`

It began as a Claude **skill**; we pivoted to an app. Reuse the logic, not the skill packaging.

| File | State | Notes |
|---|---|---|
| `scripts/lib.mjs` | **Current (round 3)** | State file, `services()`, secret presence (never values), DNS snapshot/compare via `dig`, `renderProfile()` which describes **only verified services** as connected and lists the rest under "Not set up yet". |
| `scripts/state.mjs` | Current | CLI over state: `get/set/services/secrets/render/verify/dns-snapshot/dns-compare`. |
| `scripts/check_setup.sh` | **Current (round 3)** | ✅/❌/⚪ checks per service; `--record` writes pass/fail to `state.verified`; covers the full toolkit via `mac_setup.sh status`. Parses secrets without executing them. |
| `scripts/mac_setup.sh` | **New (round 3), untested on a Mac** | `status | bootstrap | clt | homebrew | shellenv | tools [ios] [railway] | xcode`. Homebrew via the official signed `.pkg` (Apple Silicon only; Intel falls back to the Terminal script), CLT via `xcode-select --install`, Xcode via App Store link, toolkit via `brew install` + `npm -g`. |
| `scripts/set_secret.sh` | Current | Saves one secret (clipboard / hidden prompt / stdin), cleans paste mistakes (spaces, quotes, curly quotes, `NAME=` prefix), rejects bad values, writes `NAME='value'` with chmod 600. Never prints values. |
| `scripts/sync_profile.sh` | Current | `--verify` runs checks first; renders profile; writes it between `<!-- ai-builder:start/end -->` markers in `~/.claude/CLAUDE.md` (and Codex/Gemini files if present), keeping other content, `.bak` backup, secret-pattern guard. |
| `scripts/preflight.sh` | Current | Finds leftover token variables (names + file:line only), stale GitHub logins, git identity, other AI tools, earlier progress. |
| `scripts/verify_asc.mjs` | Current | Signs an ES256 JWT with the `.p8` and calls App Store Connect `GET /v1/apps`. |
| `scripts/open_setup.sh`, `scripts/install.sh` | Skill-era | Replace with app behavior. |
| `scripts/gui/server.mjs` | **Round 3, partial** | Token-protected localhost API incl. background **jobs** for installs and logins (`gh auth login --web` with `GH_BROWSER=/usr/bin/true` + code parsing; `wrangler login` / `--device`; `eas login --browser`; Railway via `script -q /dev/null railway login` for a pty), whois registrar lookup, permissions opt-in, `/api/finish` → `sync_profile.sh --verify`. **Port its handlers into the Electron main process.** |
| `scripts/gui/index.html` | **Round 2 UI — out of date** | Works against the round-2 API; does NOT yet implement the round-3 fixes (honest status, keep scroll, in-window logins, Mac checklist, domain split, etc.). Rebuild it per §5–6. |
| `references/*.md`, `SKILL.md`, `INSTALL.md` | Skill-era docs | Accurate domain knowledge (click paths, gotchas). Mine them for copy; don't ship them as-is. |

Runtime data lives in `~/.config/ai-builder/` (`state.json`, `secrets.env`, `build-stack.md`, `dns-snapshot-*.json`). Keep that location (or migrate it to `~/.config/shipkit/` with a one-time migration — your call, document it).

---

## 4. Target architecture

```
shipkit/
  package.json, electron-builder.yml (or "build" in package.json)
  src/main/            # Electron main process
    main.js            # window, menu, single-instance lock, updater, IPC registration
    core/              # framework-free logic (ported from lib.mjs + server.mjs handlers)
      state.js secrets.js checks.js jobs.js mac.js logins.js dns.js profile.js claude.js
    ipc.js             # ipcMain.handle(...) → core
    devserver.js       # OPTIONAL: same core over localhost HTTP for browser/Playwright testing (dev only, never in release)
  src/preload/preload.js   # contextBridge exposes a minimal, typed API; nothing else
  src/renderer/        # the UI (plain HTML/CSS/JS or a small framework — keep it light)
  resources/scripts/   # check_setup.sh, mac_setup.sh, set_secret.sh, state.mjs, lib.mjs, sync_profile.sh, preflight.sh, verify_asc.mjs
  resources/claude/    # SKILL.md for the thin Claude integration (§7)
  test/                # unit + integration + e2e
  .github/workflows/   # ci.yml (lint/test on PR), release.yml (sign/notarize/publish on tag)
  docs/                # DECISIONS.md, REVIEWS.md, RELEASING.md, ARCHITECTURE.md
```

Hard requirements:
- **Electron security:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, strict CSP (no remote scripts), block navigation and `window.open` except via `shell.openExternal` to an **allowlist** of https hosts (github.com, dash.cloudflare.com, railway.com, expo.dev, developer.apple.com, appstoreconnect.apple.com, account.apple.com, apps.apple.com, nodejs.org, brew.sh, registrar sites). IPC handlers validate every argument.
- **Secrets never reach the renderer.** Renderer gets presence flags only. Secret inputs are sent once to main, written via `set_secret.sh` semantics (or a JS port with identical cleaning/validation), and never logged. Redact token-like strings from any job output shown in the UI.
- **Child processes:** always `execFile`/`spawn` with argument arrays, never a shell string with user input.
- **PATH:** apps launched from Finder don't get the shell PATH. Prepend `~/.local/bin:/opt/homebrew/bin:/usr/local/bin` for every child process, and re-detect tools after installs.
- **Node for scripts:** the user's Mac may have no Node. When the app runs a `.mjs` script, run it with `process.execPath` and `ELECTRON_RUN_AS_NODE=1` (or call the JS core directly). The shell scripts must keep working standalone for Claude (they look for `node` on PATH; after the toolkit install there will be one).
- **Install the scripts for Claude:** on first run and on every update, copy `resources/scripts` to `~/.config/ai-builder/bin/` (chmod 700) so Claude can run checks even if ShipKit is deleted.
- **Single instance**, window remembers size; minimum width that works on a 13" laptop beside another window (design for ~760px wide).
- **Logging:** `electron-log` to `~/Library/Logs/ShipKit/`, with secrets redacted. A "Copy diagnostics" button in Help gathers app version, macOS version, arch, `check_setup.sh` output (no secrets) for me to debug remotely.

---

## 5. Product flow (screens)

Keep the tone and strengths from v2 (plain words, one-line "what this is", costs up front, Copy buttons, "Don't touch it" default for live domains). Fix everything in `docs/REVIEWS.md`. Steps adapt to the person's answers.

1. **Welcome** — name; "How comfortable are you?" (*Explain everything* / *I'm comfortable*) and make it **actually change** the UI (fallback Terminal help expanded vs hidden, glossary shown vs hidden). One consistent time estimate computed from their choices.
2. **What you'll build** — progressive reveal, one question at a time: saving data (none / simple → Cloudflare D1 / real server → Railway); iPhone (no / later / now → Expo (recommended) or native; **who will the app belong to?**); domain (none / buy / already on Cloudflare / elsewhere-empty / elsewhere-live → *Don't touch it (recommended)* or *Move carefully*); registrar with **"Not sure — find out for me"** (whois). "More options" (collapsed): merge policy, other AI tools (Cursor/Codex/Gemini). Live cost table that's accurate to the choices.
3. **Start the long waits** (only if relevant): Apple Developer enrollment (with the ownership advice), **start the Xcode download** from the App Store, and (if moving a domain) nothing yet — the domain step handles it. Two explicit buttons: "I've started it" / "I'll do it later" (→ pending, and resume brings them back).
4. **Set up your Mac** — a checklist that refreshes itself every few seconds, one button per row, never Terminal on Apple Silicon:
   - Apple developer tools (CLT) → triggers Apple's pop-up; row updates when done.
   - Homebrew → downloads the official signed `.pkg` and opens Apple's installer (Continue → Agree → Install → Mac password). Intel: one copyable Terminal line with explanation.
   - Developer tools → one "Install all" button: git, GitHub CLI, Node.js, Python 3 + uv, jq, Cloudflare wrangler; iPhone: watchman, CocoaPods, Expo eas-cli; Railway: railway CLI. Live progress ("Installing Python… 4 of 9").
   - (Claude Code itself: detect `claude`; if missing, offer to install it using the **current official installer** — look up the command at code.claude.com docs at build time, don't hard-code from memory.)
   - Add `~/.local/bin` and `brew shellenv` to `~/.zprofile` (idempotent).
5. **GitHub** — have an account? sign-up steps (passkey for 2FA, save recovery codes). **"Connect GitHub"** runs `gh auth login --web` as a job: show the one-time code huge with **"Copy code & open GitHub"**, then auto-detect completion, run `gh auth setup-git`, auto-apply git identity (`<id>+<login>@users.noreply.github.com`) if none is set, otherwise offer it with "this doesn't change your email account". Fallback: Terminal line in a collapsed "Having trouble?".
6. **Cloudflare** — sign-up steps with a bold **"If Cloudflare asks you to add a website or domain, click Skip — we'll do that later (or never, if you chose Don't touch it)."** "Connect Cloudflare" runs `wrangler login` (browser Allow; "it lists many permissions — that's normal"), fallback `--device` code flow.
7. **Your domain** (only if chosen):
   - *Don't touch it*: a short confirmation screen (it's done; the "don't touch" note is always saved). No fake 15-minute estimate.
   - *Buy*: Cloudflare Registrar, confirm price first.
   - *Elsewhere, empty*: **Part 1 (now)** — continuously numbered: add domain to Cloudflare (Free plan) → open registrar (GoDaddy: **Domain Portfolio** → domain → DNS → Nameservers → Change → "I'll use my own nameservers"; expect a warning to Continue and possibly an emailed verification code; plus Squarespace/Namecheap/Porkbun/Other) → turn off DNSSEC if on → change nameservers → "Check nameservers now". Then **pending: "Waiting for Cloudflare (usually under an hour)"**. **Part 2 (after active)** — only shown once the check passes: "Edit zone DNS" token (paste field) + Zone ID.
   - *Elsewhere, live, move carefully*: snapshot records → add to Cloudflare → enter one assigned nameserver → **compare** (must match for MX/TXT/DMARC/DKIM; explain "DNS only" grey cloud for the existing site) → DNSSEC off → switch → "send yourself a test email" confirmation → Part 2.
8. **Railway** (only if chosen) — honest trial explanation (services stop at day 30 unless they pick Free or Hobby), sign in with GitHub, "Limited Trial" note, Connect via the pty job (fallback Terminal), plan picker, **"Add a reminder to my calendar"** (.ics for day 25).
9. **iPhone apps** (only if now) — waiting-for-Apple state that resumes cleanly; Team ID + Individual/Organization; App Store Connect API key steps (Team Keys, Request Access, **App Manager**, download-once warning), Issuer ID field, `.p8` file picker (moved to `~/.appstoreconnect/private_keys/`, chmod 600, Key ID from filename; also sets the `EXPO_ASC_*`/`EXPO_APPLE_TEAM_*` secrets for Expo), live verification; Expo "Connect" (`eas login --browser`) with the note that the first `eas build` is run once by them; Xcode: installed? selected? ("Xcode → Settings → Locations → Command Line Tools → choose Xcode"; open once, accept, install iOS platform).
10. **Save & finish** — one button "Check everything and save": runs all checks with live progress, writes memory with only verified facts, then shows **Connected** (green) and **Not working yet** (amber, each with "Fix this" jumping to its step). Optional: "Let Claude run the read-only checks without asking" (adds allow rules to `~/.claude/settings.json`, backup first). Projects folder (default `~/Projects`, created). Next step text: "In the **Claude** app (not Terminal), type: *Setup's done — do the test deploy.*" Cursor/Codex users get a Copy button for the profile text. Close.

Navigation & status rules (these are the core of the usability fix):
- **"Continue" runs that step's check.** Pass → ✓ and move on. Fail → stay, show amber "Not working yet" with the failing items in plain words, **Try again** and **Finish this later** (→ pending, amber dot). Never mark ✓ without a passing check.
- Resume always lands on the **first step that isn't ✓** (pending included), with a "Welcome back — last time you were waiting for …" banner.
- Never jump to the top on re-render; scroll results into view. Only step changes scroll to the step heading.
- Narrow layout: step list collapses into a one-line "Step 5 of 9 · GitHub ▾".
- Before any external page opens: "This opens in your browser. When you're done there, come back to ShipKit." (ShipKit is a separate window now, which already removes the lost-tab problem.)
- If a job or check fails unexpectedly, show what happened in plain words + "Copy diagnostics".

---

## 6. Claude integration (the reason this exists)

ShipKit changes the person's Claude Code setup by writing files — no skill required for that:
1. `~/.claude/CLAUDE.md` — the build-stack block between markers (keep everything else; `.bak` first). Rendered by `renderProfile()`; only verified services are "Connected"; unfinished ones are "Not set up yet — don't assume these work". Includes: about-me level, projects folder, toolkit and "use `brew install …` / `uv` freely", per-service defaults and recipes, where credentials live (names only), health-check command, ask-first rules.
2. `~/.claude/settings.json` — **opt-in** read-only allow rules (backup first, merge, never remove existing).
3. A **thin skill** at `~/.claude/skills/shipkit/SKILL.md`: when the user says "continue my setup", "check my setup", "open ShipKit", or a check fails → run `open -a ShipKit` or `bash ~/.config/ai-builder/bin/check_setup.sh --record`; for "do the test deploy" → the smoke test (private repo with `--add-readme`, branch → PR → merge per policy, `npx wrangler deploy`, workers.dev link; custom subdomain only if `dig NS` shows Cloudflare; handle the first-deploy workers.dev subdomain prompt).
4. Codex `~/.codex/AGENTS.md` / Gemini `~/.gemini/GEMINI.md` if present.

The Claude chat app's memory isn't file-based — offer a "Copy summary for the Claude app" button only if they ticked it.

---

## 7. Build, sign, release

- `npm run dev` (Electron with reload), `npm test`, `npm run dist` (local unsigned build), `npm run devserver` (browser mode for Playwright).
- `release.yml` on tag `v*` (macos-latest): install → test → `electron-builder --mac --publish always` with:
  - `CSC_LINK` (base64 of the Developer ID Application `.p12`), `CSC_KEY_PASSWORD`
  - notarization via App Store Connect API key: `APPLE_API_KEY` (path written from a base64 secret at runtime), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` — **verify the exact env var names and `mac.notarize` config against the current electron-builder docs**
  - `GH_TOKEN` (the workflow's `GITHUB_TOKEN` with `contents: write`)
- `hardenedRuntime: true`, `gatekeeperAssess: false`, entitlements file with only what Electron needs (document each).
- `docs/RELEASING.md`: exactly what I must do once — create a Developer ID Application certificate (Xcode → Settings → Accounts → Manage Certificates, or developer.apple.com), export `.p12`, base64 it, create a notarization API key (separate from family members' keys), add the repo secrets, tag a release. Then verify on a real Mac: `spctl -a -vv /Applications/ShipKit.app` says "Notarized Developer ID", and `xcrun stapler validate` passes.
- README: what it does, screenshot, download button (latest release DMG), what it changes on your Mac (full list, including files written and nothing sent anywhere except the services you log into), uninstall instructions (remove app; optional: `~/.config/ai-builder`, the CLAUDE.md block), privacy notes.

---

## 8. Testing

- **Never touch the real home folder in tests.** Run everything with `HOME=$(mktemp -d)`. Never `rm -rf` a variable that could be empty.
- Unit: state merge, `services()`, `renderProfile()` (verified vs not, keep-DNS vs Cloudflare, no secrets ever in output — fuzz with token-like strings), secret cleaning (spaces, quotes, curly quotes, `NAME=`, newlines, internal spaces, single quotes), secrets parsing never executes lines, CLAUDE.md marker upsert (idempotent, preserves content, symlinks), settings.json merge.
- Integration: `check_setup.sh --record` writes `verified` correctly (a service passes only with ≥1 ✅ and no ❌); `mac_setup.sh status` parsing.
- E2E: Playwright against the dev server (and Electron via Playwright's `_electron` if practical): walk each persona path; assert no step gets ✓ when its check fails; resume lands on the first unfinished step; no scroll jumps; narrow viewport.
- Security: IPC/devserver reject bad args; job output redaction; external-link allowlist.
- **Real-Mac checklist** (I'll run it; write it in `docs/MAC-TEST.md`): fresh macOS user account; download DMG from Releases; first launch opens without Gatekeeper prompts beyond the normal "downloaded from the internet" confirm; CLT pop-up; Homebrew pkg; tools install; each Connect flow (these are **unverified assumptions** — confirm they work without a TTY: `gh auth login --web` with `GH_BROWSER`, `wrangler login`, `eas login --browser`, `script`-wrapped `railway login`; Homebrew pkg behavior when CLT is missing; Cloudflare's current signup onboarding); auto-update from vN to vN+1.

---

## 9. Iterate until both personas score ≥ 7

After the app runs end-to-end in dev mode:
1. Spawn **two subagents in parallel**, one per persona from `docs/REVIEWS.md` (copy the persona text verbatim). Each: run the app's UI in browser/dev mode in a temp HOME with Playwright, take and view screenshots at 1280 and ~760px wide, make that persona's choices, click through everything they'd see; **spoof** every real account/login/purchase (no sign-ups, no real logins); judge the Terminal/browser/app hand-offs as that person would. Report: ordered friction log with severity, what works, prioritized improvements (top 3), and **Usability / Simplicity / Overall /10**, plus whether they'd finish without calling for help and where they'd call.
2. Append both reports and scores to `docs/REVIEWS.md` (new round section).
3. Fix the top issues (blockers and majors first; verify fixes with tests/screenshots).
4. Repeat. Stop when **both personas are ≥ 7 on all three scores**, or after 4 rounds — then summarize what's blocking and ask me.

Don't let scores go up by hiding problems (e.g. removing checks); reviewers must be told the honest-status rules exist.

---

## 10. Milestones (commit and push at each; open PRs from branches)

1. **M0** Repo + scaffold: `gh repo create shipkit --public`, MIT, README stub, Electron + electron-builder skeleton, CI (lint + tests), DECISIONS/ARCHITECTURE docs.
2. **M1** Core ported from legacy (state, secrets, checks, profile, DNS, Claude writes) with unit tests; scripts bundled and installed to `~/.config/ai-builder/bin`.
3. **M2** Main/preload/renderer with IPC, jobs (installs + logins), devserver; renderer rebuilt per §5 with the navigation/status rules.
4. **M3** Packaging, signing/notarization workflow, auto-update, `RELEASING.md`, `MAC-TEST.md`. Tag `v0.1.0` once I've added secrets (until then, build unsigned locally and say so).
5. **M4** Persona iteration loop (§9) to ≥ 7.
6. **M5** README polish, screenshots, website download snippet, thin skill, uninstall docs.

## 11. Rules of the road
- Verify anything that changes over time (CLI flags, installer URLs, Apple/Cloudflare/GoDaddy UI paths, prices, electron-builder config) against current docs before relying on it; note what you verified and when in `docs/DECISIONS.md`.
- Never put a secret in the repo, logs, CLAUDE.md, test fixtures, or screenshots. Tokens only ever go: clipboard/paste field → main process → `secrets.env` (600).
- Anything that costs the user money, deletes data, or changes DNS for a live domain requires an explicit confirmation screen.
- Keep the copy plain; define every technical term the first time it appears; no jargon in buttons.
- When done with each milestone, give me a 3-line status: what's working, what's next, what you need from me.
