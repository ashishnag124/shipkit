#!/usr/bin/env bash
# Saves one secret into ~/.config/ai-builder/secrets.env (private, chmod 600)
# without ever displaying it.
#
#   bash set_secret.sh NAME --clipboard   take the value from the clipboard (macOS)
#   bash set_secret.sh NAME               type/paste it at a hidden prompt (in Terminal)
#   echo -n value | bash set_secret.sh NAME   read from stdin (used by the setup window)
#
# Cleans common paste mistakes: surrounding spaces/newlines, straight or curly quotes,
# a leading "NAME=". Refuses empty values and values with spaces in the middle
# (except *_PATH names) or single quotes.
set -euo pipefail

NAME="${1:-}"
MODE="${2:-}"
DIR="$HOME/.config/ai-builder"
FILE="$DIR/secrets.env"

if [[ ! "$NAME" =~ ^[A-Z][A-Z0-9_]*$ ]]; then
  echo "Usage: set_secret.sh NAME [--clipboard]  (NAME like CLOUDFLARE_DNS_API_TOKEN)" >&2
  exit 2
fi

if [[ "$MODE" == "--clipboard" ]]; then
  if ! command -v pbpaste >/dev/null 2>&1; then echo "Clipboard reading only works on a Mac." >&2; exit 2; fi
  VALUE="$(pbpaste)"
elif [[ -t 0 ]]; then
  printf 'Paste the value for %s and press Enter (nothing will show): ' "$NAME" >&2
  IFS= read -rs VALUE; echo >&2
else
  VALUE="$(cat)"
fi

# Trim whitespace (incl. newlines) at both ends.
VALUE="$(printf '%s' "$VALUE" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | tr -d '\n')"
# Strip a pasted "NAME=" prefix.
VALUE="${VALUE#"$NAME"=}"
# Strip surrounding straight/curly quotes.
# shellcheck disable=SC1112  # curly quotes are intentional: they're what we strip
for q in '"' "'" '“' '”' '‘' '’'; do VALUE="${VALUE#"$q"}"; VALUE="${VALUE%"$q"}"; done
VALUE="$(printf '%s' "$VALUE" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"

if [[ -z "$VALUE" ]]; then
  echo "Nothing to save — the value was empty. If you used --clipboard, click the site's Copy button first." >&2
  exit 1
fi
if [[ "$VALUE" == *"'"* ]]; then
  echo "That value contains a quote character, which isn't expected. Copy it again from the website." >&2
  exit 1
fi
if [[ "$NAME" != *_PATH && "$VALUE" =~ [[:space:]] ]]; then
  echo "That value has a space in the middle — it probably isn't the right thing. Copy just the token and try again." >&2
  exit 1
fi

umask 077
mkdir -p "$DIR"; chmod 700 "$DIR"
TMP="$(mktemp "$DIR/.secrets.XXXXXX")"
if [[ -f "$FILE" ]]; then grep -v "^${NAME}=" "$FILE" > "$TMP" || true; fi
printf "%s='%s'\n" "$NAME" "$VALUE" >> "$TMP"
chmod 600 "$TMP"
mv "$TMP" "$FILE"
echo "Saved $NAME (${#VALUE} characters, hidden)."
