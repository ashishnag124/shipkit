# Removing ShipKit

This page lists everything ShipKit puts on your Mac and how to remove each part. It was written by reading ShipKit's code (version 0.1.0). Take only the parts you want:

1. [Remove ShipKit itself](#1-remove-shipkit-itself) — safe and simple, no Terminal needed.
2. [Remove what ShipKit told Claude](#2-remove-what-shipkit-told-claude) — only if you also want Claude to forget your setup.
3. [Remove the tools it installed](#3-remove-the-tools-it-installed-optional) — optional; other apps may use them.
4. [Disconnect your accounts](#4-disconnect-your-accounts) — log this Mac out, and remove ShipKit's access on each website.
5. [Take down the test page](#5-take-down-the-test-page).

Nothing here touches your website, your domain or your email.

**Opening a hidden folder in Finder.** Several places below start with `~/` (your home folder) and some are hidden. To open one: in Finder, choose **Go → Go to Folder…** (or press Shift-Command-G), paste the path, press Return.

## 1. Remove ShipKit itself

No Terminal needed.

1. Quit ShipKit (**ShipKit → Quit ShipKit**, or Command-Q).
2. Open **Applications** in Finder and drag **ShipKit** to the Trash.
3. Its own small files can go too. For each folder below, use **Go → Go to Folder…**, paste the path, and drag the folder that opens to the Trash (if Finder says it can't be found, it was never created; skip it):

   | Folder | What it is |
   |---|---|
   | `~/Library/Application Support/ShipKit` | Window size, a small helper that lets ShipKit run its own scripts, and the window's browser cache. |
   | `~/Library/Logs/ShipKit` | ShipKit's log (passwords and keys are blanked out before anything is written). |
   | `~/Library/Caches/shipkit-updater` | Downloaded updates. |

   If they exist, these two files can go as well: `~/Library/Preferences/com.ashishnag124.shipkit.plist` and the folder `~/Library/Saved Application State/com.ashishnag124.shipkit.savedState`.

4. Empty the Trash when you're sure.

That's ShipKit gone. Your accounts, the tools it installed and what it told Claude all stay and keep working. Claude keeps using its setup scripts in `~/.config/ai-builder/bin`, which work without the app.

## 2. Remove what ShipKit told Claude

Only do this if you also want Claude to forget your setup. Claude Code itself keeps working.

### ShipKit's setup folder: `~/.config/ai-builder`

Go → Go to Folder… → `~/.config` and drag the **ai-builder** folder to the Trash, then empty the Trash (it holds saved keys). It contains:

| File | What it is |
|---|---|
| `state.json` | Your answers and which checks passed. |
| `secrets.env` | Keys you pasted into ShipKit (for example a Cloudflare DNS token). Private to your user account. |
| `build-stack.md` | The text ShipKit wrote into Claude's memory. |
| `dns-snapshot-<your domain>.json` | Only if you moved a live domain "carefully": a copy of its DNS records from before the move. Keep it if you might need to compare later. |
| `railway-trial-reminder.ics` | Only if you clicked "Add a reminder to my calendar". The calendar event itself stays in Calendar; delete it there if you like. |
| `bin/` | The setup and health-check scripts Claude runs. |

### The "My build stack" section in Claude's memory

ShipKit wrote a section into `~/.claude/CLAUDE.md` between two marker lines and left everything else in that file alone.

1. Go → Go to Folder… → `~/.claude`
2. Open **CLAUDE.md** with TextEdit (Control-click → Open With → TextEdit).
3. Delete everything from the line `<!-- ai-builder:start -->` to the line `<!-- ai-builder:end -->`, including those two lines. Save.

If nothing else was in the file, you can trash the whole file instead. `CLAUDE.md.bak` next to it is the copy from just before ShipKit's last change; trash it if you don't need it.

ShipKit also added one small Claude skill: the folder `~/.claude/skills/shipkit`. Move that folder to the Trash.

The same section may also be in `~/.codex/AGENTS.md` (Codex) and `~/.gemini/GEMINI.md` (Gemini), if you use those. Remove it the same way.

### Claude permission rules (only if you ticked "Let Claude run the read-only checks without asking")

ShipKit added these six lines to the `"allow"` list in `~/.claude/settings.json` and changed nothing else:

```
"Bash(bash ~/.config/ai-builder/bin/check_setup.sh:*)",
"Bash(bash ~/.config/ai-builder/bin/mac_setup.sh status)",
"Bash(gh auth status:*)",
"Bash(npx wrangler whoami:*)",
"Bash(railway whoami:*)",
"Bash(eas whoami:*)",
```

Open `settings.json` in TextEdit and delete those lines. Mind the commas: the last item in a list has no comma after it. If you're unsure, leave them; they only let Claude run read-only checks without asking. `settings.json.bak` is the copy from before ShipKit changed it.

### Other things ShipKit wrote

| What | Where | Remove? |
|---|---|---|
| Your App Store Connect key (only if you set up iPhone apps) | `~/.appstoreconnect/private_keys/AuthKey_<Key ID>.p8` | Trash it only after revoking the key ([section 4](#apple-app-store-connect)); the original download may still be in Downloads too. Other tools may use this folder, so trash only that one file. |
| Homebrew's installer download (Apple Silicon) | `~/Downloads/Homebrew.pkg` | Safe to trash. |
| Your projects folder | `~/Projects` (or the folder you chose) | **Keep it**: Claude puts your projects here. Only `shipkit-test-page` inside it is ShipKit's (see [section 5](#5-take-down-the-test-page)). |
| Terminal settings | Two short blocks in `~/.zprofile`, each starting with a `# ai-builder:` line | Keep them while Homebrew is installed: they let Terminal (and Claude) find the tools. Remove them only after removing Homebrew (section 3). |
| Git settings | Your global git settings (`~/.gitconfig`) | See below. |

**Git settings.** When you connected GitHub, ShipKit ran `gh auth setup-git`, which tells git to use your GitHub login. If git had no name or email yet (or you accepted ShipKit's offer to replace them), it also set your name, your private GitHub address (`…@users.noreply.github.com`) and the default branch name `main`. These are harmless to keep. To remove the GitHub login link, paste these in Terminal (each removes one setting; an error saying it isn't set just means there was nothing to remove):

```sh
git config --global --unset-all credential.https://github.com.helper
git config --global --unset-all credential.https://gist.github.com.helper
```

## 3. Remove the tools it installed (optional)

These are standard, widely used tools. Other apps, and Claude, may rely on them. Removing them is never needed to remove ShipKit. All commands below are pasted into Terminal (Applications → Utilities → Terminal).

**Command-line programs Claude uses** (from Homebrew and npm). First the two npm ones, then the Homebrew ones. Leave out anything you want to keep:

```sh
npm uninstall -g wrangler eas-cli
brew uninstall gh uv jq
brew uninstall watchman cocoapods railway   # only installed if you chose iPhone apps / Railway
brew uninstall node python git              # Node.js, Python 3 and git from Homebrew
```

`brew uninstall` refuses to remove something another installed program needs and tells you which; that's a safe stop.

**Homebrew itself.** Homebrew's own uninstaller (from https://github.com/Homebrew/install#uninstall-homebrew) removes Homebrew and everything installed with it. It asks before deleting:

```sh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/uninstall.sh)"
```

Then remove the two `# ai-builder:` blocks from `~/.zprofile` (open it in TextEdit like CLAUDE.md above; each block is a comment line and the line after it).

Not tested with ShipKit: whether the uninstaller fully removes a Homebrew that was installed from its `.pkg` installer (which ShipKit uses on Apple Silicon). VERIFY.

**Claude Code.** Anthropic's instructions for removing the native install (https://code.claude.com/docs/en/setup, "Uninstall Claude Code"), which removes the program and its versions folder:

```sh
rm -f ~/.local/bin/claude
rm -rf ~/.local/share/claude
```

This doesn't remove your Claude settings and history in `~/.claude`; see Anthropic's page if you want that too. The Claude desktop app is removed like any app: drag it from Applications to the Trash.

**Xcode** (only if you set up iPhone apps): drag **Xcode** from Applications to the Trash. It is large, so this frees a lot of space.

**Apple's Command Line Tools.** macOS and many apps use these; we suggest keeping them. If you do want them gone, this deletes exactly that one Apple folder and asks for your Mac password:

```sh
sudo rm -rf /Library/Developer/CommandLineTools
```

## 4. Disconnect your accounts

Removing ShipKit doesn't log anything out. Each tool keeps its own login on this Mac, and each website keeps a record of the access you approved. Do both parts for any account you want fully disconnected. Logging out first is fine even if you later delete the tool.

The website click paths marked VERIFY were not checked against the live sites when this was written (2026-12-07); menus change, so look for similarly named items.

### GitHub

- **This Mac:** `gh auth logout` (Terminal). In GitHub CLI 2.97 this only removes the login from this Mac; it doesn't cancel it on GitHub.
- **On GitHub:** profile picture → **Settings** → **Applications** (under Integrations) → **Authorized OAuth Apps** → **GitHub CLI** → **Revoke**. This logs out the GitHub CLI on every computer where you used it. (Checked 2026-12-07 against https://docs.github.com/en/apps/oauth-apps/using-oauth-apps/reviewing-your-authorized-oauth-apps and `gh auth logout --help`.)

### Cloudflare

- **This Mac:** `npx wrangler logout` (Terminal). Cloudflare's docs say this "will invalidate your current OAuth token and delete the stored credentials" (https://developers.cloudflare.com/workers/wrangler/commands/general/, checked 2026-12-07).
- **On Cloudflare:** if you pasted a DNS token into ShipKit (Domain step), delete it: Cloudflare dashboard → **My Profile** → **API Tokens** → the token's **⋯** menu → **Delete**. VERIFY.

### Resend (only if you set up email sending)

- **The API key:** resend.com → **API Keys** → the key ShipKit used (the name you gave it) → **⋯** → **Delete** (Resend may call it Revoke). Apps that use the same key stop sending. VERIFY.
- **Your domain at Resend:** resend.com → **Domains** → your domain → **⋯** → **Delete**. VERIFY.
- **The records on your domain** (only if ShipKit added them, on Cloudflare): Cloudflare dashboard → your domain → **DNS** → **Records**; delete only these three: TXT `resend._domainkey.<your domain>`, MX `send.<your domain>`, TXT `send.<your domain>`. Leave every other record alone. VERIFY.

### Railway (only if you chose it)

- **This Mac:** `railway logout` — "Logout of your Railway account and clear stored credentials" (https://docs.railway.com/cli/logout, checked 2026-12-07).
- **On Railway:** account settings → **Tokens**; delete any token you don't recognise. VERIFY.
- If you're on the free trial and won't use Railway, nothing more is needed: services stop when the trial ends.

### Expo (only if you set up iPhone apps with Expo)

- **This Mac:** `eas logout` (listed in the eas-cli README, checked 2026-12-07).
- **On Expo:** expo.dev → account settings → **Access tokens** / sessions; remove any you don't recognise. VERIFY.

### Apple (App Store Connect)

- The key ShipKit saved works until it's revoked. To revoke it: App Store Connect → **Users and Access** → **Integrations** → **App Store Connect API** → **Team Keys** → the key → **Revoke**. Only someone with the right role on the team (often the Account Holder) can do this. Then trash the key file (section 2). Path from Apple's App Store Connect help, checked 2026-12-06; VERIFY the button name.
- Your Apple Developer Program membership is separate. ShipKit never changes or cancels it.

## 5. Take down the test page

If you clicked "Put a test page online", a one-page site called `shipkit-test-page` is on your Cloudflare account at an address ending in `.workers.dev`. It's free, has nothing personal on it, and can stay. To remove it, pick one:

- **Ask Claude:** "Take down my ShipKit test page." (Claude will ask before deleting.)
- **Cloudflare dashboard:** **Workers & Pages** (it may be under **Compute**) → **shipkit-test-page** → **Settings** → **Delete**. VERIFY.
- **Terminal:** `npx wrangler delete --name shipkit-test-page` ("Delete your Worker and all associated Cloudflare developer platform resources", https://developers.cloudflare.com/workers/wrangler/commands/workers/, checked 2026-12-07). It works only while Cloudflare is still connected on this Mac, so run it before `wrangler logout`.

Then trash the folder `~/Projects/shipkit-test-page` (or `shipkit-test-page` inside the projects folder you chose).
