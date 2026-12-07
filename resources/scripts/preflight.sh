#!/usr/bin/env bash
# Looks for things already on this Mac that change how setup should go:
# leftover tokens, old logins, existing git identity, Homebrew location, earlier
# setup progress. Prints names and locations only — never values.
set -uo pipefail

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
say()  { printf '%s\n' "$*"; }
flag() { printf '⚠️  %s\n' "$*"; }
has()  { command -v "$1" >/dev/null 2>&1; }

say "== This Mac"
say "macOS $(sw_vers -productVersion 2>/dev/null || uname -sr), $(uname -m)"
say "Terminal app: ${TERM_PROGRAM:-unknown}"
if has brew; then
  BREW="$(command -v brew)"; say "Homebrew: $BREW"
  if [[ "$(uname -m)" == "arm64" && "$BREW" == /usr/local/* ]]; then
    flag "Homebrew is the old Intel version (/usr/local) on an Apple Silicon Mac. It works but is slower; fine to keep for now."
  fi
else
  say "Homebrew: not installed"
fi
if xcode-select -p >/dev/null 2>&1; then say "Apple Command Line Tools: installed (includes git)"; else say "Apple Command Line Tools: not installed"; fi
for t in git node python3 uv gh wrangler eas railway watchman pod xcodebuild; do
  if has "$t"; then say "  $t: $(command -v "$t")"; else say "  $t: —"; fi
done

say ""
say "== Leftover settings that can override logins"
CONFLICTS="GH_TOKEN GITHUB_TOKEN CLOUDFLARE_API_TOKEN CF_API_TOKEN CLOUDFLARE_API_KEY RAILWAY_TOKEN RAILWAY_API_TOKEN EXPO_TOKEN"
found=0
for v in $CONFLICTS; do
  if [[ -n "${!v:-}" ]]; then flag "$v is set in this shell (value hidden)."; found=1; fi
done
for rc in "$HOME/.zshrc" "$HOME/.zprofile" "$HOME/.zshenv" "$HOME/.bash_profile" "$HOME/.bashrc" "$HOME/.profile"; do
  [[ -f "$rc" ]] || continue
  for v in $CONFLICTS; do
    lines="$(grep -nE "^[[:space:]]*(export[[:space:]]+)?${v}=" "$rc" 2>/dev/null | cut -d: -f1 | tr '\n' ',' | sed 's/,$//')"
    if [[ -n "$lines" ]]; then flag "$v is set in ${rc/#$HOME/~} (line $lines). It will override the browser login — comment it out unless you need it."; found=1; fi
  done
done
[[ $found == 0 ]] && say "None found."

say ""
say "== GitHub"
if has gh; then
  accounts="$(gh auth status -h github.com 2>&1 | grep -E 'account [A-Za-z0-9-]+' -o | awk '{print $2}' | sort -u | tr '\n' ' ')"
  active="$(gh api user --jq .login 2>/dev/null)" || active=""
  if [[ -n "$accounts" ]]; then say "Stored GitHub logins: $accounts"; else say "No GitHub logins stored."; fi
  [[ -n "$active" ]] && say "Active and working: $active"
  if [[ -n "$accounts" && -z "$active" ]]; then flag "There's a stored GitHub login but it isn't working (expired or revoked)."; fi
else
  say "gh not installed."
fi
gname="$(git config --global --get user.name 2>/dev/null || true)"
gmail="$(git config --global --get user.email 2>/dev/null || true)"
if [[ -n "$gname$gmail" ]]; then say "git identity: ${gname:-?} <${gmail:-?}>  (ask before changing it)"; else say "git identity: not set"; fi
# shellcheck disable=SC2088
if [[ -f "$HOME/.ssh/config" ]] && grep -q "github.com" "$HOME/.ssh/config" 2>/dev/null; then say "~/.ssh/config has a github.com entry (an old SSH setup; HTTPS via gh works alongside it)."; fi

say ""
say "== Other AI coding tools"
[[ -d "$HOME/.codex" ]] && say "Codex: yes (~/.codex)"
[[ -d "$HOME/.gemini" ]] && say "Gemini CLI: yes (~/.gemini)"
[[ -d "/Applications/Cursor.app" ]] && say "Cursor: yes"
[[ -f "$HOME/.claude/CLAUDE.md" ]] && say "Claude Code global memory exists (~/.claude/CLAUDE.md, $(wc -l < "$HOME/.claude/CLAUDE.md" | tr -d ' ') lines)"

say ""
say "== Earlier progress from this setup"
CFG="$HOME/.config/ai-builder"
# Progress means real answers saved — not just an empty state file.
has_progress=0
if [[ -f "$CFG/state.json" ]] && grep -qE '"(name|plans|status|verified)"' "$CFG/state.json"; then has_progress=1; fi
[[ -s "$CFG/secrets.env" || -f "$CFG/build-stack.md" ]] && has_progress=1
if (( has_progress )); then
  say "RESUME: earlier setup found in ~/.config/ai-builder"
  [[ -f "$CFG/state.json" ]] && say "  state.json present"
  if [[ -f "$CFG/secrets.env" ]]; then
    names="$(grep -oE '^[A-Z][A-Z0-9_]*=.+' "$CFG/secrets.env" | cut -d= -f1 | tr '\n' ' ')"
    say "  secrets saved: ${names:-none}"
  fi
  [[ -f "$CFG/build-stack.md" ]] && say "  build-stack.md present"
else
  say "None — fresh setup."
fi
