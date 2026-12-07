# Railway — servers, databases, background jobs

Only when `plans.data = railway` (a real server or a bigger database). For forms and lists, Cloudflare D1 avoids this account entirely — suggest that first.

One-liner: *"Railway runs the part of your app that isn't just a web page — a server, a database, scheduled jobs."*

## Cost — say this plainly
New accounts get a **30-day trial** with a small one-time credit and no card. **When the trial ends, services stop until they choose a plan**: Free ($0, services sleep when idle) or Hobby ($5/month, always on, includes $5 of usage). Nothing is charged automatically. Point to https://railway.com/pricing for current numbers. Never pick a plan for them. Record the start date (`state.mjs set railway.trialStarted <YYYY-MM-DD>`) so future sessions remind them; the setup window offers a calendar reminder for day 25.

## 1. Account
> Go to https://railway.com → **Sign in** → **Continue with GitHub** → approve → accept the terms. If you see a **Limited Trial** banner, follow its link to verify your account. Reply *done*.

## 2. Log the Mac in (they run it)
> In a **new Terminal window**: `railway login` → Enter to open the browser → **Authorize** → come back.

Browser hand-off fails → `railway login --browserless`.

## 3. Verify
`check_setup.sh railway` → record `railway.email`, `railway.plan` (Trial/Free/Hobby).

Don't put Railway tokens in the secrets file: `RAILWAY_TOKEN` / `RAILWAY_API_TOKEN` override the login. Tokens are only for CI.

## Optional
`railway setup agent -y` installs Railway's own Claude Code tooling (MCP + skills). Not required — Claude can drive the CLI directly. Note it in `notes` if installed.
