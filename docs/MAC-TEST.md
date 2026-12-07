# Real-Mac test checklist

Run this on a real Mac for the first signed release and after any change to packaging, signing, updates, the setup scripts or the login flows. It covers everything that automated tests can't: Gatekeeper, Apple's installers, logins without a terminal, and auto-update.

Write results inline (tick, date, macOS version, Apple Silicon or Intel, and a note for anything odd), commit the filled-in copy as `docs/mac-test-results/<version>.md`, and turn every failure into an issue.

Items marked **(assumption)** are things the code relies on that have never been seen working (HANDOFF §8). Each needs a clear yes or no.

Tester: ______  Date: ______  ShipKit version: ______  macOS: ______  Mac: Apple Silicon / Intel

## 0. Prepare a fresh user account

- [ ] System Settings → **Users & Groups** → **Add User…** → an **Administrator** account named e.g. `shiptest` (family members are admins of their own Macs, and the Homebrew installer needs an admin password).
- [ ] Log out, log in as `shiptest`. Skip Apple Account sign-in and Siri. Do **not** install anything else.
- [ ] Note what this Mac already has system-wide, because a new account still sees it:

  ```sh
  ls /opt/homebrew/bin/node /usr/local/bin/node /Library/Developer/CommandLineTools 2>&1
  xcode-select -p 2>&1
  ```

  If Homebrew, Node or the Command Line Tools (CLT) are already installed on this Mac, the "fresh Mac" items below (§3 CLT pop-up, §3 Homebrew, §2 bundled Node) **can't be tested here**. Mark them "not tested: already installed" and run them on a Mac (or macOS virtual machine) without those.

## 1. Download and first launch (Gatekeeper)

- [ ] In Safari, open the release page and download the DMG for this Mac. The two file names (`ShipKit-Apple-Silicon.dmg`, `ShipKit-Intel.dmg`) make it obvious which one to pick.
- [ ] Open the DMG, drag ShipKit to **Applications**, eject the DMG.
- [ ] The DMG window, the DMG's volume icon, ShipKit in Applications and its Dock icon all show the ShipKit paper-boat icon (not Electron's default).
- [ ] The download is quarantined, so this is a real first-launch test: `xattr -p com.apple.quarantine /Applications/ShipKit.app` prints a value.
- [ ] Double-click ShipKit in Applications. The **only** prompt is macOS's normal "ShipKit is an app downloaded from the Internet. Are you sure you want to open it?" with **Open**. No "Apple could not verify…", no trip to Privacy & Security.
- [ ] In Terminal:

  ```sh
  spctl -a -vv /Applications/ShipKit.app          # accepted, source=Notarized Developer ID, your Team ID
  xcrun stapler validate /Applications/ShipKit.app # succeeds
  codesign --verify --deep --strict --verbose=2 /Applications/ShipKit.app
  ```

- [ ] Turn Wi-Fi off, open ShipKit again: it still opens (the stapled ticket works offline). Wi-Fi back on.
- [ ] Open ShipKit **directly from the mounted DMG** (without copying it). Note what happens. Expected risk: the app runs from a read-only, randomized location, so auto-update can't replace it and the Node shim (`~/Library/Application Support/ShipKit/shim/node`) points at a path that disappears. If that breaks anything, ShipKit should ask to be moved to Applications.
- [ ] Any privacy pop-ups (Files and Folders, Automation, etc.) during the whole test: write down which step and the exact wording.

## 2. Bundled Node (ELECTRON_RUN_AS_NODE shim)

On a Mac with no Node installed, ShipKit runs its own signed binary as Node for its scripts. This must work from a Finder-launched, signed, hardened-runtime app.

- [ ] Before installing the toolkit, confirm there is no Node: `command -v node` prints nothing.
- [ ] The packaged binary runs as Node:

  ```sh
  ELECTRON_RUN_AS_NODE=1 /Applications/ShipKit.app/Contents/MacOS/ShipKit -e 'console.log(process.versions.node, process.arch)'
  ```

- [ ] The shim exists and works: `~/Library/Application\ Support/ShipKit/shim/node -e 'console.log("ok")'` prints `ok`.
- [ ] From the Finder-launched app, run something that calls `check_setup.sh` (e.g. **Continue** on a step, or Save & finish → "Check everything"). It shows real ✅/❌/⚪ results, not an error. Afterwards `~/.config/ai-builder/state.json` has a `verified` section (proves `state.mjs` ran through the shim).
- [ ] The scripts were installed for Claude: `ls -l ~/.config/ai-builder/bin` shows the scripts, folder mode `drwx------`.
- [ ] **Copy diagnostics** (in a failure box, and at the bottom of Save & finish) works and the pasted text contains no tokens. (There is no Help menu item for it.)

## 3. Set up your Mac

- [ ] **Apple developer tools (CLT):** the button brings up Apple's "install the command line developer tools" pop-up; after it finishes, the row turns ✓ on its own.
- [ ] **(assumption) Homebrew `.pkg` when CLT is missing:** with CLT **not** installed, click Homebrew. Note whether Apple's installer runs to the end, whether it installs CLT itself or fails, and what the row shows afterwards.
- [ ] **Homebrew `.pkg` when CLT is present:** Apple's installer opens (Continue → Agree → Install → Mac password); afterwards `brew --version` works in a new Terminal window and the row is ✓.
- [ ] **Homebrew installer signer (to pin the check):** download the same `.pkg` ShipKit uses (`mac_setup.sh` fetches `https://github.com/Homebrew/brew/releases/latest/download/Homebrew.pkg`) and run:

  ```sh
  curl -fsSL -o ~/Downloads/Homebrew-check.pkg https://github.com/Homebrew/brew/releases/latest/download/Homebrew.pkg
  pkgutil --check-signature ~/Downloads/Homebrew-check.pkg
  spctl -a -vv -t install ~/Downloads/Homebrew-check.pkg
  ```

  Record exactly: the `Developer ID Installer: … (TEAMID)` line, the Team ID, the SHA256 fingerprint of certificate 1, and whether it says notarized. ShipKit's Homebrew check currently only proves the pkg is signed by *someone*; this Team ID is what it should be pinned to.

  Developer ID Installer line: ______________________  Team ID: __________

- [ ] **Intel only:** the Homebrew row shows the one copyable Terminal line with an explanation instead of the pkg.
- [ ] **Developer tools → Install all:** live progress ("Installing … n of m"); all rows ✓ at the end; with iPhone or Railway chosen, the extra tools are included.
- [ ] **Claude Code:** detected if present; if missing, the offered installer command is the current official one and works.
- [ ] `~/.zprofile` has the PATH and `brew shellenv` lines once; clicking again doesn't add duplicates. A new Terminal window finds `brew`, `gh`, `node`.

## 4. Connect flows (no terminal behind them)

Use real accounts made for testing, not family accounts. Each **(assumption)** is "this works when the app runs it without a TTY".

- [ ] **(assumption) GitHub:** `gh auth login --web` with `GH_BROWSER=/usr/bin/true`: the one-time code appears big in ShipKit, "Copy code & open GitHub" works, approving in the browser makes ShipKit notice on its own; `gh auth status` is logged in; `gh auth setup-git` ran; git identity set to the `…@users.noreply.github.com` address only if none was set.
- [ ] **(assumption) Cloudflare:** `wrangler login` opens the browser **Allow** page and ShipKit notices completion. Also try the `--device` fallback.
- [ ] **Cloudflare's current sign-up onboarding:** create a new account. Does it still push "add a website or domain"? Does ShipKit's "click Skip" advice match the current screens? Note any differences.
- [ ] **(assumption) Expo:** `eas login --browser` completes from the app.
- [ ] **(assumption) Railway:** `script -q /dev/null railway login` completes from the app (browser opens, ShipKit notices).
- [ ] A failed or cancelled login shows plain words, **Try again** and **Copy diagnostics**, and never a ✓.

### Email sending (Resend) — the real path has only run in mock mode

Use a Resend account made for testing and a test domain on Cloudflare. Only send test emails to addresses you own.

- [ ] Sign-up link and the API key click path in the step (Resend → API Keys → Create API Key → name, permission, domain → Add) match the live site; correct the `// VERIFY` lines in `src/renderer/steps/email.js` if not. Note the real button names.
- [ ] A **Full access** key: ✅ "Resend API key works". A **Sending access** key: ❌ "it can only send emails…" (Resend answers GET /domains with 401 `restricted_api_key`). A made-up key: ❌ "Resend didn't accept the API key". Write down the real status codes and error bodies (`{statusCode, name, message}` is assumed).
- [ ] `ps`/`log` while checking: the key never appears in a process argument (check_setup.sh sends it to curl on stdin).
- [ ] **Domain on Cloudflare:** "Set up … for sending email" shows the confirmation; the records Resend asks for are exactly `resend._domainkey` TXT, `send` MX, `send` TXT (newer accounts might get CNAMEs: if so ShipKit must stop with "Resend asked for records ShipKit didn't list for you"; note it). After Yes: the three records appear on Cloudflare (not proxied), nothing else changed (compare a DNS export before and after). Note how long Resend took to verify; while it waits, the step shows the calm wait and finish lists it under Waiting.
- [ ] **A clash:** add a different TXT at `send.<domain>` by hand first. ShipKit stops, says which record, and changes nothing. Remove it afterwards.
- [ ] **Don't touch it:** nothing at Resend or the DNS changes. Add the domain at Resend by hand, then **Look it up at Resend** shows the same records with Copy buttons and the wait starts.
- [ ] **No domain:** a test email to the Resend account's own address is accepted; to another address it fails with the plain "only to the address you signed up with" message.
- [ ] With a verified domain: a test email to another address you own arrives from `test@<domain>`.
- [ ] `check_setup.sh email emaildomain` prints the same lines as the app; Claude's memory names the domain and `RESEND_API_KEY` by name only (`grep -E 're_[A-Za-z0-9_]{20,}' ~/.claude/CLAUDE.md` prints nothing).
- [ ] Clean up with docs/UNINSTALL.md (Resend section) and check it matches the live sites.

## 5. Finish

- [ ] "Check everything and save": live progress; Connected / Not working yet are honest (a service you skipped is never ✓).
- [ ] `~/.claude/CLAUDE.md` has the build-stack block between the markers, other content untouched, a `.bak` next to it, no secret values (`grep -E 'ghp_|github_pat_|sk-ant-|BEGIN' ~/.claude/CLAUDE.md` prints nothing).
- [ ] `~/.config/ai-builder/secrets.env` is mode 600.

### Test page (real deploy: never run outside mock mode before 0.1.0)

- [ ] With Mac tools, GitHub and Cloudflare connected, **Put a test page online** appears on Save & finish. Click it.
- [ ] **On a Cloudflare account that already has a workers.dev subdomain:** the page goes online; ShipKit shows a `https://shipkit-test-page.<name>.workers.dev` link; the link opens in the browser and shows "It works!", also on a phone. Note how long the new address took to start working.
- [ ] **On a brand-new Cloudflare account (no workers.dev subdomain yet):** note exactly what ShipKit shows. Does wrangler fail quickly (not hang)? Do ShipKit's click path ("Workers & Pages (may be under Compute) → subdomain") and the **Open Cloudflare** link match the current dashboard? After picking a subdomain there, does **Try again** work? Write down the real wording and screens.
- [ ] `~/Projects/shipkit-test-page/` (or the chosen projects folder) has `public/index.html` and `wrangler.jsonc`; nothing else was written outside it (`ls -la ~/Projects/shipkit-test-page`; check whether `npx wrangler` left anything in the home folder).
- [ ] Take it down with `npx wrangler delete --name shipkit-test-page` (docs/UNINSTALL.md §5) and note whether it asks to confirm. Also try the dashboard path in UNINSTALL.md and correct it if it differs.

## 6. Quit and resume

- [ ] Quit in the middle of a step, reopen: lands on the first unfinished step with the "Welcome back" banner; window size remembered.

### Health check on reopen (after a saved setup)

- [ ] After "Check everything and save" finished once, quit ShipKit (Command-Q, a real app restart, not a reload) and open it again: it opens on Save & finish, says "Welcome back — checking that everything still works…", runs the checks by itself once, and shows the result ("Everything still works." when nothing changed) with a "Last checked" line.
- [ ] Break one login on purpose (`gh auth logout`), reopen: "GitHub stopped working since last time" at the top with **Fix this**; follow it, reconnect, and note whether the finish screen updates (review round 6, R6-1, is a known issue here).
- [ ] Turn Wi-Fi off, reopen: the offline box says nothing was changed; `~/.claude/CLAUDE.md` and `state.json` `verified` are unchanged. Wi-Fi back on.
- [ ] A real expired login (not `logout`), if one happens during testing: note what the checkup shows.

## 7. Auto-update from vN to vN+1

Needs two **published** releases: install vN, then publish vN+1 (a trivial version bump is enough).

- [ ] Install **vN** from its DMG into Applications as in §1 and open it once.
- [ ] Publish **vN+1** (RELEASING.md "Later releases").
- [ ] Quit and reopen vN. Within a minute or two the dialog appears: "A new version of ShipKit is ready" with **Restart now** / **Later**. No other pop-up, no error dialog.
- [ ] Choose **Later**, quit ShipKit, reopen: **ShipKit → About ShipKit** shows vN+1.
- [ ] Repeat with **Restart now** (needs vN+2, or reinstall vN): ShipKit closes and reopens on the new version by itself.
- [ ] After the update: `spctl -a -vv /Applications/ShipKit.app` still says Notarized Developer ID; the shim and §2 checks still pass; `~/.config/ai-builder/bin` scripts were refreshed.
- [ ] Offline: with Wi-Fi off, open ShipKit: no update error is shown.
- [ ] The update log lines are in `~/Library/Logs/ShipKit/` (once electron-log is wired in).
- [ ] If an Intel Mac is available: repeat once there to confirm it gets the x64 update.

## Result

- [ ] All items ticked, or each failure has an issue: __________
