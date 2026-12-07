# Decisions

Calls made while building ShipKit that weren't already fixed in `HANDOFF.md` §2, newest last. "Verified" lines say what was checked against live sources and when.

## M0 — scaffold (2026-12-06)

- **Bundle ID `com.ashishnag124.shipkit`.** `gh` is logged in as `ashishnag124`; no other convention found on this Mac.
- **Separate arm64 and x64 builds, not universal.** Each download is about half the size, and electron-updater picks the right zip per architecture. Cost: two DMGs on the release page, so the README download button must point people to the right one (or default to Apple Silicon with an "Intel Mac?" link).
- **ES modules in the main process** (`"type": "module"`), so the app core can import the same `.mjs` logic that ships in `resources/scripts/` for Claude instead of keeping two copies. The preload stays CommonJS (`preload.cjs`) because sandboxed preloads cannot be ES modules.
- **No framework in the renderer** for now: plain HTML/CSS/JS, strict CSP via a `<meta>` tag (`default-src 'none'`, scripts and styles from the app only).
- **External links:** one allowlist in `src/main/external.js` (https only, exact host or subdomain, no credentials or ports). Registrar hosts included so far: GoDaddy, Squarespace, Namecheap, Porkbun. In-window navigation is blocked outright.
- **Tests use Node's built-in runner** (`node --test`); no test framework dependency. Playwright is added when there is UI to walk (M2).
- **CI fast tier** runs lint + unit tests on `macos-latest` for every PR and for pushes to `main`/`dev`, with stale runs cancelled. macOS rather than Linux because the bundled shell scripts (M1) are Mac-specific. There is no slow tier yet.
- **`npm run dist` is deliberately unsigned** (`CSC_IDENTITY_AUTO_DISCOVERY=false`) so local builds never pick up a certificate by accident. Signing, notarization and entitlements arrive in M3.
- **Runtime data location** stays `~/.config/ai-builder/`. No migration to `~/.config/shipkit/`: nothing is gained and the profile text, scripts and any earlier setups already point there.
- **Verified 2026-12-06 (npm registry):** electron 45.6.1, electron-builder 26.18.0, eslint 10.16.0. Not yet verified: electron-builder notarization config and env var names (M3), Claude Code installer command (M2).

## M1 — core port (2026-12-06)

- **One implementation.** `resources/scripts/lib.mjs` holds the logic (state, secrets, profile, DNS, memory-file writes, redaction). It ships to `~/.config/ai-builder/bin` for Claude and is imported directly by `src/main/core/*`, which stay thin. `sync_profile.sh` is now a wrapper around `node state.mjs sync`.
- **`set_secret.sh` stays in bash** (works with no Node) and the JS `cleanSecret`/`setSecret` mirrors it. Both are tested against the same vectors in `test/fixtures/secret-vectors.js`. Unicode spaces are treated as spaces (the script's behaviour in a normal UTF-8 Mac locale).
- **The UI cannot mark anything verified.** `patchStateFromUi` drops `verified` and rejects unknown keys, oversized or deeply nested input and prototype keys. Only `recordVerified` (fed by `check_setup.sh --record`) writes it.
- **Node for the scripts:** `core/env.js` appends a shim directory to every child PATH whose `node` runs the app's own binary with `ELECTRON_RUN_AS_NODE=1`; a real installed Node wins. `mac_setup.sh status` does not count the shim as "Node installed". Consequence: the RunAsNode Electron fuse must stay on.
- **`check_setup.sh` changes:** `== service` headings so results group per service; `--record` without a working Node now fails loudly (exit 2) instead of silently recording nothing; unchosen services are no longer recorded as failed when running `all`; a failed save is reported. A service named explicitly on the command line counts as required.
- **`mac_setup.sh`:** Apple's placeholder `/usr/bin/git` (no developer tools) is reported as missing.
- **Profile safety:** the profile is refused if it contains token-shaped text, and `renderProfile` masks token-shaped strings plus the stored values of real credentials. Team ID, Key ID and key paths are shown on purpose.
- **`CLAUDE.md` block:** same `ai-builder` markers as before (existing setups keep working); wording now says ShipKit and `open -a ShipKit`. Symlinked files stay symlinks; `.bak` first.
- **`settings.json` allow rules:** merge only adds, never removes or reorders; refuses to touch a file that isn't valid JSON. **Unverified:** the exact rule syntax against current Claude Code docs (check before M2 ships the opt-in).
- **Open, needs a real check:** the Homebrew `.pkg` check only proves the file is signed, not that Homebrew signed it. Homebrew's Team ID is not published in its docs or release workflow (it is a CI secret), so it has to be read from a real download and confirmed (MAC-TEST item).
- **Known wording issues left for the M2 UI rebuild:** the "Claude app: paste the 'Defaults' section" hint refers to a section that doesn't exist; with no merge policy chosen the profile tells Claude to merge PRs itself.

## M2 — the app (2026-12-06)

- **One method table** (`src/main/api.js`) served over a single IPC channel in Electron and over a token-protected localhost server in dev (`npm run devserver`). Contract in `docs/API.md`. IPC only answers the app's own top-level page.
- **Dev server and mock never ship**: excluded from the packaged `files`, never imported by `main.js`, and the dev server refuses to start without an explicit temp `HOME` (or `--real-home`). Checked: neither file is in the built `app.asar`.
- **Mock mode replaces only the edges** (installers, logins, check results, whois/dig, file picker) and keeps the real state, secrets and profile code, so honest-status behaviour is what gets tested. A mock check passes only after its mock login succeeded.
- **Job output is redacted line by line before it is stored**; a partial line is held for 300 ms. A token split across output chunks is never shown.
- **Errors shown to the person** are our own plain messages; anything unexpected is logged (redacted) and replaced with a generic message plus "Copy diagnostics".
- **Step status is owned by the shell.** A step gets ✓ only when its check passes (`status.<id> = done`); "Finish this later" stores `pending`. A step's `service` may be one service, a list, or a function of the view (the iPhone step checks apple, expo and xcode together).
- **Comfort level changes the UI:** "Explain everything" shows definitions inline, the glossary, and open "Having trouble?" blocks; "I'm comfortable" turns them into tooltips / collapsed blocks. Raw file paths show only for "comfortable".
- **One time estimate**, summed from each remaining step's minutes, shown the same everywhere.
- **Domain, "move carefully":** the switch button appears only when every email row matches and no website row is still proxied, behind an explicit confirmation that also offers "Keep my domain as it is instead".
- **Domain, "Don't touch it":** still runs the `domain` check, which for this path passes when the name and the keep-as-is choice are saved; the note is always written to memory.
- **Claude Code install** (`mac_setup.sh claude`): downloads the official installer script to a temp file, then runs it (never a partial download). **Verified 2026-12-06** at https://code.claude.com/docs/en/setup: `curl -fsSL https://claude.ai/install.sh | bash` is the recommended macOS install.
- **Allow rules verified 2026-12-06** at https://code.claude.com/docs/en/permissions: `Bash(cmd:*)` is a prefix match; file shape `{"permissions":{"allow":[...]}}`.
- **To re-verify before release** (taken from the legacy references, not re-checked against the live sites): every click path at GitHub, Cloudflare, GoDaddy, Squarespace, Namecheap, Porkbun, Railway, Apple and Expo, and every price in `src/renderer/copy.js` (marked `VERIFY`).

## M3 — release pipeline (2026-12-06, not yet run with real secrets)

- **Releases are created as drafts.** The owner tests on a real Mac, then clicks Publish; auto-update ignores drafts.
- **Download names:** the workflow renames the DMGs to `ShipKit-Apple-Silicon.dmg` and `ShipKit-Intel.dmg` (no version) so `releases/latest/download/…` links never change. Update zips keep `arm64` in the name because electron-updater selects on it.
- **Entitlements:** only `com.apple.security.cs.allow-jit`, for the app and helpers. Consequence: a native module signed by someone else would not load (we have none).
- **Fuses unchanged**; RunAsNode must stay on for the bundled-Node shim. Checked on an unsigned packaged build: the shim runs the app binary as Node.
- **The workflow refuses to publish unsigned**: forced code signing, a secrets check that names what is missing, and a verify step (`codesign`, `spctl`, `stapler`).
- **Notarization key:** a dedicated Team key; role per `docs/RELEASING.md` (Apple does not document the minimum role).
- **Runner pinned to `macos-26`**, actions at `@v7`, Node 24. Sources and dates are listed at the bottom of `docs/RELEASING.md`.
- **Open:** ask the person to move ShipKit to Applications when it is run from the DMG (updates and the shim path break otherwise); hold the restart-to-update prompt while an install job is running.

## M4 — round 5 fixes (2026-12-06)

- **A ✓ on the Apple team only after Apple's check passes.** Until then the iPhone step says "You said the owner added you — ShipKit checks this once the key is in." There is no earlier check: Apple's check needs the Issuer ID and the key file.
- **Time left never goes up within a session** unless an answer adds a step, and then it says why. A step put off while waiting on someone else counts no minutes, even if part of it (such as the Xcode download) is still the person's to do; that part still shows under "Not working yet" on the finish screen.
- **Install progress shows the label and bar, no "N of M".** The numbers counted different things from the rows on screen.
- **"Copy diagnostics" sits inside the failure box from the second failure.** Failures are counted per job in the main process so the line survives a reload.
- **Claude app install steps** on the finish screen (download from claude.ai/download, drag to Applications, sign in) are marked VERIFY; no plan name or price is stated.

## M5 — test page deploy (2026-12-07)

- **ShipKit puts the first page online itself** ("Put a test page online" on the finish step, once Mac tools, GitHub and Cloudflare are connected), so the person sees a working link before leaving. The Claude hand-off now just says "describe what you want to build"; the old paste-a-phrase line stays only as a fallback after a failed attempt.
- **Real deploy path is UNVERIFIED.** It has only run in mock mode. Needs a MAC-TEST run on a real account, including a brand-new one with no workers.dev subdomain.
- **Project:** `<projectsDir>/shipkit-test-page/` with `public/index.html` and `wrangler.jsonc` (`name`, `compatibility_date` = today in UTC, `assets.directory: "./public"`, no `main`). Refused if the folder isn't inside HOME. Run as `wrangler deploy` (or `npx --yes wrangler deploy`) with the project as working directory, same stripped-token env as the logins, 5-minute limit.
- **Saved as `cloudflare.testPage = { url, at }`**, not a top-level `testPage`: `patchState` keeps only `STATE_KEYS` and `lib.mjs` was being changed by another task. `state.patch` from the page refuses `cloudflare.testPage`, so only a real deploy that printed the URL can set it (honest ✓). Moving it to a top-level key later means adding it to `STATE_KEYS` and to the UI-blocked keys in `patchStateFromUi`.
- **Link allowlist:** `external.open` allows exactly the saved URL, and only if it has the form `https://shipkit-test-page.<one label>.workers.dev`. The rest of workers.dev stays blocked.
- **No "take it down" button**; the screen says they can ask Claude to remove it any time.
- **Verified 2026-12-07:**
  - Minimal static-assets config: `name`, `compatibility_date` ("set this to today's date"), `assets.directory` — https://developers.cloudflare.com/workers/static-assets/ . `compatibility_date` is required; "the `main` key is optional for assets-only Workers"; `workers_dev` defaults to true when there are no routes — https://developers.cloudflare.com/workers/wrangler/configuration/ .
  - What `wrangler deploy` prints: the docs show no example output. Wrangler's source (`packages/deploy-helpers/src/triggers/deploy.ts`, cloudflare/workers-sdk main) logs `Deployed <name> triggers (<time>)` then each target indented, with `https://` added to workers.dev targets. ShipKit takes the last `https://shipkit-test-page.<label>.workers.dev` in the output.
  - First deploy with no workers.dev subdomain and no TTY: `wrangler subdomain` no longer exists; the subdomain is set up in the dashboard (https://developers.cloudflare.com/workers/wrangler/migration/deprecations/ : "Workers & Pages > select your Worker > Your subdomain > Change"). Wrangler's source (`packages/deploy-helpers/src/triggers/subdomain.ts`) warns "You need to register a workers.dev subdomain before publishing to workers.dev", then asks "Would you like to register a workers.dev subdomain now?" with `fallbackValue: false`; without a TTY (`packages/workers-utils/src/is-interactive.ts`: stdin and stdout must both be TTYs) it answers no and fails with "…or register a workers.dev subdomain here: https://dash.cloudflare.com/<account>/workers/onboarding". So it fails rather than hanging. ShipKit shows: "Cloudflare needs one more thing first: a free web address for your account…" with the click path and an "Open Cloudflare" link to the URL wrangler printed. Marked `// VERIFY` (the click path for a brand-new account and the exact wording are from source and docs, not from a real run). Wrangler only registers a subdomain itself when it detects an AI agent; ShipKit doesn't rely on that.
  - Not verified: what wrangler prints when the saved login has expired (matched loosely: `CLOUDFLARE_API_TOKEN`, "not logged in", "wrangler login"), and whether `npx wrangler` writes anything outside the project folder.

## M5 — health check on reopen (2026-12-07)

- **Marker: `status.memory === 'done'`.** Only main's `runFinish` sets it, right after the memory files are written, so it means "Check everything and save" finished at least once. It also covers people who saved with something put off or waiting (they used to resume on that step): they now open on Save & finish, where the checkup lists it with Fix this — and can say "Apple is ready now" when a wait cleared. Mid-setup (never saved) resume is unchanged.
- **The checkup is the existing finish run**, started by `app.js` once per page load (Electron quits with its last window, so once per app open). Visiting the step again doesn't re-run it. Same results screen; while it runs it says "Welcome back — checking that everything still works…".
- **`lastCheckedAt` is a top-level state key written only by `runFinish`**; `patchStateFromUi` drops it like `verified`. "What changed" compares `state.verified` at the start of the run (what was last known to work, including step checks since) with this run's results: verified before and failing now (and not only waiting) → "<name> stopped working since last time", moved out of "Not working yet" to the top with its Fix this; failing before and passing now → "<name> is ready now" ("Apple" for the Apple key). Nothing stopped and nothing failing → "Everything still works."; failing as before → "Nothing has changed since last time." No "since last time" lines on the very first save.
- **Offline guard in `finish.run` itself**, so the manual "Check everything again and save" gets it too (with no internet it would equally mark everything broken and rewrite memory). Probe: `dns.promises.lookup('github.com')` raced against 3 s; it's the `online` edge, replaced in mock mode. It uses the Mac's own resolver (honours VPN and system DNS); a cached answer just after going offline could pass the probe, in which case the checks fail as before — the guard catches the common case (no network at all), it isn't a guarantee.
- **Railway trial line** ("Your Railway trial has N days left.") shows with the "Last checked" line when the plan is Trial and a start date is saved; 30 days from `railway.trialStarted`, matching the Railway step.
- **Mock:** scenarios `returning` and `returning-offline` seed a finished setup in the temp HOME (state, `verified`, `lastCheckedAt` two weeks back, memory files) when the scenario starts.

