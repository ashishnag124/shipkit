# ShipKit architecture

**Status: M0 — describes the target; modules land in M1–M2.** Port notes are based on reading `legacy/builder-accounts-setup/` (round-3 code). Nothing here has been run on a real Mac yet.

## Overview

ShipKit is an Electron app for macOS that installs a developer toolkit, connects and verifies the person's accounts (GitHub, Cloudflare, domain DNS, optional Railway, Apple App Store Connect, Expo, Xcode), keeps secrets in a private local file, and writes a "build stack" profile into Claude Code's global memory. It has three processes plus one dev-only helper:

- **main** (`src/main/`): owns the window, menu, single-instance lock, updater, and every side effect. `ipc.js` maps `ipcMain.handle(...)` channels to framework-free logic in `core/`. Only main touches the filesystem, child processes and secrets.
- **preload** (`src/preload/preload.js`): `contextBridge` exposes a small typed API (one function per IPC channel). Nothing else.
- **renderer** (`src/renderer/`): the UI, rebuilt per HANDOFF §5. Has no Node access. It sees state, check results, job progress and secret *presence* flags.
- **devserver** (`src/main/devserver.js`, optional, dev only): the same `core/` exposed over token-protected localhost HTTP so Playwright can drive the UI in a normal browser. Never included in a release build.

```
shipkit/
  package.json, electron-builder.yml
  src/main/
    main.js            window, menu, single-instance lock, updater, IPC registration
    ipc.js             ipcMain.handle(...) -> core, validates every argument
    devserver.js       dev only: core over localhost HTTP
    core/              state.js secrets.js checks.js jobs.js mac.js logins.js dns.js profile.js claude.js
  src/preload/preload.js
  src/renderer/
  resources/scripts/   check_setup.sh mac_setup.sh set_secret.sh state.mjs lib.mjs sync_profile.sh preflight.sh verify_asc.mjs
  resources/claude/    SKILL.md (thin Claude skill)
  test/                unit, integration, e2e
  .github/workflows/   ci.yml, release.yml
  docs/                DECISIONS.md REVIEWS.md RELEASING.md ARCHITECTURE.md MAC-TEST.md
```

## Security model

Hard requirements from HANDOFF §4:

- **BrowserWindow:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`.
- **CSP:** strict, no remote scripts (`default-src 'self'`; no `unsafe-eval`). The legacy `index.html` has no CSP and uses an inline `<script>`; the rebuilt renderer must load scripts from files.
- **Navigation:** block all in-app navigation and `window.open`. External links go only through `shell.openExternal` and only to an allowlist of https hosts: github.com, dash.cloudflare.com, railway.com, expo.dev, developer.apple.com, appstoreconnect.apple.com, account.apple.com, apps.apple.com, nodejs.org, brew.sh, plus the registrar sites.
- **IPC:** every handler validates its arguments (enums for service/action names, regexes for domains, IDs and secret names) and rejects everything else.
- **Secrets never reach the renderer.** It gets presence flags only (`secretPresence()` returns `{NAME: true}`). A secret is sent once from renderer to main, written with `set_secret.sh` semantics (or a JS port with identical cleaning and validation), and never logged. Token-like strings are redacted from any job output shown in the UI and from `electron-log` output.
- **Child processes:** always `execFile`/`spawn` with argument arrays, never a shell string containing user input.
- **PATH:** apps launched from Finder don't inherit the shell PATH. Prepend `~/.local/bin:/opt/homebrew/bin:/usr/local/bin` for every child process, and re-detect tools after installs.
- **Node for scripts:** the Mac may have no Node. When main runs a `.mjs` script it uses `process.execPath` with `ELECTRON_RUN_AS_NODE=1` (or calls `core/` directly). The shell scripts must keep working standalone for Claude, where they call `node` from PATH.
- **Scripts for Claude:** on first run and on every update, copy `resources/scripts` to `~/.config/ai-builder/bin/` (dir and scripts chmod 700) so Claude can run checks even if ShipKit is deleted. (Legacy equivalent: `install.sh`.)
- **Logging:** `electron-log` to `~/Library/Logs/ShipKit/`, secrets redacted. "Copy diagnostics" gathers app version, macOS version, arch and `check_setup.sh` output (which never prints secret values).
- Not sandboxed by Apple's App Sandbox (it must run installers and CLIs); hardened runtime, Developer ID signed, notarized.

## Runtime data (`~/.config/ai-builder/`, dir mode 700)

| File | Written by | Shape |
|---|---|---|
| `state.json` (600) | `patchState()` in `lib.mjs`, atomic via `state.json.tmp` + rename | `{version: 1, updated: ISO, ...}`. Only these top-level keys are accepted (`STATE_KEYS`): `name`, `level` (`new`/`comfortable`), `plans` {`data`: none/cloudflare/railway, `ios`: no/later/now, `iosPath`: expo/native, `merge`: review/auto, `tools`: [codex, gemini, cursor, claude-app]}, `github` {`username`, `hadAccount`}, `cloudflare` {`email`}, `domain` {`name`, `situation`: none/buy/cloudflare/elsewhere-empty/elsewhere-live, `dnsPlan`: keep/cloudflare, `registrar`, `protect`, `zoneId`, `ns`}, `railway` {`email`, `plan`, `trialStarted`}, `apple` {`teamId`, `teamType`, `keyId`, `owner`: me/mine/company/other (read by `renderProfile`, not yet set by the legacy UI)}, `expo` {`username`}, `status` {`<step>`: done/skipped, `ticks`: {...}, `permissions`, `memory`, `finish`}, `projectsDir`, `notes` [strings], `verified` {`<service>`: {`ok`: bool, `at`: ISO}}. Patches deep-merge objects; arrays and scalars replace. |
| `secrets.env` (600) | `set_secret.sh` | One `NAME='value'` per line; replacing a name drops its old line. Allowed names (`SECRET_NAMES`): `CLOUDFLARE_DNS_API_TOKEN`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_PATH`, `EXPO_ASC_API_KEY_PATH`, `EXPO_ASC_KEY_ID`, `EXPO_ASC_ISSUER_ID`, `EXPO_APPLE_TEAM_ID`, `EXPO_APPLE_TEAM_TYPE`, `RESEND_API_KEY`, `ANTHROPIC_API_KEY`. Always parsed line by line (`^[A-Z][A-Z0-9_]*=`), never sourced by ShipKit. |
| `build-stack.md` (600) | `writeProfile()` / `sync_profile.sh` | Output of `renderProfile(state)`; copied between `<!-- ai-builder:start -->` / `<!-- ai-builder:end -->` markers in `~/.claude/CLAUDE.md` (and `~/.codex/AGENTS.md`, `~/.gemini/GEMINI.md`). |
| `dns-snapshot-<domain>.json` (600) | `dnsSnapshot()` | `{domain, taken: ISO, records: [{label, name, type, values: [sorted strings]}]}` for MX, TXT, `_dmarc` TXT, `google._domainkey` TXT, apex A, `www` CNAME, `www` A. |
| `bin/` | `install.sh` (legacy) / app first run | Installed copies of the scripts. |
| `setup-window.url`, `setup-window.pid`, `setup-window.log` | legacy `server.mjs` / `open_setup.sh` | Legacy only; not used by the app. |

Outside this folder: `~/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8` (600, dirs 700), `~/.claude/CLAUDE.md` (+ `.bak`), `~/.claude/settings.json` (+ `.bak`), `~/.zprofile` (PATH and `brew shellenv` lines tagged `# ai-builder:`), global git config.

## Port map

| Core module | Ported from | Behaviour to preserve |
|---|---|---|
| `state.js` | `lib.mjs`: `CFG/STATE` paths, `ensureCfg`, `readState`, `patchState`, `merge`, `getPath`, `STATE_KEYS`, `services`, `dnsOnCloudflare`, `isVerified`; `state.mjs` `get/set/services`; endpoints `GET /api/state`, `POST /api/state`, `stateView()` | Unknown top-level keys are dropped; atomic tmp+rename write, mode 600; unreadable state reads as `{version:1}`. **Do not** let the renderer write `verified` (legacy `POST /api/state` allows it). |
| `secrets.js` | `set_secret.sh`; `lib.mjs` `SECRET_NAMES`, `secretPresence`; `server.mjs` `setSecret`, `POST /api/secret`, `POST /api/asc-key`, `POST /api/apple-ids` | Cleaning order: trim, strip `NAME=` prefix, strip straight/curly quotes, trim; reject empty, any `'`, internal whitespace (except `*_PATH`). `.p8` must match `AuthKey_[A-Z0-9]{8,12}.p8` and a PEM block under 2000 chars; Issuer ID is a UUID; Team ID is 10 `[A-Z0-9]`. Expo mirrors (`EXPO_*`) set unless `plans.iosPath === "native"`. Return presence only. |
| `checks.js` | `check_setup.sh` (`check_prereqs/github/cloudflare/domain/railway/apple/expo/xcode/memory`, `--record`); `state.mjs verify`; `verify_asc.mjs`; `server.mjs` `parseCheck`, `check`, `CHECKS`, `POST /api/check` | A service is verified only with at least one ✅ and no ❌; `memory` is never recorded. Unchosen services print ⚪, not ❌. Leftover `GH_TOKEN`/`CLOUDFLARE_API_TOKEN`/`RAILWAY_*` env vars are ❌. Secrets parsed, not executed. ASC result codes `OK`/`MISSING`/`NOKEYFILE`/`BADKEY`/`HTTP 401`/`HTTP 403`/`NETWORK`. |
| `jobs.js` | `server.mjs` `startJob`, `jobView`, `stripAnsi`, `cleanEnv`, `which`, `jobs` map; `POST /api/job` | One running job per key; 6000-char output ring; device code regex `code…XXXX-XXXX` and last https URL extracted; 15 min default timeout (60 min for Mac installs); `onDone` only on exit 0; kill children on quit. Add output redaction (missing in legacy). |
| `mac.js` | `mac_setup.sh` (`status`, `clt`, `homebrew`, `shellenv`, `tools [ios] [railway]`, `xcode`; `bootstrap` is moot); `server.mjs` `GET /api/mac`, `POST /api/mac`, `MAC` | Status lines `"<id> <ok/missing/old/system/not-selected> <detail>"`; `python3` at `/usr/bin` counts as `system`; Node needs ≥20. Homebrew `.pkg` only on arm64, signature-checked before `open`; Intel gets the one-line Terminal command. `tools` args come from state (`plans.ios === "now"`, `plans.data === "railway"`), never from the renderer. `shellenv` is idempotent. |
| `logins.js` | `server.mjs` `LOGINS` (`github`, `cloudflare`, `cloudflare-device`, `expo`, `railway`), `gitIdentity`; `POST /api/login`, `POST /api/git-identity` | Run with `cleanEnv()` (token env vars removed). GitHub: `gh auth login --hostname github.com --git-protocol https --web` with `GH_BROWSER=/usr/bin/true`, then `gh auth setup-git` and auto-apply identity `<id>+<login>@users.noreply.github.com` only if no email is set. Wrangler falls back to `npx --yes wrangler`. Railway via `script -q /dev/null railway login`. `restart` kills the old job. |
| `dns.js` | `lib.mjs` `validDomain`, `DOMAIN_RE`, `dnsQueries`, `dig`, `dnsSnapshot`, `readSnapshot`, `dnsCompare`; `state.mjs dns-snapshot/dns-compare`; `server.mjs` `POST /api/dns/snapshot`, `POST /api/dns/compare`, `POST /api/whois` | Read-only. Compare only against an `*.ns.cloudflare.com` nameserver; results `none/same/missing/proxied?/different`, `problems` counts only missing/different. Whois maps registrar text to GoDaddy/Squarespace (incl. Google)/Namecheap/Porkbun/Cloudflare/Other. |
| `profile.js` | `lib.mjs` `renderProfile`, `writeProfile`, `LEVEL_TEXT`, `NAMES`, `addDays`, `slug`; `state.mjs render`; `sync_profile.sh` secret-pattern guard; `GET /api/profile` | Only verified services appear under "Connected"; the rest under "Not set up yet — don't assume these work" with last-failed date or "never checked". Secret names listed, never values. Refuse to write if output matches the guard regex (`-----BEGIN`, `ghp_…`, `github_pat_…`, `sk-ant-…`, `sk_live_…`, `re_…`). Update legacy wording that points to the skill and `open_setup.sh`. |
| `claude.js` | `sync_profile.sh` `upsert` (+ `--verify`); `server.mjs` `READONLY_RULES`, `POST /api/permissions`, `POST /api/finish`; `install.sh` | Upsert between markers keeps all other content, writes `.bak` first, writes in place to keep symlinks, idempotent. Codex/Gemini files only if their dir exists or chosen in `plans.tools`. settings.json: refuse if unparseable, `.bak` first, union into `permissions.allow`, never remove. Finish: create projects dir only if under HOME, run checks, render, then report connected vs not yet. |

Not ported into `core/`: `preflight.sh` (stays a script; its findings feed the Welcome step), `open_setup.sh`, `POST /api/shutdown`, and the token/host/origin/cookie checks in `server.mjs` (these move to `devserver.js` only).

## Known gaps / unverified

- `mac_setup.sh` has never run on a Mac (HANDOFF §3). Includes Homebrew `.pkg` behaviour when CLT is missing, and `pkgutil --check-signature` only proving the pkg is signed, not by whom.
- Login flows without a TTY are assumptions (HANDOFF §8): `gh auth login --web` with `GH_BROWSER`, `wrangler login` / `--device`, `eas login --browser`, `script`-wrapped `railway login`.
- Cloudflare's current signup onboarding, GoDaddy/registrar click paths, Railway trial terms and prices must be re-checked against live sites.
- Whether Cloudflare's assigned nameservers answer for a pending zone (what `dnsCompare` relies on) is unverified.
- DNS snapshot only queries the `google._domainkey` DKIM selector; other providers' selectors (e.g. Microsoft 365) are not captured.
- Job output redaction does not exist in legacy code; must be added.
- The scripts call `node` from PATH (`check_setup.sh` via `state.mjs`, `sync_profile.sh`); on a Mac without Node, `check_setup.sh --record` records nothing and `sync_profile.sh` fails. The app must supply Node (see Security model) until the toolkit is installed.
- The round-2 `index.html` does not implement the round-3 status/navigation rules and has no CSP.
- No automated tests exist in legacy.
- Electron-specific items (updater, notarization env var names, entitlements) are not yet chosen; see `docs/DECISIONS.md` once written.
