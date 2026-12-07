# Prerequisites (Mac)

Goal: Homebrew, Node.js 20+, and the command-line tools for each chosen service. `git` comes with Apple's Command Line Tools (installed alongside Homebrew), so don't install it separately.

## 1. Check first

`preflight.sh` already reported what's installed. Skip anything present. If Homebrew lives in `/usr/local` on an Apple Silicon Mac, it's the old Intel version — leave it unless something breaks.

## 2. Homebrew (only if missing)

Tell them (level *new*: one message, wait for done):

> Open a **new Terminal window** (if you're talking to me in Terminal, press ⌘N there; otherwise ⌘Space → type *Terminal* → Enter). Paste this and press Enter:
> ```
> /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
> ```
> - It asks for your **Mac login password**. Type it — nothing shows while you type, that's normal — and press Enter. (Touch ID doesn't work here.)
> - It says **"Press RETURN/ENTER to continue"** — press Enter. Then it works for a few minutes.
> - If a pop-up asks to install **command line developer tools**, click Install and let it finish.
> - At the end it prints **Next steps** with lines starting `echo` and `eval`. Drag over those lines to select them, ⌘C, paste them back into Terminal, Enter.
> - Close that window and open a new one. Reply *done*.

Verify: `brew --version`. If Claude Code's shell can't find it but `/opt/homebrew/bin/brew --version` works, the "Next steps" lines weren't run — have them do that, then restart Claude Code.

## 3. Tools (you can run these — no password needed)

Only what's missing, only for chosen services:

```bash
brew install node gh            # always (node is needed for the setup window)
brew install railway            # if plans.data = railway
npm install -g eas-cli          # if iPhone via Expo
```

Cloudflare's `wrangler` is never installed globally — always `npx wrangler …`.

Verify: `bash ~/.config/ai-builder/bin/check_setup.sh prereqs`.
