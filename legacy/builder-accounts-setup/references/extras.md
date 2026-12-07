# Optional extras

Only when they ask, or a project clearly needs one. Pattern: account → browser login or `set_secret.sh NAME --clipboard` → verify → add a line with `node ~/.config/ai-builder/bin/state.mjs set notes '["…"]'` (keep existing notes) → `sync_profile.sh`.

| Need | Service | Setup | Notes |
|---|---|---|---|
| Database + user logins without a server | Supabase (https://supabase.com/dashboard, Sign in with GitHub) | `brew install supabase/tap/supabase` → `supabase login` | Free tier pauses inactive projects. For simple data, Cloudflare D1 needs no new account. |
| Sending email | Resend (https://resend.com/signup) | `set_secret.sh RESEND_API_KEY --clipboard` | Sending from `@theirdomain.com` needs DNS records — use the DNS token if DNS is on Cloudflare. |
| AI features inside their apps | Anthropic API (https://console.anthropic.com) | `set_secret.sh ANTHROPIC_API_KEY --clipboard` | Separate from their Claude plan; pay-as-you-go. Set a monthly spend limit first. |
| Android / Google Play | Google Play Console (https://play.google.com/console/signup) | One-time $25, identity verification; service-account JSON for EAS Submit | Store the JSON in `~/.config/ai-builder/` with `chmod 600`. |
| Payments | Stripe (https://dashboard.stripe.com/register) | `brew install stripe/stripe-cli/stripe` → `stripe login` | Test mode while building. Live keys / real charges: always ask. |

Don't set these up "just in case" — every account is something they have to maintain.
