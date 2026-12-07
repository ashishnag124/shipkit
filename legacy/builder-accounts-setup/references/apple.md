# Apple — App Store Connect, TestFlight, Expo/Xcode

Only when `plans.ios = now`. `later` → skip entirely; the profile tells future sessions to run this step when needed.

One-liner: *"App Store Connect is Apple's site for putting apps on iPhones — first to testers (TestFlight), then the App Store. A key lets Claude upload builds."*

## 1. Enrollment — start this FIRST (up to 48h)
$99/year. Confirm they're OK with it.
> 1. At https://account.apple.com → Sign-In and Security: two-factor must be **on**, and your first/last name must be your **legal name** (it's the seller name; nicknames delay approval).
> 2. Easiest: on iPhone, install the **Apple Developer** app → Account → **Enroll Now**. Or https://developer.apple.com/programs/enroll/ → Start your enrollment.
> 3. Choose **Individual / Sole Proprietor**, pay $99.
> 4. Wait for **"Welcome to the Apple Developer Program"**. Carry on with other steps meanwhile.

Company enrollment needs a D-U-N-S number — pause and let them get help.

## 2. Team ID (not secret)
> https://developer.apple.com/account → **Membership details** → copy **Team ID** (10 characters) → paste here.

`state.mjs set apple.teamId <ID>`, `apple.teamType INDIVIDUAL` (or `COMPANY_OR_ORGANIZATION`). For Expo also `set_secret.sh EXPO_APPLE_TEAM_ID` and `EXPO_APPLE_TEAM_TYPE` (pipe the value: `printf INDIVIDUAL | bash …/set_secret.sh EXPO_APPLE_TEAM_TYPE`).

## 3. App Store Connect API key
> 1. Open https://appstoreconnect.apple.com/access/integrations/api (Users and Access → Integrations → App Store Connect API).
> 2. **Team Keys** tab. If you see **Request Access**, click it and accept (one time).
> 3. **Generate API Key** (or +). Name `Claude Code`, Access **App Manager** → Generate.
> 4. **Download** — Apple allows this **once**. A file like `AuthKey_ABC123XYZ9.p8` lands in Downloads.
> 5. Click **Copy** next to the **Issuer ID** above the table, reply *done*.

Then you:
```bash
mkdir -p ~/.appstoreconnect/private_keys && chmod 700 ~/.appstoreconnect ~/.appstoreconnect/private_keys
ls ~/Downloads/AuthKey_*.p8          # macOS may ask to allow access to Downloads — tell them to click Allow
mv ~/Downloads/AuthKey_<KEYID>.p8 ~/.appstoreconnect/private_keys/ && chmod 600 ~/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8
B=~/.config/ai-builder/bin
bash $B/set_secret.sh ASC_ISSUER_ID --clipboard
printf '%s' "<KEYID>" | bash $B/set_secret.sh ASC_KEY_ID
printf '%s' "$HOME/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8" | bash $B/set_secret.sh ASC_KEY_PATH
node $B/state.mjs set apple.keyId <KEYID>
```
Expo path: also save `EXPO_ASC_KEY_ID`, `EXPO_ASC_API_KEY_PATH`, `EXPO_ASC_ISSUER_ID` with the same values (EAS reads these names).

If several `AuthKey_*.p8` files are in Downloads, ask which one. (The setup window does all of this with a file picker.)

Verify: `check_setup.sh apple` → signs a short-lived token and calls the App Store Connect API. 401 = wrong Issuer ID (must be from **Team Keys**) or revoked key.

## 4a. Expo (recommended)
> https://expo.dev/signup (Sign in with GitHub is fine). Then in a **new Terminal window**: `eas login --browser` → approve in the browser.

Use `--browser`: accounts created with GitHub have no Expo password. Verify `check_setup.sh expo`; record `expo.username`.

Tell them now: the **first** `eas build --platform ios` for each new app must be run by them in Terminal — Apple asks for their Apple ID and a 2FA code once to create certificates. Later builds and `--auto-submit` to TestFlight can run from Claude with the secrets loaded. Each app also needs an App Store Connect app record (Apps → + → New App, matching bundle ID) — a manual step Claude walks them through per project. If EAS reports the key lacks permission to manage certificates, create a second key with **Admin** access.

## 4b. Native Swift/Xcode
> Install **Xcode** from the Mac App Store (~1 hour). Open it once, accept the license. Xcode → Settings → Accounts → + → Apple ID → sign in.

Verify `check_setup.sh xcode`.

## Ask-first rules (already in the profile)
TestFlight uploads when asked: fine. Submitting for App Review, public release, prices, in-app purchases: always ask.
