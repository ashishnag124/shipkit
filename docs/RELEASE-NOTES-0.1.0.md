# ShipKit 0.1.0 — first public release

ShipKit is a free Mac app that gets a Mac ready for Claude Code to build websites and iPhone apps and put them online. This is the first release. It is early: please read "Known limits" before relying on it.

## Download

- [Apple Silicon (M1 and newer)](https://github.com/ashishnag124/shipkit/releases/latest/download/ShipKit-Apple-Silicon.dmg)
- [Intel Macs](https://github.com/ashishnag124/shipkit/releases/latest/download/ShipKit-Intel.dmg)

Not sure which? Apple menu → About This Mac: **Chip** means Apple Silicon, **Processor** (Intel) means Intel.

## What's in it

- A step-by-step setup window: what you want to build, starting the long waits (Apple enrollment, Xcode download), setting up the Mac, GitHub, Cloudflare, your domain, Railway and iPhone apps. Steps you don't need are skipped.
- Mac setup with one button per item and Apple's own installers: command line tools, Homebrew, the developer tools, Claude Code.
- Sign-ins in your browser with a one-time code shown large in ShipKit, detected automatically.
- A real check behind every ✓. Anything that fails stays "Not working yet" with Try again, Finish this later and Copy diagnostics.
- Domains: "Don't touch it" (recommended for live sites) or a careful move that compares your email records before anything switches.
- "Check everything and save": writes a "My build stack" section into Claude Code's memory, describing only what passed.
- "Put a test page online": a one-page site on your Cloudflare account, so you get a working link straight away.
- A checkup each time you reopen ShipKit after saving, which says what stopped working or became ready since last time.
- Signed with a Developer ID, notarized by Apple, and updates itself from GitHub releases.

## Known limits

Be aware of these before you start:

- **Tested only with simulated accounts so far.** The usability reviews (both test personas at 7–8 out of 10) used fake sign-ins, installs and checks. These have **not** been run for real on a fresh Mac: the GitHub, Cloudflare, Expo and Railway sign-ins from inside the app; the Homebrew installer when Apple's command line tools are missing; the test page upload to a real Cloudflare account (including a brand-new account that has no workers.dev address yet); a real sign-in expiring; and the moment a business owner adds you to their Apple team.
- **Auto-update has not been tested** from one release to the next.
- The signed and notarized build was checked only on the Mac that built it. The disk image itself isn't signed; the app inside it is.
- Click paths on other companies' websites (GitHub, Cloudflare, GoDaddy and other registrars, Railway, Apple, Expo) and the prices shown were written from their docs and may have changed.
- Open findings from the last review (round 6), not fixed in this release:
  - After fixing something the reopen check flagged, the finish screen can still show the old failure until you check again, and Continue doesn't lead back to it.
  - "Waiting for the owner" on the iPhone step comes from your own answer, not from Apple, so it doesn't clear by itself: when the owner tells you they've added you, open the iPhone step and answer Yes.
  - If the test page fails on a new Cloudflare account, the instructions are one dense paragraph and the main button is Try again rather than Open Cloudflare.
  - "Fix this" for an expired GitHub sign-in opens on "Do you already have a GitHub account?" with nothing saying the sign-in ran out. Don't choose "No, not yet" if you already have one.
  - The test page button can sit below the fold after the final check.
  - "Your test page is online" means the upload finished; ShipKit doesn't load the page to check. Offline, ticks in the sidebar come from the last check.
  - Smaller wording issues listed in [docs/REVIEWS.md](REVIEWS.md) (round 6).

## Removing it

Drag ShipKit from Applications to the Trash. Everything else ShipKit put on your Mac, and how to remove it, is in [docs/UNINSTALL.md](UNINSTALL.md).

## Reporting a problem

[Open an issue](https://github.com/ashishnag124/shipkit/issues). Say what you clicked and what you saw, and paste the text from **Copy diagnostics** (it has no passwords or keys).
