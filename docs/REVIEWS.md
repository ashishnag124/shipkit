# Usability review history

Five simulated reviews were run by AI agents role-playing family members. Accounts and logins were spoofed; scripts and the setup window were run in throwaway home folders. Treat these as the backlog and the acceptance bar.

## Personas (use these for every future review round)

**Linda, 62 (low-tech).** MacBook for email, Facebook, shopping, FaceTime; iPhone. Has never opened Terminal and doesn't know what it is. Loses track of new windows/tabs. Doesn't know GitHub, domains, DNS, tokens, APIs. Has a Squarespace pottery site at lindaspottery.com with Google Workspace email (set up by her nephew years ago; she doesn't know the details). Wants a simple order-request form, "maybe an app someday". Reads every word literally, worries about breaking her email or being charged, gives up if she feels stupid.

**Raj, 35 (low-tech, impatient).** Restaurant manager; lives on his iPhone; MacBook for spreadsheets, Google Docs, Netflix. Never used Terminal, no GitHub account, doesn't know repo/DNS/API key. Bought rajeats.com on GoDaddy two years ago, never used it. Wants an iPhone loyalty/punch-card app for his restaurant's regulars on the App Store plus a simple website. Skims, clicks the big button, skips explanations, hates long pages and surprises; will pay if clearly needed.

(Round 1 used more tech-savvy versions of both; rounds 2+ use the versions above — the real use case.)

## Scores so far

| Round | What was tested | Linda | Raj |
|---|---|---|---|
| 1 | Chat-only skill v1 (tech-savvy personas) | 5/10 | 6/10 |
| 2 | Skill v2 + local browser setup window (low-tech personas) | Usability 4 · Simplicity 6 · Overall 5 | Usability 5 · Simplicity 6 · Overall 5 |
| 3 | ShipKit app UI in mock mode, first build (2026-12-06) | Usability 6 · Simplicity 6 · Overall 6 | Usability 5 · Simplicity 5 · Overall 5 |
| 4 | ShipKit app UI in mock mode, after round 3 fixes (2026-12-06) | Usability 7 · Simplicity 7 · Overall 7 | Usability 7 · Simplicity 7 · Overall 7 |
| 5 | ShipKit app UI in mock mode, after round 4 polish pass (2026-12-06) | Usability 8 · Simplicity 8 · Overall 8 | Usability 7 · Simplicity 7 · Overall 7 |

**Target: both personas ≥ 7/10 on Usability, Simplicity and Overall.** Reached in round 4 and held in round 5, in mock mode only (every account, install and login spoofed). Real sign-up pages, real logins and real installers have not been reviewed.

## Round 2 findings (setup window) — open unless marked fixed in code

Shared (confirmed in code):
1. **Green ticks lie.** "Done — next" marked steps ✓ without running the check. Both ended with all steps green while logins had failed. → Partially addressed in round-3 code: `check_setup.sh --record` + `state.verified`; the UI still needs "Done" to run the check and show amber "Not working yet — Try again / Finish later".
2. **Memory written with false facts.** Save wrote "these are already connected" regardless. → Round-3 `renderProfile` now only calls verified services "connected" and lists the rest under "Not set up yet"; `sync_profile.sh --verify` runs checks first. UI must use it.
3. **False "RESUME" on a fresh Mac** (install.sh created state.json). → Fixed in round-3 scripts.
4. **Hardest step first:** Homebrew/Node in Terminal before the window existed. → Moot in the Electron app (bundles Node); the app must install the toolkit via GUI-only flows (see HANDOFF).
5. **Tools check didn't list gh/eas/railway**, so users skipped the install line. → Round-3 `check_setup.sh prereqs` covers the whole toolkit via `mac_setup.sh status`.

Linda-specific:
6. **Reloading the page locked her out** ("link expired… go back to Terminal"). → Moot in Electron; for browser dev-mode, token cookie added.
7. **Every radio click / check scrolled the page to the top**; new questions and check results appeared off-screen.
8. **Helper stopped → silent "Failed to fetch"**, Next kept going without saving. Needs a persistent "lost connection" banner and blocked navigation.
9. **Cloudflare signup may prompt her to add a website**; adding lindaspottery.com would trigger "change your nameservers" emails and risk her email. Needs a bold warning: "If Cloudflare asks you to add a website, click Skip."
10. **GitHub login juggled three windows** (code in Terminal, typed into a browser tab she might not notice). → Round-3 server runs `gh auth login --web` as a job and the UI should show the code large with "Copy code & open GitHub".
11. `npx wrangler login` "Ok to proceed?" and a long permissions page alarmed her — add "It lists many permissions — this is normal. Click Allow."
12. Git identity: red ✕ "git identity not set" after a successful login; the suggested `…@users.noreply.github.com` email worried her. → Auto-apply when empty; add "This does not change your lindaspottery.com email."
13. Domain "Don't touch it" path: intro promised project.lindaspottery.com, then said it won't happen; 15-min estimate with nothing to do; "Skip" dropped her "don't touch" note from memory.
14. Finish: final check ran before save so it said "not written yet"; raw file paths shown; "Claude app: paste the Defaults section" with nothing to paste; the Copy button on "Setup's done — do the test deploy" invited pasting into Terminal instead of Claude.
15. "Explain everything" choice changed nothing; time estimates disagreed (welcome "1–2 hours" vs header "~39 min").
16. "Where did you buy it?" had no "Not sure" option. → Add whois lookup ("Find out for me").

Raj-specific:
17. **Resume landed on "Save & finish"** instead of the iPhone step he'd skipped while waiting for Apple (skipped counted as handled).
18. **Domain page too long and out of order:** step numbering restarted (1-2, 1-2-3, 1-4); nameserver boxes shown on a path that doesn't use them; GoDaddy "parking records" jargon; DNSSEC step referenced "the same DNS page" before describing it; DNS-token section shown before the domain was active on Cloudflare (rajeats.com not in Cloudflare's token zone list → stuck → clicked Done → never returned). Split into "Part 1 now" and "Part 2 after Cloudflare emails you". GoDaddy now calls it **Domain Portfolio**, shows a warning to click Continue, and may email a verification code.
19. **Narrow window (<860px)**: sidebar stacks on top; each Next jumps back to the top so content starts below the fold. Collapse nav into a one-line "Step 5 of 9 ▾" bar.
20. Plans page ~2,500px tall with 7 questions ("homework"). Progressive reveal; tuck merge policy and "other AI tools" under "More options".
21. **Business ownership never asked.** Enrolling as Individual puts Raj's name as the App Store seller for a restaurant he doesn't own. Ask "Who will the app belong to?" (me / my own business / a company — needs D-U-N-S & organization enrollment / someone else's business — they should enroll).
22. Apple enrollment tick was optional; skimmed past; 48-hour wait surprised him later.
23. Terminal help repeated on every step = noise for skimmers.
24. Cost table showed "Expo (if chosen)" even though he chose Expo.

What worked (keep): plain warm tone; jargon defined; live cost table and money callouts; Copy buttons; Apple started early; secrets saved in-window, never in chat; .p8 file picker; "Don't touch it (recommended)" default for live domains; sidebar progress; clear hand-back to Claude at the end.

## Round 1 findings (chat-only skill) — mostly fixed in v2/v3 code, keep as regression checks

- Secrets via TextEdit: a pasted token with a leading space made the sourced file print the token into Claude's transcript and still report "No problems found". → Fixed: `set_secret.sh` cleans/validates; `check_setup.sh` parses `KEY=value` without executing.
- Expo: accounts created via "Sign in with GitHub" have no password → use `eas login --browser`. First `eas build -p ios` must be interactive (Apple ID + 2FA) to create certificates; EAS env vars are `EXPO_ASC_API_KEY_PATH`, `EXPO_ASC_KEY_ID`, `EXPO_ASC_ISSUER_ID`, `EXPO_APPLE_TEAM_ID`, `EXPO_APPLE_TEAM_TYPE`.
- DNSSEC must be turned off at the registrar before switching nameservers, or the domain stops resolving.
- Cloudflare quick-scan may miss Google DKIM (`google._domainkey`); live-email domains must be snapshotted and compared before switching (implemented: `state.mjs dns-snapshot` / `dns-compare`, which queries the assigned Cloudflare nameserver directly).
- Workers custom domains require the zone on Cloudflare; "keep DNS at registrar" means projects use `*.workers.dev` or a CNAME-capable host (Railway).
- Railway: when the 30-day trial ends, services STOP until the user picks Free ($0, sleeps when idle) or Hobby ($5/mo). Not automatic. Offer a calendar reminder.
- `gh auth status` exits 1 if *any* stored account is broken → use `gh auth status --active`.
- Leftover `GH_TOKEN`/`GITHUB_TOKEN`/`CLOUDFLARE_API_TOKEN`/`RAILWAY_TOKEN` in shell files override browser logins → detect (names only) and offer to comment out.
- Empty repo smoke test fails (`gh pr create` has no base) → `gh repo create … --add-readme`.
- Long waits (Apple enrollment, nameserver change) must start first.

## Round 3 findings (ShipKit app, mock mode, 2026-12-06)

Both reviewers walked the whole flow at 1280 and 760 px on `fresh-mac`, then `fail-logins`, with reloads; Raj also `waiting-apple`. Reviewers were told the honest-status rules are deliberate. Neither would finish alone yet: Linda finishes a clean run but stalls on any login hiccup; Raj calls his boss at the Apple steps and a technical friend at the domain token.

Shared:
R3-1. **The big button leads to a dead end.** On Mac setup, GitHub and Cloudflare the prominent button is "Check it & continue", not Install/Connect; pressing it first gives amber rows and "Fix what's listed above" with nothing actionable. (major)
R3-2. **Login failure is unexplained.** "GitHub didn't connect" with a "…" icon, the reason only as raw output under "What the computer said"; two "Try again" buttons that do different things. (major)
R3-3. **Terminal help is open by default in Explain mode** on every account step, contradicting "You shouldn't need it". Cloudflare's two fallbacks run together. (major)
R3-4. **Finish screen:** no reason on "Not working yet" rows; "do the test deploy" shown while services fail; two primary buttons; stale "Click Check everything and save first"; sidebar can keep ✓ for a service the final check failed. (major)
R3-5. "Do you have an account?" answers are lost on reload; banner says "waiting for GitHub" when it was simply deferred. (minor)
R3-6. Glossary wording differs between screens; the browser note is injected mid-sentence; the one-time code can appear below the fold without scrolling. (minor/major for Linda)

Linda:
R3-7. **"Registered at GoDaddy"** after "Not sure" alarms her (she only knows Squarespace); the registrar sentence defines the word with itself. (major)
R3-8. GitHub sign-up steps may not match today's screens (emailed code, puzzle, plan question, two-factor choices). (major)
R3-9. "✓ Your domain" under **Connected** sounds like ShipKit touched her domain. Cost table "You already pay for this" worries her. Cloudflare warning is red and says "if you chose Don't touch it" though she did. (major/minor)
R3-10. Mac setup: Claude Code row active out of order; "Terminal settings" row; no warning about the "Get Xcode" button in Apple's pop-up; progress line ahead of the chips. Time estimate did not update on Welcome. Empty grey band under the step bar at 760. (minor)

Raj:
R3-11. **iPhone step ignores "someone else's business"** (blocker): asks if Apple approved *him*, says "You enrolled as yourself… Individual", tells him to click Request Access (owner only); no D-U-N-S warning; ~3,300 px tall with 12 steps.
R3-12. **Mac setup needs four buttons in sequence**; "Finish this later" there is a trap. (major)
R3-13. **Domain:** "Waiting for Cloudflare" panel and "Press Finish this later below" before he has done anything; failure list includes Part 2 items while Part 2 is hidden; ShipKit's and Cloudflare's "Check nameservers now" clash; Zone ID / token template is jargon; "wait a few hours" after DNSSEC. (major)
R3-14. Welcome: glossary fills the first screen; "I'm comfortable — I've used Terminal before" steers a skimmer into the noisier mode; name error far from the field. Time estimate jumps without explanation; cost table says Apple will ask *him* for a card. (major/minor)

Keep (both): one question at a time with Change links; the huge code with "Copy code & open GitHub" and auto-detection; auto-applied git identity wording; "Don't touch it (Recommended)" and its confirmation; continuous GoDaddy steps; self-unlocking Mac checklist with live progress; amber dots and Finish this later; Connected / Not working yet split; narrow one-line step bar; resume into the deferred iPhone step; tokens shown only as "Saved ✓".

## Round 4 findings (after round 3 fixes, mock mode, 2026-12-06) — open

Both at 7/7/7. Linda finishes a clean run alone; Raj most likely finishes apart from the unavoidable wait on the owner and Apple. Where they would still call someone, and bugs found:

Linda:
R4-1. **GitHub two-factor** (major): if GitHub leads with an authenticator-app QR code she has no way forward; say what to choose instead, or to finish later and ask someone.
R4-2. **Second login failure** (major): identical message; never says nothing on her Mac, website or email was changed, nor offers "Finish this later and send Copy diagnostics to a helper".
R4-3. **Cloudflare** (major): "Option A: connect with a code instead" visible before she has tried anything (no Option B); two failures stack two identical amber boxes.
R4-4. **Finish** (major): "Open the Claude app and click Code" without checking the app is installed or saying which plan is needed; the cost table says "Your current plan — nothing extra" though Claude Code needs a paid plan. Optional allow-rules section sits after "Close ShipKit".
R4-5. Don't-touch domain button says "Check it & continue" (sounds like ShipKit will poke her domain). "Finish this later" moves on silently. "Set up your Mac: working" reads oddly for done. The "Waiting for you: click Install" box may linger during Apple's long download. The browser note appears only after the link is clicked. (minor)

Raj:
R4-6. **Stale "One more thing" box** stays after the question is answered on What you'll build and Start the long waits. (major)
R4-7. **Domain false wait** (major): pressing "Check if it's switched" before touching GoDaddy says "Waiting for Cloudflare", so he waits for nothing. When the registrar's own nameservers are still there, say so and point at the GoDaddy steps. Step 6 packs seven actions into one paragraph.
R4-8. **iPhone** (major): Team ID field saves only on blur/Enter, no button; when the Apple side isn't ready the screen shows "✓ You're on the owner's Apple team" above "the owner hasn't added you yet", with an empty amber box. D-U-N-S time and the owner message differ between the waits step and the iPhone step.
R4-9. Time estimate ("1 hour 25 minutes of clicking") repeated on every screen and at odds with a multi-week wait. Owner steps shown twice on the waits step. GitHub sign-up then Connect is two browser trips. (minor)

Bugs (both): "Save & finish" gets ✓ in the sidebar while services are failing; "Finishing touches" shows ready (and jargon) before anything is installed; empty-token error mentions "--clipboard"; final screen lists "Zone ID: not saved yet — get it in the Domain step" though that step no longer shows a Zone ID; resume banner says "you chose to finish GitHub later" when a later check failed it; a connected header can sit above "not connected" after a login expires; a details block collapses on re-render; step heading slightly cut off after Continue.

## Round 5 findings (after round 4 polish pass, mock mode, 2026-12-06) — fixed in code, not yet re-reviewed

All items below were addressed on 2026-12-06 except R5-3 (accepted limit) and the 15-step length of the GoDaddy part. A round 6 review has not been run.

Linda 8/8/8, Raj 7/7/7. Linda finished the clean run alone and recovered from a GitHub login failure using only what was on screen. Raj finishes every step he can do himself; the Apple-side status contradictions keep him at 7.

Linda:
R5-1. **Lost browser tab** (major): while ShipKit waits for her to approve in the browser there is no "open the page again" link.
R5-2. **Final hand-off to the Claude app** (major): no plan name or price, no install steps, and "do the test deploy" is jargon. Mac setup shows "Claude Code ✓ ready", then the finish screen says the Claude app isn't on this Mac.
R5-3. **GitHub sign-up with only an authenticator-app QR code**: she would still call someone; ShipKit now tells her to finish later and ask for help with that one screen. (accepted limit unless a better path is found)
R5-4. No Close button or "safe to close" line on the finish screen when something failed. Wording: D1, ⌘V, password manager. (minor)

Raj:
R5-5. **Owner wait shown as broken** (major, bug): after "Not yet" on the iPhone step ("Waiting for the owner"), the final screen lists the App Store Connect key under "Not working yet" with a green "Fix this". It belongs under "Waiting on someone else", with no time estimate left.
R5-6. **Unchecked ✓** (major, bug): answering "Yes, I accepted their invitation" shows "✓ You're on the owner's Apple team" before any check; the real check only runs after Team ID, Issuer ID and key file. Nothing says that being asked to enroll or pay $99, or not finding Membership details, means "not added yet".
R5-7. **Xcode on the iPhone step** (major, bug): empty amber "Not working yet:" box with the reason outside it, worded "click Open Xcode in the App Store in the iPhone step" while he is in that step and the download is already running.
R5-8. **Waits step** (minor): the filled green button is "I've started it"; the real action "Open Xcode in the App Store" is only outlined, so a skimmer never starts the download.
R5-9. Domain: "it can take up to an hour" still follows "do the GoDaddy steps now"; Part 1 is 15 numbered steps. Issuer ID placeholder looks pre-filled. No line for GitHub landing on its home page after sign-up. Copy diagnostics is two hops from the failure box. (minor)

Bugs (both): "Saved for later" banner stays on later steps and the final screen; time estimate goes up and down (55 min, 1 hour, 30, 45) and still shows when nothing is left; "GitHub is connected" shown two or three times; install progress count ("1 of 11", "10 of 14") disagrees with the rows and ticked chips; "Still not working?" line lost after reload; mock data shows Linda's email and Expo login in Raj's run (fixture only).

Keep (both): errors at the field; one question at a time; "$99 a year, paid by the business owner — not you"; ready-to-send owner message; one "Install everything" button with "What you'll see"; sign-up and connect in one trip; "Nothing on your Mac, your website or your email was changed."; DNSSEC first in the GoDaddy steps; resume into the deferred iPhone step; Connected / Waiting / Not working split.
