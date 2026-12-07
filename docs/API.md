# App API and renderer contract (M2)

One table of methods, defined once in `src/main/api.js`, served two ways:

- **Electron:** `ipc.js` registers a single `ipcMain.handle('shipkit:call', (event, name, args))`; `preload.cjs` exposes `window.shipkit.call(name, args)`.
- **Browser dev mode:** `devserver.js` serves `src/renderer/` and `POST /api/call` `{name, args}` on 127.0.0.1 behind a token (dev and tests only, never in a release build).

The renderer always goes through `src/renderer/api.js`: `call(name, args) → Promise<result>`, which picks whichever transport exists. A failed call rejects with `Error(message)` where `message` is plain words safe to show the person. Every method validates every argument and rejects unknown names. No method ever returns a secret value; job output is redacted before it leaves main.

## Methods

`View` = `{ state, services, verified, secrets, platform, arch, appVersion, snapshot, jobs }` — `state` is state.json, `services` the chosen checkable services, `secrets` presence flags `{NAME: true}`, `jobs` a map of `JobView` by key.

`JobView` = `{ key, state: 'running'|'done'|'failed'|'none', code, url, tail, seconds, progress, reason, waitingOn, failures }` — `code` is a one-time login code if one was printed, `url` the last https URL printed, `tail` the last ~12 redacted output lines, `progress` `{ done, total, label }` when known (tool installs), else null. `failures` counts how many times this job has failed since the app started (a job the person stopped doesn't count).

| Method | Args | Returns | Notes |
|---|---|---|---|
| `view.get` | – | `View` | Polled by the UI. |
| `state.patch` | `{ patch }` | `View` | `patchStateFromUi`; can never set `verified`. |
| `secret.set` | `{ name, value }` | `{ secrets }` | Name must be in `SECRET_NAMES`. |
| `check.run` | `{ service }` | `{ service, ok, items: [{ status: 'ok'|'bad'|'skip', text }] }` | Runs `check_setup.sh --record <service>`; `ok` only from a real pass. Services include `email` (the Resend key works) and `emaildomain` (Resend says the sending domain is verified). |
| `mac.status` | – | `{ items: { id: { state, detail } }, jobs }` | `mac_setup.sh status`. ids: clt, homebrew, git, gh, node, python, uv, jq, wrangler, watchman, cocoapods, eas, railway, xcode, shellenv, claude (as the script reports them). |
| `mac.start` | `{ action: 'clt'|'homebrew'|'tools'|'xcode'|'shellenv'|'claude' }` | `JobView` (key `mac-<action>`) | `tools` adds ios/railway from state. |
| `login.start` | `{ service: 'github'|'cloudflare'|'cloudflare-device'|'expo'|'railway', restart? }` | `JobView` (key `login-<service>`) | Token env vars stripped from the child. |
| `job.get` | `{ key }` | `JobView` | |
| `job.cancel` | `{ key }` | `JobView` | |
| `git.identity` | `{ apply? }` | `{ current: {name,email}, proposed, applied? }` | |
| `apple.pickKey` | – (devserver: `{ filename, content }`) | `{ keyId, secrets }` or `{ cancelled: true }` | Electron shows a native file picker for the `.p8`; contents never reach the renderer. |
| `apple.setIds` | `{ issuerId?, teamId?, teamType? }` | `{ issuer?, team?, View fields }` | |
| `domain.whois` | `{ domain }` | `{ raw, registrar }` | registrar ∈ GoDaddy, Squarespace, Namecheap, Porkbun, Cloudflare, Other, ''. |
| `domain.nameservers` | `{ domain }` | `{ nameservers: [..], onCloudflare }` | `dig NS`. |
| `dns.snapshot` | `{ domain }` | `{ snapshot }` | |
| `dns.compare` | `{ domain, ns }` | `{ rows, problems }` | |
| `email.domain` | – | `{ found, domain, status, records: [{ name, type, value, priority, status }] }` | Read-only: GET Resend's domain list, then that domain. Needs `RESEND_API_KEY` and a domain in `plans`. Saves `email.{domain, domainId, domainStatus, setup}` (main only; `state.patch` drops `email`); forgets a saved id Resend no longer has. |
| `email.setupDomain` | `{ confirmed: true, restart? }` (`confirmed` required and must be `true`; both booleans) | `JobView` (key `email-domain`) | Only after the renderer's confirmation screen, and only when the domain is on Cloudflare, verified, with a zone id and a saved Cloudflare API key. Registers the domain at Resend (or finds it), stops if Resend asks for any record outside the confirmed list (`resend._domainkey` TXT, `send` MX, `send` TXT), reads Cloudflare's records at each name, skips identical ones, stops before any change on a clash (different value, or a CNAME), then only POSTs the missing records. Never PUT/PATCH/DELETE. Then asks Resend to verify and polls (mock: 300 ms × 6; real: 10 s × 12); statuses saved to `email`. |
| `email.test` | `{ to }` (string, 3–254 chars, matches `EMAIL_RE`) | `{ accepted: true, from, to }` | One real send, only on the person's click. From `test@<domain>` once `emaildomain` is verified, else `onboarding@resend.dev` (Resend only delivers that to the account's own address). "Accepted" means Resend took it, not that it arrived. |
| `claude.allowChecks` | – | `{ added }` | Opt-in read-only allow rules. |
| `finish.run` | – | `JobView`-like progress then `{ connected: [..], notYet: [..], files: [..] }` via `finish.result`; or `{ offline: true }` | First a quick internet probe (one DNS lookup, 3 s; mock: `online` edge). No internet → `{ offline: true }` and nothing runs: no checks, no status or memory changes. Otherwise creates projects folder, runs all checks with `--record`, writes memory files, sets `status.memory = 'done'` and `lastCheckedAt` (main only; `state.patch` drops `lastCheckedAt`). The renderer calls it by itself once per app open when `status.memory === 'done'` (the checkup). |
| `finish.result` | – | last finish result or null | Also `previousCheckedAt` (the `lastCheckedAt` before this run, or null), `stopped` (verified before, failing now and not only waiting) and `nowWorking` (failing before, passing now); both empty when `previousCheckedAt` is null. |
| `testPage.start` | `{ restart? }` | `JobView` (key `test-page`) | Writes `<projectsDir>/shipkit-test-page/` (inside HOME only), runs `wrangler deploy` there, and only if it printed `https://shipkit-test-page.<subdomain>.workers.dev` saves `cloudflare.testPage = { url, at }`. Failure → `reason` in plain words, nothing saved. `state.patch` refuses `cloudflare.testPage`. |
| `profile.get` | – | `{ text }` | For the Cursor/Codex copy button. |
| `calendar.railwayReminder` | – | `{ path }` | Writes an `.ics` for trial day 25 and opens it. |
| `external.open` | `{ url }` | `{ opened }` | Allowlist in `src/main/external.js`, plus exactly the saved `cloudflare.testPage.url` (never the rest of workers.dev); anything else rejects. |
| `diagnostics.get` | – | `{ text }` | App version, macOS, arch, check output; redacted. |

### Mock mode (dev and tests only)

`SHIPKIT_MOCK=1 npm run devserver` (optionally `SHIPKIT_MOCK_SCENARIO=<name>`) replaces everything that would touch real accounts, installers or the network with scripted fakes that still go through the real state, secrets and profile code in a temp HOME: installs "finish" after a few seconds with progress, logins print a fake code then succeed or fail per scenario, checks pass or fail per scenario, whois/dig return canned answers. Scenarios at minimum: `happy` (everything succeeds), `fail-logins` (logins and their checks fail), `fresh-mac` (nothing installed), `waiting-apple`, `returning` (setup saved two weeks ago with everything connected and Railway on its trial; the GitHub login has since expired), `returning-offline` (the same, with no internet), `email-pending` (Resend never sees the new records: the domain stays waiting), `email-conflict` (Cloudflare already has a different TXT record at `send.<domain>`). Mock mode fakes Resend and Cloudflare through the `emailFetch` edge and refuses any other URL. `POST /api/mock` `{ scenario }` switches at runtime for tests. The devserver must refuse to start without an explicit temp `HOME` unless `--real-home` is passed.

## Renderer structure

```
src/renderer/
  index.html  styles.css
  api.js        call(name, args)
  ui.js         small DOM helpers (below)
  app.js        shell: step list, navigation + status rules, polling, resume
  copy.js       shared wording (costs, glossary terms)
  steps/<id>.js one module per step
```

Plain ES modules, no framework, no build step, no inline scripts or styles (CSP). Step ids in order: `welcome`, `plans`, `waits`, `mac`, `github`, `cloudflare`, `domain`, `email`, `railway`, `iphone`, `finish`.

### Step module

```js
export default {
  id: 'github',
  title: 'GitHub',                     // short, shown in the step list
  applies(view) { return true; },      // is this step part of this person's path?
  service: 'github',                   // check run when they press Continue; null = no check
  minutes(view) { return 5; },         // for the one time estimate
  render(ctx) { return element; },     // build the step body
  canContinue(view) { return true; },  // optional extra gate, returns true or a plain-words reason
};
```

`ctx` = `{ view, call, patch(patchObj) → Promise<View>, refresh() → Promise<View>, rerender(), goto(stepId), level }` where `level` is `'new'` (Explain everything) or `'comfortable'`. The **shell** owns the Continue / Try again / Finish this later buttons, the ✓ / amber status, scrolling and resume; steps never mark themselves done. A step's status lives in `state.status[stepId]`: `'done'` (set by the shell only after its check passes, or immediately when `service` is null and `canContinue` is true), `'pending'` (Finish this later), or unset.

Rules the shell enforces (HANDOFF §5): Continue runs the step's check; fail → stay, amber "Not working yet" listing the failing items, **Try again** and **Finish this later**. Resume lands on the first step that isn't ✓, with a "Welcome back" banner. Re-render never scrolls to top; only a step change scrolls to the step heading. Under ~860px the step list collapses to "Step 5 of 9 · GitHub ▾". Lost connection to main/devserver → persistent banner and navigation blocked.

### `ui.js` helpers (all return DOM nodes)

- `h(tag, attrs, ...children)` — element builder; `attrs.class`, `attrs.onclick`, etc.; strings become text nodes (never innerHTML with dynamic text).
- `para(text)`, `heading(text)`, `steps([nodeOrText, ...])` — numbered list that numbers continuously; pass `{ start }` to continue numbering.
- `term(word, definition)` — a word with its plain definition; shown inline for level `new`, as a tooltip otherwise.
- `callout(kind, ...children)` — `kind` ∈ `info`, `money`, `warning`, `success`, `pending`.
- `choice({ name, value, options: [{ value, label, hint, recommended }], onchange })` — big radio cards.
- `textField({ label, value, placeholder, hint, onchange })`, `secretField({ name, label, hint, present, onsaved })` — the secret field sends once via `secret.set`, then shows only "Saved ✓ / Replace".
- `button(label, onclick, { kind: 'primary'|'secondary'|'link', busy })`.
- `copyButton(text, label = 'Copy')`.
- `externalLink(label, url)` — shows "This opens in your browser. When you're done there, come back to ShipKit." before `external.open`.
- `jobPanel({ key, start, labels, onDone, bigCode })` — a Connect/Install button bound to a job: starts it, polls `job.get`, shows progress, shows a one-time code huge with "Copy code & open …" when `bigCode`, plain-words failure with Try again and "Copy diagnostics".
- `checkList(items)` — renders `[{ status, text }]` as ✓ / amber / grey rows.
- `details(summary, ...children)` — collapsed "Having trouble?" block; open by default for Terminal help when level is `new`.
