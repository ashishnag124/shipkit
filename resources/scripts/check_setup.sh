#!/usr/bin/env bash
# Health check for the AI builder stack. One line per item:
#   ✅ working   ❌ needs fixing (something you chose, or broken)   ⚪ not set up (you didn't choose it)
# Each service's lines follow a "== <service>" heading.
# Never prints tokens or secret values.
#
# Usage: bash check_setup.sh [--record] [all|prereqs|github|cloudflare|railway|domain|apple|expo|xcode|memory ...]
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
    elif [[ "$3" == 1 ]]; then bad "$2: not installed yet"
    else skip "$2 (not needed for your choices)"; fi
  }
  if [[ "$(uname)" == "Darwin" ]]; then
    want clt "Apple developer tools (git, compilers)" 1
    if [[ "$(get homebrew)" == ok ]]; then ok "Homebrew"; else bad "Homebrew: not installed yet"; fi
  fi
  want gh "GitHub tool (gh)" 1
  if [[ "$(get node)" == ok ]]; then ok "Node.js"; else bad "Node.js 20+: not installed yet"; fi
  if [[ "$(get python3)" == ok ]]; then ok "Python 3"; else bad "Python 3 (current version): not installed yet"; fi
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
    if [[ -n "${!v:-}" ]]; then bad "$v is set in your shell and overrides the GitHub login — remove its 'export' line from ~/.zshrc, then open a new Terminal window"; fi
  done
  if ! has gh; then missing github "GitHub tool not installed yet"; return; fi
  if gh auth status --active -h github.com >/dev/null 2>&1; then
    local login; login="$(gh api user --jq .login 2>/dev/null)" || login="?"
    ok "GitHub: logged in as $login"
  else
    missing github "GitHub: not connected yet"
    return
  fi
  local email; email="$(git config --global user.email 2>/dev/null || true)"
  if [[ -z "$email" ]]; then bad "Name and email for your work not set yet"
  else ok "Your work is labelled: $(git config --global user.name) <$email>"; fi
}

check_cloudflare() {
  if [[ -n "${CLOUDFLARE_API_TOKEN:-}" ]]; then
    bad "CLOUDFLARE_API_TOKEN is set — it overrides the Cloudflare login. Remove it (the DNS token belongs in CLOUDFLARE_DNS_API_TOKEN)."
  fi
  local W=(npx --yes wrangler); has wrangler && W=(wrangler)
  if ! has wrangler && ! has npx; then missing cloudflare "Cloudflare: needs the developer tools first"; return; fi
  local out; out="$("${W[@]}" whoami 2>&1 || true)"
  if grep -qi "you are logged in" <<<"$out"; then
    local email; email="$(grep -oE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' <<<"$out" | head -1)"
    ok "Cloudflare: logged in${email:+ as $email}"
  elif grep -qi "not authenticated\|not logged in" <<<"$out"; then
    missing cloudflare "Cloudflare: not connected yet"
  else
    bad "Cloudflare: couldn't check ($(head -1 <<<"$out"))"
  fi
}

check_domain() {
  local domain plan situation
  domain="$(state_get domain.name)"; situation="$(state_get domain.situation)"; plan="$(state_get domain.dnsPlan)"
  if [[ -z "$situation" || "$situation" == "none" ]]; then missing domain "Domain: not set up"; return; fi
  if [[ -z "$domain" ]]; then bad "Domain: name not entered yet"; return; fi
  local want_cf=0
  case "$situation" in buy|cloudflare|elsewhere-empty) want_cf=1;; elsewhere-live) [[ "$plan" == "cloudflare" ]] && want_cf=1;; esac
  if (( want_cf == 0 )); then ok "Domain $domain: left exactly as it is (by choice)"; return; fi
  local ns=""; has dig && ns="$(dig +short NS "$domain" 2>/dev/null | tr '\n' ' ')"
  if [[ "$ns" != *cloudflare.com* ]]; then
    bad "Domain $domain: not active on Cloudflare yet. After changing nameservers this usually takes under an hour, sometimes longer."
    return
  fi
  ok "Domain $domain: active on Cloudflare"
  if [[ -n "${CLOUDFLARE_DNS_API_TOKEN:-}" ]]; then
    local resp status
    resp="$(curl -s --max-time 15 -H "Authorization: Bearer ${CLOUDFLARE_DNS_API_TOKEN}" https://api.cloudflare.com/client/v4/user/tokens/verify || true)"
    status="$(grep -oE '"status":"[a-z_]+"' <<<"$resp" | head -1 | cut -d'"' -f4)"
    if [[ "$status" == "active" ]]; then ok "Cloudflare DNS token: active"; else bad "Cloudflare DNS token: ${status:-no response} — make a new 'Edit zone DNS' token"; fi
  else
    missing domain "Cloudflare DNS token: not saved yet"
  fi
}

check_railway() {
  if [[ -n "${RAILWAY_API_TOKEN:-}${RAILWAY_TOKEN:-}" ]]; then
    bad "RAILWAY_API_TOKEN/RAILWAY_TOKEN is set — it overrides the Railway login. Remove it unless you meant it."
  fi
  if ! has railway; then missing railway "Railway tool not installed yet"; return; fi
  local out
  if out="$(railway whoami 2>&1)"; then ok "Railway: $(head -1 <<<"$out")"
  else missing railway "Railway: not connected yet"; fi
}

check_apple() {
  if [[ -z "${ASC_KEY_ID:-}${ASC_ISSUER_ID:-}${ASC_KEY_PATH:-}" ]]; then
    missing apple "App Store Connect key: not saved yet"; return
  fi
  if (( ! HAVE_NODE )); then bad "App Store Connect: needs Node.js to verify"; return; fi
  local res code
  res="$(node "$HERE/verify_asc.mjs" 2>&1)"; code=$?
  case "$res" in
    OK*)       ok "App Store Connect key works";;
    MISSING*)  bad "App Store Connect: ${res#MISSING } (save the Issuer ID and the key file)";;
    HTTP\ 401) bad "App Store Connect: Apple rejected the key — check the Issuer ID (Team Keys tab) or make a new key";;
    HTTP\ 403) bad "App Store Connect: the key's access is too low; make one with App Manager or Admin";;
    NETWORK*)  bad "App Store Connect: couldn't reach Apple — check the internet connection";;
    *)         bad "App Store Connect: $res (exit $code)";;
  esac
  local kp="${ASC_KEY_PATH:-}"; kp="${kp/#\~/$HOME}"
  if [[ -n "$kp" && -f "$kp" ]]; then
    local m; m="$(file_mode "$kp")"
    [[ "$m" == "600" || "$m" == "400" ]] || bad "Key file permissions are $m — run: chmod 600 \"$kp\""
  fi
}

check_expo() {
  if ! has eas; then missing expo "Expo tool not installed yet"; return; fi
  local out
  if out="$(eas whoami 2>&1)" && ! grep -qi "not logged in" <<<"$out"; then ok "Expo: logged in as $(head -1 <<<"$out")"
  else missing expo "Expo: not connected yet"; fi
}

check_xcode() {
  if has xcodebuild && xcodebuild -version >/dev/null 2>&1; then ok "$(xcodebuild -version | head -1)"
  elif [[ -d /Applications/Xcode.app ]]; then bad "Xcode is installed but not chosen yet: open Xcode → Settings → Locations → Command Line Tools → pick Xcode"
  else missing xcode "Xcode: not installed yet"; fi
}

check_memory() {
  if [[ -f "$SECRETS" ]]; then
    local m; m="$(file_mode "$SECRETS")"
    if [[ "$m" == "600" ]]; then ok "Secrets file is private"; else bad "Secrets file permissions are $m — run: chmod 600 $SECRETS"; fi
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
  targets=(prereqs github cloudflare railway domain apple expo xcode memory)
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
    prereqs|github|cloudflare|railway|domain|apple|expo|xcode|memory)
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
