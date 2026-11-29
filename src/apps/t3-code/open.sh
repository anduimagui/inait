#!/usr/bin/env bash
# t3-code provider: if a T3 Code server is already running, connect to it
# instead of starting another (which fails with "already running for ~/.t3").
# Usage: open.sh <absolutePath> [launcherTemplate]
set -euo pipefail

DIR="$1"
TEMPLATE="${2:-cd {absolutePath} && t3 --auto-bootstrap-project-from-cwd}"
RUNTIME="$HOME/.t3/userdata/server-runtime.json"

if [[ -f "$RUNTIME" ]] && pgrep -f '(^|/)t3 serve( |$)' >/dev/null 2>&1; then
  t3 project add "$DIR" >/dev/null 2>&1 || true # already-added projects are fine
  if ! t3 app "$DIR" >/dev/null 2>&1; then
    # Headless server only (no desktop app): open its web origin instead.
    origin="$(jq -r '.origin // "http://127.0.0.1:3773"' "$RUNTIME")"
    open "$origin"
  fi
  exit 0
fi

exec bash -c "${TEMPLATE//\{absolutePath\}/$DIR}"
