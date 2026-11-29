#!/usr/bin/env bash
# t3-code provider: if a T3 Code server is already running, connect to it
# instead of starting another (which fails with "already running for ~/.t3").
# Usage: open.sh <absolutePath> [launcherTemplate]
set -euo pipefail

DIR="$1"
TEMPLATE="${2:-"cd {absolutePath} && t3 --auto-bootstrap-project-from-cwd"}"
RUNTIME="$HOME/.t3/userdata/server-runtime.json"

# Is a T3 server alive? Probe the origin instead of pgrep: a server started
# via `t3 --auto-bootstrap-project-from-cwd` never matches a "t3 serve" pattern.
ORIGIN_DEFAULT="http://127.0.0.1:3773"
ORIGIN="${ORIGIN_DEFAULT}"
[[ -f "$RUNTIME" ]] && ORIGIN="$(jq -r '.origin // "http://127.0.0.1:3773"' "$RUNTIME")"

if curl -sf --max-time 2 "$ORIGIN" >/dev/null 2>&1; then
  t3 project add "$DIR" >/dev/null 2>&1 || true # already-added projects are fine
  # `t3 app` cannot control a desktop app over ssh, so also surface the web origin.
  echo "  T3 Code web origin: $ORIGIN"
  # macOS uses `open`; Linux uses `xdg-open`. An ssh session may have no
  # browser at all — the URL is printed either way so it can be opened anywhere.
  if command -v open >/dev/null 2>&1; then
    open "$ORIGIN" || true
  else
    DISPLAY="${DISPLAY:-:0}" xdg-open "$ORIGIN" 2>/dev/null \
      || echo "  (no browser in this session — open $ORIGIN yourself)"
  fi
  exit 0
fi

exec bash -c "${TEMPLATE//\{absolutePath\}/$DIR}"
