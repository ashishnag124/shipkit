#!/usr/bin/env bash
# Renders the build-stack profile from state.json and writes it into the global
# memory files of AI coding tools, between <!-- ai-builder:start/end --> markers.
# Anything else in those files is kept; a .bak backup is made first.
# Safe to run after every step (partial profiles are fine).
# The work is done by `node state.mjs sync` (lib.mjs writeMemoryFiles).
#   --verify   run every chosen check first and record the results, so only
#              services that really work are described as connected.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

umask 077
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ "${1:-}" == "--verify" ]]; then
  # shellcheck disable=SC2046
  bash "$HERE/check_setup.sh" --record $(node "$HERE/state.mjs" services) >/dev/null 2>&1 || true
fi
node "$HERE/state.mjs" sync

tools="$(node "$HERE/state.mjs" get plans.tools 2>/dev/null || true)"
if [[ "$tools" == *cursor* ]]; then echo "Cursor: paste ~/.config/ai-builder/build-stack.md into Cursor → Settings → Rules → User Rules."; fi
if [[ "$tools" == *claude-app* ]]; then echo "Claude app: paste the 'Defaults' section into Settings → Profile (personal preferences)."; fi
