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
