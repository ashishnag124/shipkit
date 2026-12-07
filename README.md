# ShipKit

ShipKit is a free Mac app that gets your Mac ready for [Claude Code](https://code.claude.com) to build websites and iPhone apps for you and put them online. It installs the tools, helps you create and connect the accounts, checks that each one really works, and then tells Claude what's set up so you can just describe what you want.

> **Early release (0.1.0).** ShipKit is new. Its screens have been tested many times, but so far only with simulated accounts and installs. The real sign-ins, installers and the test page have not yet been run end to end on a fresh Mac. If something goes wrong, nothing is hidden: ShipKit shows "Not working yet" rather than a tick. Please [report problems](#getting-help).

![The ShipKit welcome screen](docs/screenshots/welcome.png)

## What it does

- **Sets up your Mac** with free developer tools (Apple's command line tools, Homebrew, git, GitHub CLI, Node.js, Python, Cloudflare's `wrangler`, and for iPhone apps, Xcode and Expo's tools). Mostly one button; Apple's own installer windows ask for your Mac password.
- **Connects your accounts**, one at a time, in your web browser: GitHub (stores your code), Cloudflare (puts websites online), and only if you want them: your own domain, Resend (sends your apps' emails), Railway (servers and databases) and Apple's App Store.
- **Checks each one for real** and shows a ✓ only when the check passed.
- **Puts a test page online** so you see a working link before you start.
- **Tells Claude Code** which accounts and tools are ready, by writing a short section into Claude's memory file on your Mac. Next time you open Claude, it already knows.
- **Checks again each time you reopen it**, and tells you if a sign-in has run out.

![Choosing what you want to build](docs/screenshots/plans.png)

## What it won't do

- **It won't touch your website or email.** If you already have a domain with a live site, the recommended choice is "Don't touch it". Changing a live domain only happens if you choose "Move carefully" and confirm on a separate screen. Email sending adds three new records to a domain Cloudflare runs, only after you confirm the list; it never changes or deletes a record, and it doesn't touch your own inbox.
- **It won't spend money.** ShipKit never buys anything. The pages that cost money are listed below, and you'd pay on the company's own website.
- **It doesn't send your information anywhere** except to the services you sign in to, the official installers it downloads, and GitHub (to check for ShipKit updates). It has no tracking or analytics.
- **Your passwords and keys stay on your Mac**, in a private file only your user account can read. They are never shown on screen, in logs or in Claude's memory.
- **It doesn't build your app.** Claude does that, after setup.

## What it costs

ShipKit is free. What you need besides it, as ShipKit's own screens list it (prices can change; check on each company's site):

| | Cost |
|---|---|
| ShipKit | Free |
| Claude | Needs a paid Claude plan. Anthropic's setup page says Claude Code needs a Pro, Max, Ultra, Team, Enterprise or Console account; the free plan doesn't include it. You may already have one. |
| GitHub, Cloudflare (including its simple database) | Free |
| Your own domain (optional) | Keep one you have: no new cost. Buy a new one through Cloudflare: about $10–15 a year. |
| Resend (optional, for apps that send email) | Free for up to 3,000 emails a month (100 a day); $20 a month if you need more. No card needed. |
| Railway (optional, for apps with a real server) | Free for 30 days, then $0 (sleeps when idle) or $5 a month. Services stop after the trial unless you pick one; ShipKit offers a calendar reminder. |
| iPhone apps (optional) | Apple Developer Program: $99 a year. Expo and Xcode: free. |

Only Apple, a new domain and a paid Claude plan ask for a card. If any other page asks for one, stop: you don't need it.

## Download

You need a Mac. First check which kind: click the **Apple menu** (the apple in the top-left corner of the screen) → **About This Mac**. If it shows **Chip** (for example "Apple M2"), you have Apple Silicon. If it shows **Processor** with "Intel" in it, you have an Intel Mac.

- **[Download for Apple Silicon (M1, M2, M3, M4 and newer)](https://github.com/ashishnag124/shipkit/releases/latest/download/ShipKit-Apple-Silicon.dmg)**
- **[Download for Intel Macs](https://github.com/ashishnag124/shipkit/releases/latest/download/ShipKit-Intel.dmg)**

These links always give the newest version.

### Opening it the first time

1. Open the downloaded file (it's in **Downloads**). A window appears with ShipKit and an Applications folder.
2. Drag **ShipKit** onto **Applications**. Then close that window and eject the disk (the ⏏ next to ShipKit in Finder's sidebar).
3. Open **Applications** and double-click **ShipKit**.
4. macOS asks "ShipKit is an app downloaded from the Internet. Are you sure you want to open it?" Click **Open**. That's normal for any app from the internet. ShipKit is signed and notarized (checked by Apple), so you shouldn't see any other warning. If you do, don't work around it; [tell us](#getting-help).

Run ShipKit from Applications, not from the downloaded disk: updates only work from Applications.

### What to expect

ShipKit asks a few questions (what you want to build, whether you have a domain, whether you want iPhone apps), then walks you through one step at a time. It shows how long the remaining steps should take. Some things are waits on other people: Apple's approval for iPhone apps can take up to 2 days (longer for a company), and moving a domain to Cloudflare usually takes under an hour. You can close ShipKit at any time; it opens where you left off.

![Connecting GitHub](docs/screenshots/connect.png)

At the end, "Check everything and save" checks every account, saves what works into Claude's memory, and lists anything that isn't working yet with a **Fix this** button.

![The finish screen](docs/screenshots/finish.png)

Then open the **Claude** app (the last screen shows how to get it if you don't have it) and describe what you want to build in your own words.

When you open ShipKit again later, it checks everything by itself and tells you what changed.

![The checkup when ShipKit is reopened](docs/screenshots/checkup.png)

ShipKit updates itself: when a new version is ready it asks you to restart.

## Getting help

- If a step fails, ShipKit says what happened in plain words. Click **Copy diagnostics** (in the failure box, and at the bottom of the last screen) and paste it into a message to whoever helps you. It contains no passwords or keys.
- To report a problem: [open an issue on GitHub](https://github.com/ashishnag124/shipkit/issues) (needs a free GitHub account). Include what you clicked, what you saw, and the diagnostics.
- Claude can help too: in Claude Code, say "check my setup" and it runs ShipKit's health check.

## Removing ShipKit

Quit ShipKit and drag it from Applications to the Trash. Your accounts and tools keep working, and Claude keeps knowing about them.

To remove more (what ShipKit told Claude, the tools it installed, account access, the test page), see **[docs/UNINSTALL.md](docs/UNINSTALL.md)**. It lists everything ShipKit puts on your Mac.

---

## For developers

ShipKit is an Electron app (plain HTML/CSS/JS renderer, ES-module main process, no framework). Mac only.

```sh
npm ci
npm run dev              # run the app
npm test                 # unit, integration and security tests (node --test)
npm run lint
npm run e2e              # Playwright walk-throughs against the dev server in mock mode
npm run devserver:mock   # the UI in a normal browser, everything faked, in a throwaway HOME
npm run dist             # local unsigned dmg + zip into dist/
```

**Mock mode** (`SHIPKIT_MOCK=1`, scenarios such as `happy`, `fail-logins`, `fresh-mac`, `waiting-apple`, `returning`) replaces installers, logins, checks and the network with scripted fakes but keeps the real state, secrets and profile code. Tests never touch your real home folder. Details in [docs/API.md](docs/API.md).

**Docs**

| | |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Processes, security model, files on disk |
| [docs/API.md](docs/API.md) | The main-process API the UI calls |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Choices made and what was checked against live docs, by date |
| [docs/REVIEWS.md](docs/REVIEWS.md) | Usability reviews and open findings |
| [docs/RELEASING.md](docs/RELEASING.md) | Signing, notarization, releases, auto-update |
| [docs/MAC-TEST.md](docs/MAC-TEST.md) | The real-Mac checklist for each release |
| [docs/UNINSTALL.md](docs/UNINSTALL.md) | Everything ShipKit writes, and how to remove it |
| [HANDOFF.md](HANDOFF.md) | The original build brief |

**Claude skill.** `resources/claude/SKILL.md` is a small Claude Code skill that points Claude at the app (`open -a ShipKit`) and its health check (`~/.config/ai-builder/bin/check_setup.sh`). ShipKit copies it to `~/.claude/skills/shipkit/SKILL.md` when the person clicks Check everything and save.

**Releases.** Pushing a tag `vX.Y.Z` runs `.github/workflows/release.yml`: build for Apple Silicon and Intel, sign with a Developer ID certificate, notarize, staple, and upload to a draft GitHub release that the owner tests and publishes. Installed copies update through electron-updater. See [docs/RELEASING.md](docs/RELEASING.md). The app icon is generated from `build/icon.svg` by `node build/make-icon.mjs`.

**Licence.** [MIT](LICENSE).
