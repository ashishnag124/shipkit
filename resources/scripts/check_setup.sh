#!/usr/bin/env bash
# Health check for the AI builder stack. One line per item:
#   ✅ working   ❌ needs fixing (something you chose, or broken)   ⚪ not set up (you didn't choose it)
# Each service's lines follow a "== <service>" heading.
# Never prints tokens or secret values.
#
# Usage: bash check_setup.sh [--record] [all|prereqs|github|cloudflare|railway|domain|apple|expo|xcode|email|emaildomain|memory ...]
#   --record  save pass/fail per service to state.json ("verified"), which decides what
#             Claude's memory calls "connected".
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CFG="$HOME/.config/ai-builder"
SECRETS="$CFG/secrets.env"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
FAILS=0; OKS=0

ok()   { printf '✅ %s\n' "$*"; OKS=$((OKS+1)); }
bad()  { printf '❌ %s\n' "$*"; FAILS=$((FAILS+1)); }
skip() { printf '⚪ %s\n' "$*"; }
has()  { command -v "$1" >/dev/null 2>&1; }

# Load secrets by parsing NAME=value lines — the file is never executed.
if [[ -f "$SECRETS" ]]; then
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" =~ ^([A-Z][A-Z0-9_]*)=(.*)$ ]]; then
      n="${BASH_REMATCH[1]}"; v="${BASH_REMATCH[2]}"
      v="${v#\'}"; v="${v%\'}"; v="${v#\"}"; v="${v%\"}"
      v="${v/#\$HOME/$HOME}"
      v="${v#"${v%%[![:space:]]*}"}"; v="${v%"${v##*[![:space:]]}"}"
      export "$n=$v"
    fi
  done < "$SECRETS"
fi

# Run (not just find) node: a broken or missing node must not pass silently.
HAVE_NODE=0; node -e '' >/dev/null 2>&1 && HAVE_NODE=1
state_get() { (( HAVE_NODE )) && node "$HERE/state.mjs" get "$1" 2>/dev/null; }
if (( HAVE_NODE )); then
  CHOSEN=" $(node "$HERE/state.mjs" services 2>/dev/null || echo "prereqs github cloudflare") "
else
  echo "Node.js not found: can't read your choices, so checking only prereqs, github and cloudflare as required." >&2
  CHOSEN=" prereqs github cloudflare "
fi
EXPLICIT=" "
required() { [[ "$CHOSEN$EXPLICIT" == *" $1 "* ]]; }
missing() { local svc="$1"; shift; if required "$svc"; then bad "$*"; else skip "$*"; fi; }

file_mode() {
  if [[ "$(uname)" == "Darwin" ]]; then stat -f '%Lp' "$1" 2>/dev/null; else stat -c '%a' "$1" 2>/dev/null; fi
}

check_prereqs() {
  local ios=0 rw=0
  [[ "$(state_get plans.ios)" == "now" ]] && ios=1
  [[ "$(state_get plans.data)" == "railway" ]] && rw=1
  local st; st="$(bash "$HERE/mac_setup.sh" status 2>/dev/null)"
  get() { awk -v k="$1" '$1==k{print $2; exit}' <<<"$st"; }
  want() { # id label needed(1/0)
    local s; s="$(get "$1")"
    if [[ "$s" == ok ]]; then ok "$2"
    elif [[ "$3" == 1 ]]; then bad "$2: not installed yet — install it in Set up your Mac"
    else skip "$2 (not needed for your choices)"; fi
  }
  if [[ "$(uname)" == "Darwin" ]]; then
    want clt "Apple developer tools (git, compilers)" 1
    if [[ "$(get homebrew)" == ok ]]; then ok "Homebrew"; else bad "Homebrew: not installed yet — install it in Set up your Mac"; fi
  fi
  want gh "GitHub tool (gh)" 1
  if [[ "$(get node)" == ok ]]; then ok "Node.js"; else bad "Node.js 20+: not installed yet — install it in Set up your Mac"; fi
  if [[ "$(get python3)" == ok ]]; then ok "Python 3"; else bad "Python 3 (current version): not installed yet — install it in Set up your Mac"; fi
  want uv "Python package tool (uv)" 1
  want jq "jq" 1
  want wrangler "Cloudflare tool (wrangler)" 1
  want watchman "watchman (for iPhone app development)" "$ios"
  want pod "CocoaPods (for iPhone app development)" "$ios"
  want eas "Expo tool (eas)" "$( [[ $ios == 1 && "$(state_get plans.iosPath)" != native ]] && echo 1 || echo 0)"
  want railway "Railway tool" "$rw"
}

check_github() {
  for v in GH_TOKEN GITHUB_TOKEN; do
    if [[ -n "${!v:-}" ]]; then bad "A saved GitHub token ($v) is set on this Mac and overrides your GitHub login — ask whoever set up this Mac to remove it from ~/.zshrc, then restart ShipKit"; fi
  done
  if ! has gh; then missing github "GitHub tool not installed yet — install it in Set up your Mac"; return; fi
  if gh auth status --active -h github.com >/dev/null 2>&1; then
    local login; login="$(gh api user --jq .login 2>/dev/null)" || login="?"
    ok "GitHub: logged in as $login"
  else
    missing github "GitHub: not connected yet — click Connect GitHub"
    return
  fi
  local email; email="$(git config --global user.email 2>/dev/null || true)"
  if [[ -z "$email" ]]; then bad "Name and email for your work not set yet — click Set it now in the GitHub step"
  else ok "Your work is labelled: $(git config --global user.name) <$email>"; fi
}

check_cloudflare() {
  if [[ -n "${CLOUDFLARE_API_TOKEN:-}" ]]; then
    bad "A saved Cloudflare token (CLOUDFLARE_API_TOKEN) is set on this Mac and overrides your Cloudflare login — ask whoever set up this Mac to remove it from ~/.zshrc, then restart ShipKit"
  fi
  local W=(npx --yes wrangler); has wrangler && W=(wrangler)
  if ! has wrangler && ! has npx; then missing cloudflare "Cloudflare: needs the developer tools first — install them in Set up your Mac"; return; fi
  local out; out="$("${W[@]}" whoami 2>&1 || true)"
  if grep -qi "you are logged in" <<<"$out"; then
    local email; email="$(grep -oE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' <<<"$out" | head -1)"
    ok "Cloudflare: logged in${email:+ as $email}"
  elif grep -qi "not authenticated\|not logged in" <<<"$out"; then
    missing cloudflare "Cloudflare: not connected yet — click Connect Cloudflare"
  else
    bad "Cloudflare: couldn't check the login right now — check your internet connection, then click Check again"
  fi
}

check_domain() {
  local domain plan situation
  domain="$(state_get domain.name)"; situation="$(state_get domain.situation)"; plan="$(state_get domain.dnsPlan)"
  if [[ -z "$situation" || "$situation" == "none" ]]; then missing domain "Domain: not set up yet — choose what to do in the Domain step"; return; fi
  if [[ -z "$domain" ]]; then bad "Domain: name not entered yet — type it in the Domain step"; return; fi
  local want_cf=0
  case "$situation" in buy|cloudflare|elsewhere-empty) want_cf=1;; elsewhere-live) [[ "$plan" == "cloudflare" ]] && want_cf=1;; esac
  if (( want_cf == 0 )); then ok "Domain $domain: left exactly as it is (by choice)"; return; fi
  local ns=""; has dig && ns="$(dig +short NS "$domain" 2>/dev/null | tr '\n' ' ')"
  if [[ "$ns" != *cloudflare.com* ]]; then
    # Only this item while the nameservers aren't Cloudflare's: the token and Zone ID belong
    # to a later part of the Domain step the person can't see yet.
    if [[ "$situation" == buy ]]; then
      bad "Domain $domain: Cloudflare isn't active for it yet — a newly bought domain usually takes a few minutes; wait, then click Check again"
    else
      bad "Domain $domain: Cloudflare isn't active for it yet — change the nameservers where you bought it (Domain step); after that it usually takes under an hour, sometimes longer"
    fi
    return
  fi
  ok "Domain $domain: active on Cloudflare"
  if [[ -n "${CLOUDFLARE_DNS_API_TOKEN:-}" ]]; then
    local resp status
    resp="$(curl -s --max-time 15 -H "Authorization: Bearer ${CLOUDFLARE_DNS_API_TOKEN}" https://api.cloudflare.com/client/v4/user/tokens/verify || true)"
    status="$(grep -oE '"status":"[a-z_]+"' <<<"$resp" | head -1 | cut -d'"' -f4)"
    if [[ "$status" == "active" ]]; then ok "Cloudflare DNS token: active"
    elif [[ -z "$status" ]]; then bad "Cloudflare DNS token: couldn't reach Cloudflare to check it — check your internet connection, then click Check again"
    else bad "Cloudflare DNS token: not working ($status) — make a new one with the Edit zone DNS template and save it in the Domain step"; fi
  else
    missing domain "Cloudflare DNS token: not saved yet — save it in the Domain step"
  fi
  local zone; zone="$(state_get domain.zoneId)"
  if [[ "$zone" =~ ^[a-fA-F0-9]{32}$ ]]; then ok "Zone ID saved"
  else missing domain "ShipKit hasn't found your domain on Cloudflare yet — open the Domain step and click Look again"; fi
}

check_railway() {
  if [[ -n "${RAILWAY_API_TOKEN:-}${RAILWAY_TOKEN:-}" ]]; then
    bad "A saved Railway token (RAILWAY_API_TOKEN/RAILWAY_TOKEN) is set on this Mac and overrides your Railway login — ask whoever set up this Mac to remove it from ~/.zshrc, then restart ShipKit"
  fi
  if ! has railway; then missing railway "Railway tool not installed yet — install it in Set up your Mac"; return; fi
  local out
  if out="$(railway whoami 2>&1)"; then ok "Railway: $(head -1 <<<"$out")"
  else missing railway "Railway: not connected yet — click Connect Railway"; fi
}

check_apple() {
  if [[ -z "${ASC_KEY_ID:-}${ASC_ISSUER_ID:-}${ASC_KEY_PATH:-}" ]]; then
    # No key yet: if the state says they are still waiting for access, that is the one line.
    local owner approved invited; owner="$(state_get apple.owner)"; approved="$(state_get apple.approved)"; invited="$(state_get apple.invited)"
    if (( ! HAVE_NODE )); then
      missing apple "App Store Connect key: not saved yet — add it in the iPhone step"
    elif [[ "$owner" == other && "$invited" != true ]]; then
      missing apple "App Store Connect: the owner hasn't added you to their Apple team yet — nothing for you to do until they do"
    elif [[ "$owner" == company && "$approved" != true && "$invited" != true ]]; then
      missing apple "App Store Connect: your company's Apple account isn't ready yet — nothing for you to do until Apple approves it or someone there adds you to its Apple team"
    elif [[ "$owner" != other && "$owner" != company && "$approved" != true ]]; then
      missing apple "App Store Connect: Apple hasn't finished approving your developer account yet — nothing to do but wait for Apple's email"
    else
      missing apple "App Store Connect key: not saved yet — add it in the iPhone step"
    fi
    return
  fi
  if (( ! HAVE_NODE )); then bad "App Store Connect: needs Node.js to check the key — install it in Set up your Mac"; return; fi
  local res code
  res="$(node "$HERE/verify_asc.mjs" 2>&1)"; code=$?
  case "$res" in
    OK*)       ok "App Store Connect key works";;
    MISSING*)  bad "App Store Connect: some details are missing — add the Issuer ID and the key file in the iPhone step";;
    HTTP\ 401) bad "App Store Connect: Apple rejected the key — check the Issuer ID (Team Keys tab) in the iPhone step, or make a new key";;
    HTTP\ 403) bad "App Store Connect: the key's access is too low — make a new one with App Manager or Admin access and add it in the iPhone step";;
    NETWORK*)  bad "App Store Connect: couldn't reach Apple — check your internet connection, then click Check again";;
    *)         bad "App Store Connect: couldn't check the key — click Check again; if it keeps happening, use Copy diagnostics in Help";;
  esac
  local kp="${ASC_KEY_PATH:-}"; kp="${kp/#\~/$HOME}"
  if [[ -n "$kp" && -f "$kp" ]]; then
    local m; m="$(file_mode "$kp")"
    [[ "$m" == "600" || "$m" == "400" ]] || bad "App Store Connect key file can be read by others — add the key file again in the iPhone step"
  fi
}

check_expo() {
  if ! has eas; then missing expo "Expo tool not installed yet — install it in Set up your Mac"; return; fi
  local out
  if out="$(eas whoami 2>&1)" && ! grep -qi "not logged in" <<<"$out"; then ok "Expo: logged in as $(head -1 <<<"$out")"
  else missing expo "Expo: not connected yet — click Connect Expo"; fi
}

check_xcode() {
  if has xcodebuild && xcodebuild -version >/dev/null 2>&1; then ok "$(xcodebuild -version | head -1)"
  elif [[ -d /Applications/Xcode.app ]]; then bad "Xcode is installed but not chosen yet — open Xcode → Settings → Locations → Command Line Tools and pick Xcode"
  else missing xcode "Xcode: not installed yet — click Open Xcode in the App Store in the iPhone step"; fi
}

# Resend: GET https://api.resend.com<path>. Sets RS_CODE (HTTP status, 000 when unreachable)
# and RS_BODY. The key goes to curl on stdin (printf is a shell builtin), never in its arguments.
resend_get() {
  local out
  out="$(printf 'Authorization: Bearer %s\n' "$RESEND_API_KEY" | curl -s --max-time 15 -H @- -w '\n%{http_code}' "https://api.resend.com$1" 2>/dev/null)" || true
  RS_CODE="${out##*$'\n'}"; RS_BODY="${out%$'\n'*}"
}
# One top-level text field of a JSON object on stdin (empty if missing).
json_field() {
  if (( HAVE_NODE )); then
    node -e 'let s="";process.stdin.on("data",(d)=>{s+=d}).on("end",()=>{try{const v=JSON.parse(s)[process.argv[1]];if(typeof v==="string")process.stdout.write(v)}catch{}})' "$1"
  else
    grep -oE "\"$1\":\"[^\"]*\"" | head -1 | cut -d'"' -f4
  fi
}

check_email() {
  if [[ -z "${RESEND_API_KEY:-}" ]]; then missing email "Resend API key: not saved yet — paste it in the Email sending step"; return; fi
  if ! has curl; then bad "Resend: can't check the API key — the curl tool is missing on this Mac"; return; fi
  resend_get "/domains?limit=1"
  case "$RS_CODE" in
    200) ok "Resend API key works";;
    401|403)
      if [[ "$RS_BODY" == *restricted_api_key* ]]; then bad "Resend API key: it can only send emails — make a new one with Full access and paste it in the Email sending step"
      else bad "Resend didn't accept the API key — make a new one and paste it in the Email sending step"; fi;;
    400|422) bad "Resend didn't accept the API key — make a new one and paste it in the Email sending step";;
    429) bad "Resend is busy right now — wait a minute, then click Check again";;
    000|"") bad "Resend: couldn't reach it to check the API key — check your internet connection, then click Check again";;
    *) bad "Resend: couldn't check the API key right now (error $RS_CODE) — click Check again in a minute";;
  esac
}

# Sending from their own domain: only once a domain is registered at Resend (email.domainId,
# written by ShipKit's main process, never by the page).
check_emaildomain() {
  local id name added setup status=""
  id="$(state_get email.domainId)"; name="$(state_get email.domain)"; added="$(state_get email.recordsAdded)"; setup="$(state_get email.setup)"
  if [[ -z "$id" ]]; then missing emaildomain "Sending from your own domain: not set up — open the Email sending step"; return; fi
  name="${name:-your domain}"
  if [[ ! "$id" =~ ^[A-Za-z0-9-]{1,64}$ ]]; then bad "Sending from $name: ShipKit's saved details look wrong — open the Email sending step to set it up again"; return; fi
  if [[ -z "${RESEND_API_KEY:-}" ]]; then bad "Sending from $name: needs the Resend API key first — paste it in the Email sending step"; return; fi
  if ! has curl; then bad "Sending from $name: can't check it — the curl tool is missing on this Mac"; return; fi
  resend_get "/domains/$id"
  [[ "$RS_CODE" == 200 ]] && status="$(json_field status <<<"$RS_BODY")"
  case "$RS_CODE:$status" in
    200:verified) ok "Sending from $name: verified by Resend";;
    200:pending|200:not_started|200:partially_verified)
      if [[ "$added" == true ]]; then bad "Sending from $name: waiting for Resend to see the new records — usually minutes, can take longer"
      elif [[ "$setup" == cloudflare ]]; then bad "Sending from $name: the records aren't added yet — open the Email sending step and click Set up $name"
      else bad "Sending from $name: not verified yet — whoever manages $name needs to add Resend's records (see For a helper in the Email sending step)"; fi;;
    200:*) bad "Sending from $name: Resend couldn't verify it (${status:-no status}) — open the Email sending step";;
    404:*) bad "Sending from $name: Resend doesn't have this domain any more — open the Email sending step to set it up again";;
    400:*|401:*|403:*) bad "Sending from $name: Resend didn't accept the API key — make a new one and paste it in the Email sending step";;
    000:*|:*) bad "Sending from $name: couldn't reach Resend — check your internet connection, then click Check again";;
    *) bad "Sending from $name: couldn't check it right now (error $RS_CODE) — click Check again in a minute";;
  esac
}

check_memory() {
  if [[ -f "$SECRETS" ]]; then
    local m; m="$(file_mode "$SECRETS")"
    if [[ "$m" == "600" ]]; then ok "Secrets file is private"; else bad "Secrets file can be read by others — save any token again in ShipKit to make it private"; fi
  fi
  if [[ -f "$CFG/build-stack.md" ]]; then ok "Summary for Claude written"; else skip "Summary for Claude not written yet"; fi
  if grep -q '<!-- ai-builder:start -->' "$HOME/.claude/CLAUDE.md" 2>/dev/null; then ok "Saved in Claude's memory"; else skip "Not saved in Claude's memory yet"; fi
  for f in "$HOME/.codex/AGENTS.md" "$HOME/.gemini/GEMINI.md"; do
    [[ -d "$(dirname "$f")" ]] || continue
    if grep -q '<!-- ai-builder:start -->' "$f" 2>/dev/null; then ok "Also saved to ${f/#$HOME/~}"; else skip "Not saved to ${f/#$HOME/~}"; fi
  done
}

RECORD=0
targets=()
for a in "$@"; do [[ "$a" == "--record" ]] && RECORD=1 || targets+=("$a"); done
if [[ ${#targets[@]} -eq 0 || "${targets[0]}" == "all" ]]; then
  targets=(prereqs github cloudflare railway domain apple expo xcode email emaildomain memory)
else
  EXPLICIT=" ${targets[*]} "
fi
if (( RECORD == 1 && ! HAVE_NODE )); then
  echo "❌ Can't record results: Node.js not found. Install it (or run this from ShipKit), then try again." >&2
  exit 2
fi

RESULTS=""
for t in "${targets[@]}"; do
  case "$t" in
    prereqs|github|cloudflare|railway|domain|apple|expo|xcode|email|emaildomain|memory)
      printf '\n== %s\n' "$t"
      f0=$FAILS; o0=$OKS
      "check_$t"
      # Record only services that were asked for or chosen; unchosen ones are not failures.
      if [[ "$t" != memory ]] && required "$t"; then
        pass=false; (( FAILS == f0 && OKS > o0 )) && pass=true
        RESULTS="$RESULTS\"$t\":$pass,"
      fi ;;
    *) echo "Unknown check: $t" >&2 ;;
  esac
done

if (( RECORD == 1 )) && [[ -n "$RESULTS" ]]; then
  node "$HERE/state.mjs" verify "{${RESULTS%,}}" >/dev/null \
    || { echo "❌ Couldn't save these results to ~/.config/ai-builder/state.json" >&2; FAILS=$((FAILS+1)); }
fi

echo
if (( FAILS > 0 )); then echo "$FAILS item(s) need fixing (❌)."; exit 1; fi
echo "All good."
