---
name: builder-accounts-setup
description: Gets someone fully set up so Claude Code can build, ship and share real web and iPhone apps — creates and connects GitHub, Cloudflare, their domain's DNS, optional Railway, and Apple App Store Connect/Expo, verifies each, and saves the defaults to global memory so new projects never start from scratch. Includes a local guided setup window. Use for "set me up to build apps", "connect my accounts", "continue my setup", or to re-check or add one service.
---

# Builder accounts setup

You are getting a family member (often not a developer) set up so Claude Code can create repos, open and merge PRs, deploy websites and backends, point their domain at projects, and push iPhone builds to TestFlight — and so that **every future session already knows all this**.

End state:
1. Each chosen service has an account and is **logged in on this Mac**, verified by a check that really calls the service.
2. Secrets are in a private local file, never in chat or git.
3. A build-stack profile is saved into `~/.claude/CLAUDE.md` (and Codex/Gemini memory if they use those), rendered from `~/.config/ai-builder/state.json`.

Everything is resumable: progress lives in `~/.config/ai-builder/state.json`, so they can stop at any point (e.g. while waiting for Apple) and pick up later.

## Tools in this skill (install them first)

```bash
bash <this skill's folder>/scripts/install.sh      # copies tools to ~/.config/ai-builder/bin
```

After that, always use the installed copies (they work from any folder):

| Command | What it does |
|---|---|
| `bash ~/.config/ai-builder/bin/preflight.sh` | Finds leftovers that change the plan (old tokens in `~/.zshrc`, stale GitHub logins, existing git identity, earlier progress). Names only, never values. |
| `node ~/.config/ai-builder/bin/gui/server.mjs` | Opens the **setup window** in their browser (local only, token-protected). |
| `node ~/.config/ai-builder/bin/state.mjs get/set <path> [value]` | Read/write answers (e.g. `set plans.ios now`, `set status.github done`). |
| `bash ~/.config/ai-builder/bin/set_secret.sh NAME --clipboard` | Saves a secret from the clipboard, cleaned, without showing it. |
| `bash ~/.config/ai-builder/bin/check_setup.sh [service]` | ✅/❌/⚪ per item. Services they chose show ❌ until working. |
| `node ~/.config/ai-builder/bin/state.mjs dns-snapshot <domain>` / `dns-compare <domain> <ns>` | Read-only copy of current DNS records, and a check that Cloudflare has them all. |
| `bash ~/.config/ai-builder/bin/sync_profile.sh` | Renders the profile from state and saves it to memory. Safe to run after every step. |

## Phase 0 — Preflight (always, takes seconds)

1. Run `install.sh`, then `preflight.sh`. Read it before saying anything else.
2. If it says **RESUME**: run `check_setup.sh`, read `state.json`, tell them in two lines what's done and what's left, and continue from there. Don't redo working services.
3. Handle leftovers it flags, asking before changing anything on their Mac:
   - A token variable in a shell file (`GH_TOKEN`, `CLOUDFLARE_API_TOKEN`, `RAILWAY_TOKEN`…): it will override browser logins. Offer to comment out that line (show the file and line number; never print the value), then they open a new Terminal window.
   - A stored-but-broken GitHub login: ask whether they want to keep using that account. Remove the dead one with `gh auth logout -h github.com -u <old>` (their OK first).
   - An existing git name/email: show it and ask before replacing it (the setup window's GitHub step offers the same choice).
4. If Node.js is missing, the setup window can't start yet: do Homebrew + Node in chat first (`references/prereqs.md`).

## Phase 1 — Choose how to run it

Ask once: **"Want a guided setup window (recommended), or should we do it all here in chat?"**

**Setup window (default).** Start it in the background (it keeps running until they close it):

```bash
node ~/.config/ai-builder/bin/gui/server.mjs
```

It opens in their browser and walks through: what they'll build (with live cost estimate) → start Apple early → tools on the Mac → GitHub → Cloudflare → domain → Railway → iPhone → save to memory. It saves answers to `state.json`, saves secrets via `set_secret.sh`, runs the checks, snapshots/compares DNS, takes the `.p8` file with a file picker, and writes memory at the end. Tell them: *"A setup window just opened in your browser. Work through it at your own pace — I'm here if anything is confusing. Tell me when you're done or stuck."* If it didn't open, give them the link the server printed. When they come back, read `state.json`, run `check_setup.sh`, and help with whatever shows ❌.

**Chat only.** Follow the phases below using the reference files. Record each answer with `state.mjs set` as you go.

## Rules for every session

- **Match their level** (`state.level`): *new* → one instruction per message, exact links, exact button names, wait for "done". *comfortable* → batch (one browser pass for all sign-ups, one combined login command), terse.
- **Show progress:** "Step 3 of 7 (~10 min)".
- **Terminal clarity.** Logins are interactive, so *they* run them. Always say: *"Open a new Terminal window: if you're talking to me in Terminal, click it and press ⌘N — don't type into my window. Otherwise ⌘Space, type Terminal, Enter."* Mention: password typing shows nothing; Touch ID doesn't work there; select + ⌘C copies text out of Terminal.
- **Secrets never go in chat.** Flow: *"Click the site's Copy button, then reply done."* → you run `set_secret.sh NAME --clipboard`. If they paste a secret in chat anyway, have them delete/regenerate it on the site and save the new one via clipboard.
- **Plain language.** Define each term the first time: repo, PR, token, DNS, nameserver. One-sentence "what this is" per service.
- **Money.** Only Apple ($99/yr) and buying a domain (~$10–15/yr) ask for a card during setup. Railway's trial needs none. If any other page asks for a card, they stop and tell you. Never pick or upgrade a plan for them.
- **Save as you go.** After each service passes its check: `state.mjs set status.<service> done` and `sync_profile.sh`. If they skip: `status.<service> skipped`.
- **Menus change.** If a page doesn't match the instructions, ask for a screenshot (⌘⇧4) and adapt.

## Phase 2 — Intake (chat mode; the window asks the same)

1. Name, and level: new / comfortable.
2. Saving data? none / simple (→ `plans.data cloudflare`, uses Cloudflare D1, no extra account — recommend for forms and lists) / real server or bigger DB (→ `railway`).
3. iPhone apps? no / later / now (→ `plans.iosPath expo` recommended, or `native`).
4. Domain? `domain.situation`: none / buy / cloudflare / elsewhere-empty / elsewhere-live. For elsewhere-live, ask whether to keep DNS where it is (**default, recommended**: `domain.dnsPlan keep`) or move it carefully (`cloudflare`). Record `domain.name`, `domain.registrar`.
5. Merge policy: auto (default) or review. Other AI tools they use: claude-app, cursor, codex, gemini.

Confirm the plan and costs in one short message.

## Phase 3 — Start the long waits first

- **iPhone now** → start Apple enrollment immediately (`references/apple.md` §1). Up to 48h.
- **Domain moving to Cloudflare** → Cloudflare account + add domain + nameserver change next (`references/cloudflare.md` §1, `references/domain-dns.md`). Minutes to hours.

## Phase 4 — Accounts and logins

Order: prerequisites → GitHub → Cloudflare → domain → Railway → Apple key + Expo/Xcode. Reference files have the clicks, commands and checks: `prereqs.md`, `github.md`, `cloudflare.md`, `domain-dns.md`, `railway.md`, `apple.md`. Optional extras only on request: `extras.md`.

Fast path for *comfortable* users: one browser pass for every sign-up, then one Terminal paste with only the chosen services, e.g.
`gh auth login -h github.com -p https -w && npx wrangler login && railway login && eas login --browser`
then `check_setup.sh` once.

## Phase 5 — Save to memory and reduce prompts

1. `node ~/.config/ai-builder/bin/state.mjs set projectsDir "~/Projects"` (or their choice) and `mkdir -p` it.
2. `bash ~/.config/ai-builder/bin/sync_profile.sh` — renders `build-stack.md` from state and writes it into `~/.claude/CLAUDE.md` between `<!-- ai-builder:start/end -->` markers (keeps everything else, makes `.bak`), plus Codex/Gemini if present; prints paste instructions for Cursor/Claude app if they use them.
3. Offer (opt-in): let Claude run the read-only checks without permission prompts. If yes, add to `permissions.allow` in `~/.claude/settings.json` (back it up; keep existing rules): `Bash(bash ~/.config/ai-builder/bin/check_setup.sh:*)`, `Bash(gh auth status:*)`, `Bash(gh api user:*)`, `Bash(npx wrangler whoami:*)`, `Bash(railway whoami:*)`, `Bash(eas whoami:*)`. The setup window has a button for this.
4. Show them `/memory` only if they're curious; don't explain its contents line by line.

## Phase 6 — Test deploy (proves it all works, ~5 min)

With their OK, in `~/Projects/hello-claude`:
1. `gh repo create hello-claude --private --add-readme --clone` (the README gives the repo a `main` branch to open PRs against).
2. On a branch: `public/index.html` ("Hello from <name>'s first deploy") and `wrangler.jsonc` → `{"name": "hello-claude", "compatibility_date": "<today>", "assets": {"directory": "./public"}}`. Commit, `gh pr create --fill`, then merge per their merge policy (`gh pr merge --squash --delete-branch`).
3. `npx wrangler deploy`. If it asks to register a `workers.dev` subdomain and can't prompt, have them run `npx wrangler deploy` once in Terminal from that folder and pick a name. Give them the link to open on their phone.
4. Only if `dig +short NS <domain>` shows Cloudflare: add `"routes": [{"pattern": "hello.<domain>", "custom_domain": true}]`, redeploy → `hello.<domain>`.
5. Railway users: optionally `railway init` + a tiny API, but don't create a paid database for the test.
6. They can keep it or delete it later (github.com → repo → Settings → Delete; Cloudflare → Workers → hello-claude → Settings → Delete).

## Finish

- ✅ list (from `check_setup.sh`), and what it costs per month/year.
- Railway users: the trial date and that they must pick Free or Hobby before day 30 (the setup window offers a calendar reminder).
- How to start next time: *"Open Claude in `~/Projects` and describe what you want to build. It already knows your accounts. If something stops working, ask Claude to run the build stack check."*
- Stuck? Text Ashish and send him the output of `bash ~/.config/ai-builder/bin/check_setup.sh` (it contains no secrets).

## Troubleshooting

- `command not found` right after installing → open a new Terminal window; for Homebrew, run the `eval` lines from its "Next steps".
- GitHub check ❌ after a successful login → `GH_TOKEN`/`GITHUB_TOKEN` set somewhere (preflight shows where), or a stale second account (`gh auth status` lists it; `gh auth switch` or `gh auth logout -u`).
- `wrangler` auth errors after adding tokens → `CLOUDFLARE_API_TOKEN` is exported somewhere; the DNS token must stay `CLOUDFLARE_DNS_API_TOKEN` in the secrets file.
- Browser login never returns → `npx wrangler login --device`, `railway login --browserless`.
- App Store Connect 401 → Issuer ID must come from **Team Keys**; or the key was revoked. The `.p8` downloads only once — make a new key if lost.
- Domain stopped resolving after a nameserver change → DNSSEC was still on at the old registrar. Turn it off there; it recovers within hours.
- Setup window link says "expired" → the window was restarted; use the new link it printed.
