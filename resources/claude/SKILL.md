---
name: shipkit
description: Points Claude at the ShipKit Mac app and its health-check scripts. Use when the person says "continue my setup", "check my setup", "open ShipKit", "put a test page online" / "do the test deploy", or when a GitHub, Cloudflare, Railway, Resend, Expo or App Store Connect command fails with a login or permission error.
---

# ShipKit

ShipKit is a Mac app that set up this person's accounts and tools and wrote a "My build stack" section into `~/.claude/CLAUDE.md`. That section is the source of truth for what is connected. Anything under "Not set up yet" is not working; don't assume it is.

ShipKit keeps its files in `~/.config/ai-builder/` and its scripts in `~/.config/ai-builder/bin/` (they keep working even if the app is deleted). Never read, print or grep `~/.config/ai-builder/secrets.env`.

## "Continue my setup" / "open ShipKit"

Run `open -a ShipKit`. It opens where they left off. Tell them: "ShipKit is open in its own window. Work through it there and tell me when you're done." Don't redo the setup in chat. If `open -a ShipKit` fails, ShipKit isn't installed: point them to https://github.com/ashishnag124/shipkit#download.

## "Check my setup", or a login/permission error

1. Run `bash ~/.config/ai-builder/bin/check_setup.sh --record` (or name one service: `prereqs`, `github`, `cloudflare`, `railway`, `domain`, `email`, `emaildomain`, `apple`, `expo`, `xcode`). It prints ✅ working, ❌ needs fixing, ⚪ not chosen, and never prints secrets. `--record` updates what ShipKit and memory treat as connected.
2. Fix only what shows ❌. To reconnect an account, run `open -a ShipKit` and tell them which step to open (it has Connect buttons). Don't ask them to type login commands into Terminal.
3. After a fix, run `bash ~/.config/ai-builder/bin/sync_profile.sh --verify` to re-check and rewrite the "My build stack" section.

## "Put a test page online" / "do the test deploy"

ShipKit's last step usually does this itself. If they ask you to (often after it failed there):

1. Only if Cloudflare is under "Connected" in memory. Otherwise run the health check above first.
2. In the projects folder from memory (default `~/Projects`), use the folder `shipkit-test-page/` (create it if missing) with `public/index.html` (a one-line "It works!" page) and `wrangler.jsonc`:
   `{ "name": "shipkit-test-page", "compatibility_date": "<today, YYYY-MM-DD>", "assets": { "directory": "./public" } }`
3. Run `npx wrangler deploy` in that folder and give them the `https://shipkit-test-page.<name>.workers.dev` link it prints.
4. If wrangler says the account needs a workers.dev subdomain, give them the dashboard link wrangler printed and ask them to pick a short name there (it becomes part of every workers.dev address), then deploy again.

If they also want to test GitHub (only if it's under "Connected"): start with `gh repo create shipkit-test-page --private --add-readme --clone` inside the projects folder, add the files on a branch, `gh pr create`, and merge only as their merge policy in memory says.

The page is public to anyone with the link and has nothing personal on it. To remove it: `npx wrangler delete --name shipkit-test-page` (ask first; it's a delete).

## Don't

- Don't edit the text between `<!-- ai-builder:start -->` and `<!-- ai-builder:end -->` in `~/.claude/CLAUDE.md` by hand; ShipKit rewrites it.
- Don't change `~/.config/ai-builder/state.json` to mark something as working. Only a passing check may do that.
