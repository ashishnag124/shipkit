#!/usr/bin/env bash
# Opens the setup window: reuses it if already running, otherwise starts it.
# Prints the link. Exit 3 = Node.js missing (run mac_setup.sh bootstrap first — no password needed).
set -uo pipefail
CFG="$HOME/.config/ai-builder"; BIN="$CFG/bin"
PIDF="$CFG/setup-window.pid"; URLF="$CFG/setup-window.url"; LOG="$CFG/setup-window.log"

NODE=""
for n in "$(command -v node 2>/dev/null)" "$HOME/.local/bin/node" /opt/homebrew/bin/node /usr/local/bin/node; do
  if [[ -n "$n" && -x "$n" ]] && (( $("$n" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0) >= 20 )); then NODE="$n"; break; fi
done
[[ -z "$NODE" ]] && { echo "NEED_NODE"; exit 3; }

openurl() { if [[ "$(uname)" == "Darwin" && "${1:-}" != "--no-open" ]]; then open "$(cat "$URLF")"; fi; }

if [[ -f "$PIDF" && -f "$URLF" ]] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then
  openurl "${1:-}"; echo "Setup window already running: $(cat "$URLF")"; exit 0
fi

rm -f "$URLF"
nohup "$NODE" "$BIN/gui/server.mjs" "$@" > "$LOG" 2>&1 &
echo $! > "$PIDF"
for _ in $(seq 1 50); do [[ -s "$URLF" ]] && break; sleep 0.1; done
if [[ -s "$URLF" ]]; then echo "Setup window opened: $(cat "$URLF")"; else echo "The setup window didn't start. Log:"; tail -5 "$LOG"; exit 1; fi
