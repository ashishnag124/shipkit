# Releasing ShipKit

How a release works, what you (the owner) do once, and how to cut each release after that.

## How it works

1. You push a tag like `v0.1.0` (it must equal `version` in `package.json`).
2. `.github/workflows/release.yml` runs on a GitHub macOS runner. It refuses to start if any signing secret is missing or the tag doesn't match, then runs lint and tests, then builds ShipKit for Apple Silicon and Intel, signs it with your **Developer ID Application** certificate (hardened runtime), sends it to Apple for **notarization**, **staples** the ticket, and uploads everything to a **draft** GitHub release.
3. It then checks the result (`codesign`, `spctl`, `stapler`) and fails if the app is not signed and notarized, and renames the disk images to `ShipKit-Apple-Silicon.dmg` and `ShipKit-Intel.dmg`.
4. You download the draft on a real Mac, check it (below), and click **Publish release**. Until you do, nobody can download it and no one's ShipKit updates to it.

What ends up on the release:

| File | Who it's for |
|---|---|
| `ShipKit-Apple-Silicon.dmg` | People with an M1/M2/M3/M4 (or newer) Mac. The normal download. |
| `ShipKit-Intel.dmg` | People with an older Intel Mac. |
| `ShipKit-<version>-arm64-update.zip`, `ShipKit-<version>-x64-update.zip`, `*.blockmap`, `latest-mac.yml` | Used by auto-update. Nobody downloads these by hand. |

Because the DMG names have no version in them, these links always point at the newest published release (use them on the website and in the README):

- `https://github.com/ashishnag124/shipkit/releases/latest/download/ShipKit-Apple-Silicon.dmg`
- `https://github.com/ashishnag124/shipkit/releases/latest/download/ShipKit-Intel.dmg`

## One-time setup

You need: a Mac with Xcode installed, your Apple Developer Program membership (you must be the **Account Holder**: only the Account Holder can create Developer ID certificates and request App Store Connect API access), and `gh` logged in as `ashishnag124`.

Everything below keeps secrets in files and pipes them into `gh`; nothing is typed on a command line or printed to the screen. Make a private folder for the release files first:

```sh
mkdir -p ~/.shipkit-release && chmod 700 ~/.shipkit-release
```

### 1. Create the Developer ID Application certificate

This is the certificate that tells Macs "this app really comes from Ashish". It is different from the "Apple Development" and "Apple Distribution" certificates you may already have for iPhone apps.

**In Xcode (easiest):**

1. Open Xcode → **Settings…** → **Accounts**.
2. Select your Apple Account on the left, then your team on the right, and click **Manage Certificates…**.
3. Click **+** in the lower-left corner and choose **Developer ID Application**.
4. It appears in the list. Keep this window open for step 2.

**Or on the website:** [developer.apple.com → Certificates, Identifiers & Profiles → Certificates](https://developer.apple.com/account/resources/certificates/list) → **+** → under Software choose **Developer ID** → **Developer ID Application** → follow the steps to make a certificate signing request with Keychain Access → upload it → **Download** → double-click the `.cer` so it lands in Keychain Access under **My Certificates**. Apple allows at most five Developer ID Application certificates per team.

### 2. Export it as a `.p12` file with a password

1. Make a strong random password and put it on the clipboard (it is never shown):

   ```sh
   printf '%s' "$(openssl rand -base64 24)" > ~/.shipkit-release/p12-password.txt
   chmod 600 ~/.shipkit-release/p12-password.txt
   pbcopy < ~/.shipkit-release/p12-password.txt
   ```

2. In Xcode's **Manage Certificates** window, Control-click the **Developer ID Application** certificate → **Export Certificate**. Save it as `~/.shipkit-release/DeveloperID.p12` (press Cmd-Shift-G in the save dialog and paste the folder path), and paste the password into **Password** and **Verify**. (From Keychain Access instead: **My Certificates** → Control-click "Developer ID Application: …" → **Export** → format **Personal Information Exchange (.p12)**.)
3. Turn it into one line of text for GitHub:

   ```sh
   base64 -i ~/.shipkit-release/DeveloperID.p12 -o ~/.shipkit-release/DeveloperID.p12.b64
   chmod 600 ~/.shipkit-release/DeveloperID.p12*
   ```

4. Save the `.p12` and the password in your password manager. That pair is the only copy if you ever need to set this up again; whoever has both can sign apps as you.

### 3. Create a dedicated App Store Connect API key for notarization

Notarization means Apple scans the app and issues a "ticket" that Macs check before opening it. The workflow logs in to Apple's notary service with an App Store Connect API key.

**Use a new key just for this**, not the one in `~/.appstoreconnect/asc.env` and not any key a family member uses for their own apps. A dedicated key can be revoked on its own if GitHub ever leaks it, without breaking anything else.

1. If you have never used the App Store Connect API: [App Store Connect](https://appstoreconnect.apple.com) → **Users and Access** → **Integrations** → **Request Access**, agree to the terms, submit, and wait for Apple's approval.
2. **Users and Access** → **Integrations** → **App Store Connect API** → **Team Keys** → **Generate API Key** (or **+** if you have keys already).
3. Name: `ShipKit notarization (GitHub Actions)`. Access: **Developer**. (Apple doesn't document a role for notarization. Apple Developer Forums reports say Developer is enough; `@electron/notarize`'s README says App Manager. Start with Developer, the lowest. If the workflow fails at notarization with HTTP 401 or 403, revoke this key and make one with **App Manager**.) Click **Generate**. You can't change a key's access later, only revoke it.
4. **Download API Key** right away. Apple lets you download it **once**. Move it next to your other keys:

   ```sh
   mkdir -p ~/.appstoreconnect/private_keys && chmod 700 ~/.appstoreconnect ~/.appstoreconnect/private_keys
   mv ~/Downloads/AuthKey_*.p8 ~/.appstoreconnect/private_keys/
   chmod 600 ~/.appstoreconnect/private_keys/AuthKey_*.p8
   ```

5. Note the **Key ID** (in the key's row; also the part of the file name after `AuthKey_`) and the **Issuer ID** (shown above the key list). Neither is a password, but treat them as private.

Leave `~/.appstoreconnect/asc.env` alone; it keeps pointing at your everyday key.

### 4. Add the five repository secrets

Run these from any folder. Each reads the value from a file or a pipe, so nothing appears on screen or in your shell history. Replace `KEYID` with the Key ID from step 3 (it's not secret, so typing it is fine).

```sh
R=ashishnag124/shipkit
KEY=~/.appstoreconnect/private_keys/AuthKey_KEYID.p8

# Developer ID certificate (.p12 as base64) and its password
gh secret set CSC_LINK          -R "$R" < ~/.shipkit-release/DeveloperID.p12.b64
gh secret set CSC_KEY_PASSWORD  -R "$R" < ~/.shipkit-release/p12-password.txt

# Notarization key (.p8 as base64), its Key ID and your Issuer ID
base64 -i "$KEY" | gh secret set APPLE_API_KEY_BASE64 -R "$R"
printf '%s' KEYID | gh secret set APPLE_API_KEY_ID -R "$R"
pbpaste | gh secret set APPLE_API_ISSUER -R "$R"   # first copy the Issuer ID from App Store Connect

gh secret list -R "$R"   # shows the five names and dates, never the values
```

| Secret | What it is |
|---|---|
| `CSC_LINK` | The Developer ID Application `.p12`, base64. electron-builder accepts base64 here directly. |
| `CSC_KEY_PASSWORD` | The `.p12` password. |
| `APPLE_API_KEY_BASE64` | The `.p8` notarization key, base64. The workflow writes it to a temporary `AuthKey_<id>.p8` file, points `APPLE_API_KEY` at it, and deletes it after the build. |
| `APPLE_API_KEY_ID` | The key's Key ID. |
| `APPLE_API_ISSUER` | Your team's Issuer ID. |

`GH_TOKEN` is not a secret you add: the workflow uses its own `GITHUB_TOKEN`, limited to `contents: write` on this repo.

If you'd rather reuse the key from `~/.appstoreconnect/asc.env` (not recommended, see step 3), load it without printing anything and pipe the values in:

```sh
( set -a; . ~/.appstoreconnect/asc.env; set +a
  base64 -i "$ASC_KEY_PATH" | gh secret set APPLE_API_KEY_BASE64 -R ashishnag124/shipkit
  printf '%s' "$ASC_KEY_ID"    | gh secret set APPLE_API_KEY_ID     -R ashishnag124/shipkit
  printf '%s' "$ASC_ISSUER_ID" | gh secret set APPLE_API_ISSUER     -R ashishnag124/shipkit )
```

Then tidy up: `rm ~/.shipkit-release/DeveloperID.p12.b64` (the `.p12` and password are in your password manager). Keep the `.p8` where it is.

### 5. Cut the first release (v0.1.0)

1. Set the version through the normal flow: on a branch from `dev`, run `npm version 0.1.0 --no-git-tag-version`, open a PR into `dev`, merge, then promote `dev` → `main`.
2. Tag the merged commit on `main` and push the tag:

   ```sh
   git switch main && git pull
   git tag v0.1.0
   git push origin v0.1.0
   ```

3. Watch **Actions → Release** on GitHub. It takes roughly 15–40 minutes; notarization is most of it (Apple says most submissions finish within 15 minutes).
4. If it fails, the red step says why:

   | Step / message | Fix |
   |---|---|
   | "Repository secret X is not set" | Add it (step 4), then re-run the job. |
   | "Tag vX does not match package.json version" | Delete the tag (`git push origin :refs/tags/vX && git tag -d vX`), fix the version, tag again. |
   | Notarization error with HTTP 401/403 | Wrong Key ID/Issuer ID, or the key's role is too low (step 3). |
   | Notarization "Invalid" | The log printed by electron-builder links to Apple's notary log. |
   | "not accepted by Gatekeeper as Notarized Developer ID" | Signing or notarization didn't take. Check the spctl output printed just above. |

   Before re-running after a failure that got as far as uploading, delete the draft release on GitHub (its tag stays), so the new run starts clean.

### 6. Check the draft on a real Mac, then publish

1. On the **Releases** page, open the draft, download `ShipKit-Apple-Silicon.dmg` (or Intel) in Safari, open it, drag ShipKit to **Applications**.
2. In Terminal:

   ```sh
   spctl -a -vv /Applications/ShipKit.app
   # must say: accepted   and   source=Notarized Developer ID   and your name/Team ID
   xcrun stapler validate /Applications/ShipKit.app
   # must succeed (exit code 0)
   codesign -dv --verbose=2 /Applications/ShipKit.app 2>&1 | grep -E 'Authority=Developer ID Application|TeamIdentifier'
   ```

3. Open ShipKit from Applications by double-clicking. The only warning should be macOS's normal "ShipKit is an app downloaded from the Internet. Are you sure you want to open it?" with an **Open** button.
4. For the first release (and after any change to packaging), go through [`docs/MAC-TEST.md`](MAC-TEST.md).
5. Publish: edit the draft on GitHub → **Publish release** (or `gh release edit v0.1.0 -R ashishnag124/shipkit --draft=false`).

## Later releases

1. PR into `dev` that bumps `version` (`npm version 0.1.1 --no-git-tag-version`), merge, promote to `main`.
2. `git tag v0.1.1 && git push origin v0.1.1` on `main`.
3. When the run is green, do step 6 (quick check), then **Publish release**.

The tag must always be `v` + the `package.json` version, and versions must only go up: auto-update only moves to a higher version. To undo a bad release, ship a fixed higher version; there is no downgrade.

## What people see when an update ships

- Only **published** releases are offered. Drafts are invisible to the updater.
- When someone opens a signed ShipKit (installed from the DMG), it checks GitHub once in the background. Development runs (`npm run dev`) never check.
- If there's a newer version, it downloads the update zip for their kind of Mac (Apple Silicon or Intel) in the background, then shows: **"A new version of ShipKit is ready"** with **Restart now** / **Later**.
- **Restart now** closes and reopens ShipKit on the new version. **Later** installs it the next time they quit ShipKit.
- If anything goes wrong (offline, GitHub down), nothing is shown; it's written to the log and tried again next launch.
- Updating only works for signed apps. Keep signing with the same Apple team: Squirrel.Mac (the macOS updater inside electron-updater) is expected to reject an update signed by a different team (not tested here; see "Not verified").
- It also needs ShipKit to be in a writable place like **Applications**, not running straight from the DMG. (See MAC-TEST.md.)

## Local builds (no certificate, no secrets)

```sh
npm ci
npm run dist          # unsigned dmg + zip for both Macs in dist/
# quicker, app folder only, Apple Silicon only:
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac --dir --arm64 --publish never
open dist/mac-arm64/ShipKit.app
```

These builds are **not signed or notarized**. They open on the Mac that built them, but on any other Mac Gatekeeper blocks them (since macOS Sequoia people would have to go to System Settings → Privacy & Security → Open Anyway). Never share them; never upload them to a release. They also never auto-update.

`CSC_IDENTITY_AUTO_DISCOVERY=false` stops electron-builder from picking up a certificate from your keychain by accident.

## Local signed build (no CI)

Done once on 2026-12-07 on the owner's Mac, and it worked. Use it to check signing and notarization without GitHub Actions; never upload its output by hand to a release (tag and let `release.yml` publish).

1. The **Developer ID Application** identity is in the login keychain (`security find-identity -v -p codesigning` lists it).
2. In one Terminal window, load the notarization key without printing it, and name the identity:

   ```sh
   set -a; . ~/.appstoreconnect/asc.env; set +a
   export APPLE_API_KEY="$ASC_KEY_PATH" APPLE_API_KEY_ID="$ASC_KEY_ID" APPLE_API_ISSUER="$ASC_ISSUER_ID"
   export CSC_NAME="Developer ID Application: <name> (<TEAMID>)"   # as listed by find-identity
   npx electron-builder --mac --publish never -c.forceCodeSigning=true
   ```

   `APPLE_API_KEY` is the **path** to the `.p8` file (see "Verified" below). Close the window afterwards so the variables go away.
3. Check both apps (Apple Silicon `dist/mac-arm64/ShipKit.app` and Intel `dist/mac/ShipKit.app`):

   ```sh
   spctl -a -vv dist/mac-arm64/ShipKit.app     # accepted, source=Notarized Developer ID
   xcrun stapler validate dist/mac-arm64/ShipKit.app
   ```

Result on 2026-12-07: both apps were signed, notarized and stapled; `spctl` said "accepted, source=Notarized Developer ID" for both and `stapler validate` passed for both.

Limits of that run:

- **The DMG container is not signed or stapled**; only the app inside it is. Gatekeeper checks the app when it's opened, so this is expected to be fine (the app's own ticket is stapled), but the DMG itself shows as unsigned.
- It was checked **only on the Mac that built it**, not after downloading on another Mac (quarantine, first-launch prompt): that is still MAC-TEST.md §1.
- It used the everyday key from `~/.appstoreconnect/asc.env`, not the dedicated notarization key recommended in step 3, so it says nothing about which App Store Connect role is the minimum.

## App icon

`build/icon.svg` is the source. `node build/make-icon.mjs` renders it with Playwright's Chromium to `build/icon.png` (1024 px, transparent) and builds `build/icon.icns` with `sips` and `iconutil` (macOS only). Commit all three. electron-builder uses `build/icon.icns` for the app and the DMG without any config.

## Notes

- **Why not one universal app:** two separate builds are about half the download each; electron-updater picks the right zip by architecture. See `docs/DECISIONS.md`.
- **ELECTRON_RUN_AS_NODE:** ShipKit runs its own binary as Node for its bundled scripts (on Macs without Node). This needs Electron's `RunAsNode` fuse, which is on by default; `electron-builder.yml` doesn't flip any fuses. Don't turn it off. The signed binary has the same entitlement (`allow-jit`) in both modes, and the hardened runtime doesn't limit which programs ShipKit may launch (bash, brew, gh, node...).
- **Entitlements:** `build/entitlements.mac.plist`, one entitlement (`com.apple.security.cs.allow-jit`), used for the app and its helpers; each choice is explained in the file.
- **A leaked notarization key:** revoke it in App Store Connect, make a new one (step 3), and replace the three `APPLE_API_*` secrets. **A leaked certificate** is more serious: revoking a Developer ID certificate can affect apps already signed with it, so read Apple's Developer ID guidance (https://developer.apple.com/support/developer-id/) before revoking. Not verified here.

## Verified

Checked on 2026-12-06 against these sources (and the installed packages where noted). electron.build's main site now documents the unreleased v27; the v26 pages and the installed 26.18.0 source were used for config.

- electron-builder **26.18.0** is current (`npm view electron-builder version`); electron-updater **6.8.11** is `latest` (`npm view electron-updater dist-tags`); electron **45.6.1**.
- Notarization env vars for API-key auth are `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`; all three must be set together; notarization runs when they are set and is skipped with a warning when none are; `mac.notarize: false` turns it off. Sources: https://www.electron.build/v26/docs/mac (notarize option), installed `app-builder-lib/out/mac/MacTargetHelper.js` (`getNotarizeOptions`, `notarizeIfProvided`).
- **`APPLE_API_KEY` must be a file path** in 26.18.0: it is passed unchanged to `notarytool --key` (installed `@electron/notarize` 2.5.0 `lib/notarytool.js`). The v26 notarization page (https://www.electron.build/v26/docs/features/code-signing/notarization) and the v27 page (https://www.electron.build/docs/notarization) say base64 contents are accepted; the installed code doesn't do that, so the workflow writes the file.
- Stapling is automatic after notarization (installed `@electron/notarize` `lib/index.js` calls `stapleApp`; https://www.electron.build/v26/docs/features/code-signing/notarization).
- `CSC_LINK` accepts "HTTPS URL, file:// path, local path, or base64-encoded .p12/.pfx"; `CSC_KEY_PASSWORD` is its password; `CSC_IDENTITY_AUTO_DISCOVERY=false` disables keychain discovery: https://www.electron.build/v26/docs/features/code-signing/
- `forceCodeSigning`: "Whether to fail if app will be not code signed", default false: https://www.electron.build/v26/docs/mac. Ran locally: `-c.forceCodeSigning=true` with no identity fails the build.
- `hardenedRuntime` default true, `gatekeeperAssess` default false, `build/entitlements.mac.plist` used if present; `entitlementsInherit` for helpers: https://www.electron.build/v26/docs/mac. In the installed source, helpers without `entitlementsInherit` get electron-builder's template, which adds `allow-unsigned-executable-memory` and `disable-library-validation` (`app-builder-lib/templates/entitlements.mac.plist`), so `entitlementsInherit` is set explicitly.
- Electron 12+ needs only `com.apple.security.cs.allow-jit`; `allow-unsigned-executable-memory` is for Electron 11 and older and "increases your app's attack surface": https://packages.electronjs.org/notarize. Electron's own `@electron/osx-sign` defaults give renderer and GPU helpers only `allow-jit` (installed `@electron/osx-sign/entitlements/`).
- `runAsNode` fuse is **enabled by default** and controls `ELECTRON_RUN_AS_NODE`; fuses are flipped before signing: https://www.electronjs.org/docs/latest/tutorial/fuses. Ran locally: `npx @electron/fuses read` on the built app shows RunAsNode Enabled; `ELECTRON_RUN_AS_NODE=1 ShipKit.app/Contents/MacOS/ShipKit -e …` runs Node 24.23.0 (arm64 and x64).
- Auto-update: macOS app must be signed; the `zip` target is required (`latest-mac.yml`); `autoDownload` and `autoInstallOnAppQuit` default to true; `quitAndInstall()` only after `update-downloaded`; GitHub provider reads the releases Atom feed: https://www.electron.build/v26/docs/features/auto-update and installed electron-updater 6.8.11 (`out/AppUpdater.d.ts`, `out/providers/GitHubProvider.js`). It is a no-op unless `app.isPackaged` (or `forceDevUpdateConfig`).
- electron-updater picks the Mac zip by the substring `arm64` in the file name (`MacUpdater.filterFilesForArch`), hence the zip names. Ran locally: `latest-mac.yml` lists only the two zips once `dmg.writeUpdateInfo: false`.
- Drafts: "Only users with push access will receive listings for draft releases"; "latest release" is "the most recent non-prerelease, non-draft release": https://docs.github.com/en/rest/releases/releases. Asset rename via `PATCH /repos/{owner}/{repo}/releases/assets/{asset_id}` with `name`: https://docs.github.com/en/rest/releases/assets
- Runner labels: `macos-26` = macOS 26 arm64 (also `macos-latest`); Intel images are `macos-26-intel` / `macos-15-intel`: https://github.com/actions/runner-images
- Action versions: `actions/checkout` v7.0.1 and `actions/setup-node` v7.2.0 are the latest releases; both run on `node24` (GitHub API, `gh api repos/actions/<name>/releases/latest`). Node 20 is no longer available on GitHub-hosted runners since 2026-09-23: https://github.blog/changelog/2026-09-24-node-20-is-no-longer-available-in-github-actions/
- Developer ID certificates: "Required role: Account Holder"; up to five Developer ID Application certificates; website steps: https://developer.apple.com/help/account/certificates/create-developer-id-certificates/. Xcode: Settings → Accounts → team → Manage Certificates → **+** → choose type; export via Control-click → Export Certificate (password, `.p12`): https://help.apple.com/xcode/mac/current/en.lproj/dev154b28f09.html
- Team API keys: Users and Access → Integrations → App Store Connect API → Team Keys → Generate API Key; role chosen at creation and not editable; Request Access is Account Holder only; keys download once: https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/
- Notary service: most submissions finish within 5 minutes, 98% within 15; zips can't be stapled (staple the app inside): https://developer.apple.com/documentation/security/customizing-the-notarization-workflow
- `gh secret set NAME < file` reads the value from standard input (`gh secret set --help`, gh 2.97.0).

### Not verified (needs real secrets or a real Mac)

- **Which App Store Connect role notarization needs.** Apple doesn't say. Forum posts (https://developer.apple.com/forums/thread/133063) report Developer works; https://packages.electronjs.org/notarize says App Manager.
- **`spctl` on GitHub's runner.** Whether `spctl -a -vv -t exec` on a hosted runner reports `source=Notarized Developer ID` is untested. If the verify step fails there while notarization logged success, check the printed spctl output before trusting or loosening the check.
- **The CI pipeline** has never run: importing the certificate from `CSC_LINK`, writing the key from `APPLE_API_KEY_BASE64`, the verify step, upload to a draft release and the DMG asset rename. First real run is v0.1.0. (Signing from the keychain with the hardened runtime, which notarization requires, notarization with an API key file, and stapling of both apps did work in a local build on 2026-12-07; see "Local signed build (no CI)".)
- A downloaded, quarantined copy opening on a different Mac with only the normal first-launch prompt (MAC-TEST.md §1).
- Auto-update from one signed version to the next, and Squirrel.Mac's same-team requirement, are untested (MAC-TEST.md §7).
