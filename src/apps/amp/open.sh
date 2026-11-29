#!/usr/bin/env bash
# amp provider: runs on the target device (locally, or shipped over ssh by launch.ts).
# Same contract as t3-code: hook point for amp-specific launch behaviour.
# Usage: open.sh <absolutePath> [launcherTemplate]
set -euo pipefail

DIR="$1"
TEMPLATE="${2:-"cd {absolutePath} && amp"}"

exec bash -c "${TEMPLATE//\{absolutePath\}/$DIR}"
