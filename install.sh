#!/bin/sh
# Sets up Dispatcher in the folder this file is in. Needs no administrator rights and installs nothing else.
#   sh install.sh               check what is missing, get the two libraries, turn on the background service (macOS), open it
#   sh install.sh --no-service  the same without the service
#   sh install.sh --update      download the newest version first (npm run update)
set -eu

say() { printf '%s\n' "$@"; }
fail() { printf '%s\n' "$@" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
missing=
need() { missing="$missing
  - $1"; }

main() {
  service=yes; update=
  for a in "$@"; do case $a in --no-service) service=no ;; --update) update=yes ;; *) fail "Unknown option: $a" ;; esac; done
  os=$(uname -s); case $os in Darwin | Linux) ;; *) fail "Dispatcher works on macOS and Linux." ;; esac
  [ "$(id -u)" != 0 ] || fail "Run this as your own user, not as root."
  dir=$(cd "$(dirname "$0")" && pwd); cd "$dir"

  # everything that is missing is listed at once
  # on a Mac without the developer tools git and python3 exist, but only open a window that offers to install them
  if [ "$os" = Darwin ] && ! xcode-select -p >/dev/null 2>&1; then need "git and python3: run xcode-select --install"
  else have git || need "git"; have python3 || need "python3"; fi
  if ! have node || ! have npm; then need "Node.js 22.13 or newer, with npm: https://nodejs.org"
  elif ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)'; then need "Node.js 22.13 or newer, this one is $(node -v): https://nodejs.org"; fi
  [ -z "$missing" ] || fail "Dispatcher needs this first:$missing"

  # the service of another copy must not be taken over silently
  label=local.dispatcher; [ "${PORT:-4777}" = 4777 ] || label=$label.$PORT
  plist="$HOME/Library/LaunchAgents/$label.plist"; [ "$os" = Darwin ] || service=no
  if [ "$service" = yes ] && [ -f "$plist" ] && ! grep -qF "<string>$(printf %s "$dir" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g')</string>" "$plist"; then
    fail "Dispatcher already runs from another folder. Turn it off there with npm run service:off, then try again."
  fi

  if [ -n "$update" ]; then
    [ "$(git symbolic-ref --short -q HEAD || true)" = main ] || fail "This copy is not on the branch main, so it was not updated."
    [ -z "$(git status --porcelain)" ] || fail "This copy has changes of its own, so it was not updated."
    git pull -q --ff-only origin main || fail "The update was not downloaded. Nothing was changed."
  fi
  npm ci --ignore-scripts --no-audit --no-fund --no-update-notifier --loglevel=error
  version=$(node -p 'JSON.parse(require("fs").readFileSync("package.json", "utf8")).version')
  say "Dispatcher $version is ready."
  have claude || say "Claude Code was not found. To start and follow Claude sessions, install it: https://claude.com/claude-code"

  if [ "$service" = no ]; then say "Start it, or start it again if it is running:" "  cd '$dir' && npm start"
  elif [ -f "$plist" ]; then npm run -s service:restart
  elif [ -n "$update" ]; then say "The service is not on. Start Dispatcher again if it is running: npm start"
  else
    npm run -s service:on; [ -n "${NO_OPEN:-}" ] || npm run -s open
    say "" "In $dir:" "  npm run open          open it" "  npm run update        update it" "  npm run service:off   stop it and do not start it at login"
  fi
}
main "$@"; exit # on one line, because an update replaces this file while it runs
