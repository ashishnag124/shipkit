# Cloudflare — hosts websites, runs the domain's DNS

One-liner: *"Cloudflare puts your websites on the internet for free and is the best place to manage your domain name."*

Default to **Workers with static assets** (`npx wrangler deploy`) for new projects — Cloudflare now points new projects there rather than Pages. For apps that just need to save simple data (`plans.data = cloudflare`), use **D1** (`npx wrangler d1 create <name>`) — no extra account.

## 1. Account

> Go to https://dash.cloudflare.com/sign-up, sign up with your email, verify it. Skip/close any onboarding questions. Stay on the **Free** plan — if a page asks for a card, stop. Reply *done*.

## 2. Log the Mac in (they run it)

> In a **new Terminal window** paste:
> ```
> npx wrangler login
> ```
> If it asks *"Ok to proceed?"* type **y**. A browser tab opens — click **Allow**, then come back. Reply *done*.

If the browser page hangs: Control+C, then `npx wrangler login --device` (prints a code and the link https://dash.cloudflare.com/oauth2/device).

## 3. Verify

`bash ~/.config/ai-builder/bin/check_setup.sh cloudflare` → record the email: `state.mjs set cloudflare.email <email>`. Optional: Account ID from `npx wrangler whoami` → `cloudflare.accountId`.

Never export `CLOUDFLARE_API_TOKEN` — it overrides this login. The DNS token (domain step) is stored as `CLOUDFLARE_DNS_API_TOKEN`.

## 4. DNS API token (only when the domain is active on Cloudflare)

> 1. Go to https://dash.cloudflare.com/profile/api-tokens → **Create Token**.
> 2. Next to **Edit zone DNS**, click **Use template**.
> 3. **Zone Resources**: keep "Include → Specific zone", pick your domain. (Not listed? The domain isn't active on Cloudflare yet.)
> 4. **Continue to summary** → **Create Token** → click **Copy**. Reply *done* (don't paste it here).

Then you: `bash ~/.config/ai-builder/bin/set_secret.sh CLOUDFLARE_DNS_API_TOKEN --clipboard` → `check_setup.sh domain` shows "DNS token: active".

Zone ID (not secret): domain → Overview → right column → Zone ID → `state.mjs set domain.zoneId <id>`.
