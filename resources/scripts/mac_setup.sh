#!/usr/bin/env bash
# Sets up the full developer toolkit on a Mac, in an order that needs the person
# to click only Apple's own installer windows — never Terminal.
#
#   mac_setup.sh status            one line per item: "<id> <ok|missing|...> <detail>"
#   mac_setup.sh bootstrap         Node.js into ~/.local (no password) so the setup window can run
#   mac_setup.sh clt               start Apple's Command Line Tools install (Apple pop-up → Install)
#   mac_setup.sh homebrew          download Homebrew's official installer (Apple Silicon) and open it
#   mac_setup.sh shellenv          make Homebrew + ~/.local/bin available in new Terminal windows
#   mac_setup.sh tools [ios] [railway]   brew install the toolkit + npm global CLIs (no password)
#   mac_setup.sh xcode             open Xcode's page in the Mac App Store
#   mac_setup.sh claude            install Claude Code with Anthropic's official installer
#
# `tools` prints "progress <done> <total> <id>" before each item and "progress <total> <total> -"
# at the end, so the app can show "Installing Python… 4 of 9".
#
# Toolkit: git, GitHub CLI (gh), Node.js, Python 3 + uv, jq, Cloudflare wrangler;
#   iPhone: Xcode, watchman, CocoaPods, Expo eas-cli;  Railway: railway CLI.
set -uo pipefail

L="$HOME/.local"; LBIN="$L/bin"
BREW=""; for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [[ -x "$b" ]] && { BREW="$b"; break; }; done
export PATH="$LBIN:/opt/homebrew/bin:/usr/local/bin:$PATH"
OS="$(uname -s)"; ARCH="$(uname -m)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
has() { command -v "$1" >/dev/null 2>&1; }
sha256() { if has shasum; then shasum -a 256 "$1" | awk '{print $1}'; else sha256sum "$1" | awk '{print $1}'; fi; }
node_major() { "${1:-node}" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }

line() { printf '%s %s %s\n' "$1" "$2" "${3:-}"; }

status() {
  if [[ "$OS" != "Darwin" ]]; then line os other "not a Mac"; fi
  if xcode-select -p >/dev/null 2>&1 && has git; then line clt ok "$(xcode-select -p)"; else line clt missing; fi
  if [[ -n "$BREW" ]]; then line homebrew ok "$BREW"; else line homebrew missing "$ARCH"; fi
  for t in git gh node python3 uv jq wrangler watchman pod eas railway; do
    if has "$t"; then
      case "$t" in
        # A node that is really ShipKit's own Electron (its PATH fallback) doesn't count as installed.
        node) if [[ -n "$(node -p 'process.versions.electron || ""' 2>/dev/null)" ]]; then line node missing "only ShipKit's built-in copy"
              elif (( $(node_major) >= 20 )); then line node ok "$(node --version)"; else line node old "$(node --version)"; fi ;;
        # Without the developer tools, /usr/bin/git is only Apple's placeholder that asks to install them.
        git) if [[ "$(command -v git)" == /usr/bin/git ]] && ! xcode-select -p >/dev/null 2>&1; then line git missing "needs Apple's developer tools"; else line git ok "$(command -v git)"; fi ;;
        python3) if [[ "$(command -v python3)" == /usr/bin/python3 ]]; then line python3 system "Apple's built-in copy"; else line python3 ok "$(python3 --version 2>&1)"; fi ;;
        *) line "$t" ok "$(command -v "$t")" ;;
      esac
    else line "$t" missing; fi
  done
  if [[ -d /Applications/Xcode.app ]]; then
    if xcodebuild -version >/dev/null 2>&1; then line xcode ok "$(xcodebuild -version | head -1)"
    else line xcode not-selected "installed; choose it in Xcode → Settings → Locations → Command Line Tools"; fi
  else line xcode missing; fi
  if has claude; then line claude ok "$(command -v claude)"; else line claude missing; fi
  # Ready only once Homebrew is installed and the lines shellenv() writes are in ~/.zprofile.
  local rc="$HOME/.zprofile"
  if [[ -z "$BREW" ]]; then line shellenv missing "needs Homebrew first"
  elif grep -q 'ai-builder: local tools' "$rc" 2>/dev/null \
    && { [[ "$BREW" != /opt/homebrew/bin/brew ]] || grep -q 'brew shellenv' "$rc" 2>/dev/null; }; then line shellenv ok "$rc"
  else line shellenv missing; fi
}

bootstrap() {  # Node into ~/.local so the setup window can start. No password.
  if has node && (( $(node_major) >= 20 )); then line node ok "$(command -v node)"; return 0; fi
  [[ "$OS" == "Darwin" ]] || { line node fail "install Node.js 20+ from https://nodejs.org"; return 1; }
  local NA="arm64"; [[ "$ARCH" == "x86_64" ]] && NA="x64"
  local BASE="https://nodejs.org/dist/latest-v24.x" FILE WANT
  curl -fsSL "$BASE/SHASUMS256.txt" -o "$TMP/sums" || { line node fail "couldn't reach nodejs.org"; return 1; }
  FILE="$(awk '{print $2}' "$TMP/sums" | grep -E "^node-v[0-9.]+-darwin-${NA}\.tar\.gz$" | head -1)"
  WANT="$(awk -v f="$FILE" '$2==f{print $1}' "$TMP/sums")"
  if [[ -n "$FILE" ]] && curl -fsSL "$BASE/$FILE" -o "$TMP/$FILE" && [[ "$(sha256 "$TMP/$FILE")" == "$WANT" ]]; then
    mkdir -p "$L/lib" "$LBIN" && tar -xzf "$TMP/$FILE" -C "$L/lib"
    for t in node npm npx; do ln -sf "$L/lib/${FILE%.tar.gz}/bin/$t" "$LBIN/$t"; done
    shellenv >/dev/null
    line node ok "$LBIN/node"
  else line node fail "download or checksum failed"; return 1; fi
}

clt() {
  if xcode-select -p >/dev/null 2>&1; then line clt ok; return 0; fi
  xcode-select --install >/dev/null 2>&1
  line clt started "Apple pop-up: click Install, then Agree. Takes 5-15 minutes."
}

homebrew() {
  if [[ -n "$BREW" ]]; then line homebrew ok "$BREW"; shellenv >/dev/null; return 0; fi
  if [[ "$ARCH" != "arm64" ]]; then
    line homebrew terminal 'Intel Mac: run in Terminal: /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
    return 2
  fi
  local PKG="$HOME/Downloads/Homebrew.pkg"
  curl -fsSL -o "$PKG" "https://github.com/Homebrew/brew/releases/latest/download/Homebrew.pkg" \
    || { line homebrew fail "download failed"; return 1; }
  # The installer checks Homebrew's Apple signature itself; refuse anything unsigned.
  # TODO: also require Homebrew's own Developer ID Installer identity / Team ID. Not done yet:
  # no primary source (brew docs, release page, release.yml, which keeps the Team ID in a
  # secret) states it, as of 2026-12-06. Read it from `pkgutil --check-signature` on a real
  # download, confirm with Homebrew, then match "Developer ID Installer: <name> (<TEAMID>)".
  if has pkgutil && ! pkgutil --check-signature "$PKG" >/dev/null 2>&1; then rm -f "$PKG"; line homebrew fail "installer signature check failed"; return 1; fi
  open "$PKG"
  line homebrew started "Installer opened: Continue → Agree → Install, then your Mac password."
}

shellenv() {  # Idempotent PATH setup for new Terminal windows (zsh is the macOS default).
  local rc="$HOME/.zprofile"
  touch "$rc"
  if ! grep -q 'ai-builder: local tools' "$rc"; then
    printf '\n# ai-builder: local tools\nexport PATH="$HOME/.local/bin:$PATH"\n' >> "$rc"
  fi
  if [[ -x /opt/homebrew/bin/brew ]] && ! grep -q 'brew shellenv' "$rc"; then
    printf '\n# ai-builder: Homebrew\neval "$(/opt/homebrew/bin/brew shellenv)"\n' >> "$rc"
  fi
  line shellenv ok "$rc"
}

tools() {  # args: ios railway
  [[ -n "$BREW" ]] || { line tools fail "Homebrew first"; return 1; }
  shellenv >/dev/null
  local want=" $* " formulae=(git gh node python uv jq) npmpk=(wrangler) rc=0
  [[ "$want" == *" ios "* ]] && { formulae+=(watchman cocoapods); npmpk+=(eas-cli); }
  [[ "$want" == *" railway "* ]] && formulae+=(railway)
  export HOMEBREW_NO_ENV_HINTS=1 HOMEBREW_NO_INSTALL_CLEANUP=1
  local f n=0 total=$(( ${#formulae[@]} + ${#npmpk[@]} ))
  for f in "${formulae[@]}"; do
    line progress "$n $total" "$f"; n=$((n+1))
    if "$BREW" list --formula "$f" >/dev/null 2>&1; then line "$f" ok "already installed"; continue; fi
    line "$f" installing
    if "$BREW" install --quiet "$f" >"$TMP/brew.log" 2>&1; then line "$f" ok; else line "$f" fail "$(tail -1 "$TMP/brew.log")"; rc=1; fi
  done
  local NPM; NPM="$(dirname "$BREW")/npm"; [[ -x "$NPM" ]] || NPM="$(command -v npm)"
  for f in "${npmpk[@]}"; do
    line progress "$n $total" "$f"; n=$((n+1))
    line "$f" installing
    if "$NPM" install -g --no-fund --no-audit --loglevel=error "$f" >"$TMP/npm.log" 2>&1; then line "$f" ok; else line "$f" fail "$(tail -1 "$TMP/npm.log")"; rc=1; fi
  done
  line progress "$total $total" -
  return $rc
}

xcode() {
  if [[ -d /Applications/Xcode.app ]]; then line xcode installed; return 0; fi
  open "macappstore://apps.apple.com/app/xcode/id497799835" 2>/dev/null || open "https://apps.apple.com/app/xcode/id497799835"
  line xcode started "App Store opened: click Get / Install. About an hour."
}

# Official installer from https://code.claude.com/docs/en/setup (checked 2026-12-06):
#   curl -fsSL https://claude.ai/install.sh | bash
# Downloaded to a file first so a failed download never runs half a script.
install_claude() {  # not named claude(): `command -v claude` would find the function
  if has claude; then line claude ok "$(command -v claude)"; return 0; fi
  curl -fsSL -o "$TMP/claude-install.sh" "https://claude.ai/install.sh" || { line claude fail "download failed"; return 1; }
  if bash "$TMP/claude-install.sh"; then line claude ok; else line claude fail "installer failed"; return 1; fi
}

cmd="${1:-status}"; shift || true
case "$cmd" in
  status|bootstrap|clt|homebrew|shellenv|tools|xcode) "$cmd" "$@" ;;
  claude) install_claude ;;
  *) echo "usage: mac_setup.sh status|bootstrap|clt|homebrew|shellenv|tools [ios] [railway]|xcode|claude" >&2; exit 2 ;;
esac
