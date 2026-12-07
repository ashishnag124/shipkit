#!/usr/bin/env bash
# Renders the build-stack profile from state.json and writes it into the global
# memory files of AI coding tools, between <!-- ai-builder:start/end --> markers.
# Anything else in those files is kept; a .bak backup is made first.
# Safe to run after every step (partial profiles are fine).
#   --verify   run every chosen check first and record the results, so only
#              services that really work are described as connected.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CFG="$HOME/.config/ai-builder"
SRC="$CFG/build-stack.md"
START='<!-- ai-builder:start -->'
END='<!-- ai-builder:end -->'

umask 077
mkdir -p "$CFG"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ "${1:-}" == "--verify" ]]; then
  # shellcheck disable=SC2046
  bash "$HERE/check_setup.sh" --record $(node "$HERE/state.mjs" services) >/dev/null 2>&1 || true
fi
node "$HERE/state.mjs" render > "$SRC.tmp"

# Refuse anything that looks like a secret value ending up in memory files.
if grep -qE -- '-----BEGIN|(ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{10,}|(sk|rk)_live_[A-Za-z0-9]{10,}|re_[A-Za-z0-9]{20,}' "$SRC.tmp"; then
  rm -f "$SRC.tmp"
  echo "The profile appears to contain a secret value; not saving. Secrets belong only in $CFG/secrets.env." >&2
  exit 1
fi
mv "$SRC.tmp" "$SRC"

upsert() {
  local target="$1" body
  mkdir -p "$(dirname "$target")"
  [[ -f "$target" ]] || : > "$target"
  [[ -s "$target" ]] && cp "$target" "$target.bak"
  body="$(awk -v s="$START" -v e="$END" '$0==s{skip=1;next} $0==e{skip=0;next} !skip{print}' "$target")"
  {
    if [[ -n "${body//[[:space:]]/}" ]]; then printf '%s\n\n' "$body"; fi
    echo "$START"
    echo "<!-- Managed by builder-accounts-setup; edits inside these markers are overwritten. -->"
    cat "$SRC"
    echo "$END"
  } > "$target.new"
  cat "$target.new" > "$target"   # write in place (keeps symlinks intact)
  rm -f "$target.new"
  echo "Saved to ${target/#$HOME/~}"
}

upsert "$HOME/.claude/CLAUDE.md"
tools="$(node "$HERE/state.mjs" get plans.tools 2>/dev/null || true)"
if [[ -d "$HOME/.codex" || "$tools" == *codex* ]]; then upsert "$HOME/.codex/AGENTS.md"; fi
if [[ -d "$HOME/.gemini" || "$tools" == *gemini* ]]; then upsert "$HOME/.gemini/GEMINI.md"; fi
if [[ "$tools" == *cursor* ]]; then echo "Cursor: paste ~/.config/ai-builder/build-stack.md into Cursor → Settings → Rules → User Rules."; fi
if [[ "$tools" == *claude-app* ]]; then echo "Claude app: paste the 'Defaults' section into Settings → Profile (personal preferences)."; fi
