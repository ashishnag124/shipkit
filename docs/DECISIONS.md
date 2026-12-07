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
- **Runtime data location** stays `~/.config/ai-builder/` for now (HANDOFF §3 leaves a migration to `~/.config/shipkit/` open; to be decided in M1 when the state code is ported).
- **Verified 2026-12-06 (npm registry):** electron 45.6.1, electron-builder 26.18.0, eslint 10.16.0. Not yet verified: electron-builder notarization config and env var names (M3), Claude Code installer command (M2).
