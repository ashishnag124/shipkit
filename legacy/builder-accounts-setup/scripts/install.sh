#!/usr/bin/env bash
# Copies the setup tools into ~/.config/ai-builder/bin so they work from any folder
# and keep working after this skill is gone. Safe to re-run.
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CFG="$HOME/.config/ai-builder"
BIN="$CFG/bin"

umask 077
mkdir -p "$BIN/gui"
chmod 700 "$CFG"
if [[ "$SRC" != "$BIN" ]]; then
  cp "$SRC"/*.sh "$SRC"/*.mjs "$BIN/"
  cp "$SRC/gui/"* "$BIN/gui/"
fi
chmod 700 "$BIN"/*.sh "$BIN"/*.mjs
echo "Installed setup tools to ${BIN/#$HOME/~}"
