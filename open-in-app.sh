#!/usr/bin/env bash
# inait — pick an application from the published Raggle Radar applications schema and open the current folder in it.
# Fetches https://www.raggle.co/radar.json (cached 10 min), fzf-selects an open-folder/new-session/fallback action, runs it.
set -euo pipefail
cd "$(dirname "$0")"

CACHE="$HOME/.cache/inait-radar.json"
CACHE_TTL=600

fetch() {
  if [[ -f "$CACHE" && $(( $(date +%s) - $(stat -f %m "$CACHE") )) -lt $CACHE_TTL ]]; then
    echo "using cached schema: $CACHE" >&2
  else
    mkdir -p "$(dirname "$CACHE")"
    curl -sf --max-time 30 https://www.raggle.co/radar.json -o "$CACHE" || {
      [[ -f "$CACHE" ]] && echo "fetch failed, using stale cache" >&2
    }
  fi
  [[ -f "$CACHE" ]] || { echo "Could not fetch https://www.raggle.co/radar.json" >&2; exit 1; }
}

fetch

DIR="${1:-$PWD}"
DIR="$(cd "$DIR" && pwd)"

# Build "slug|app|id|kind|urlTemplate" rows for open-folder/new-session/fallback actions.
rows="$(for f in $(jq -r '.collections.applications[].slug' "$CACHE"); do
  jq -r '
    . as $app |
    (($app.launchers // [])[] | select(.kind == "command") | select(.intent != "resume-session") | select(((.variables // []) | map(.key) | sort) == ["absolutePath"]) | [$app.slug, $app.name, .id, "command", .urlTemplate] | @tsv),
    (($app.deeplinks // [])[] |
      select(.intent != "resume-session") |
      select(((.variables // []) | map(.key) | sort) == ["absolutePath"]) |
      [$app.slug, $app.name, .id, "deeplink", .urlTemplate] | @tsv
    )
  ' <(jq --arg s "$f" '.collections.applications[] | select(.slug == $s)' "$CACHE")
done)"

if [[ -z "$rows" ]]; then
  echo "No open-folder actions found in the published applications schema" >&2
  exit 1
fi

display="$(printf '%s\n' "$rows" | awk -F'\t' '{printf "%-18s %-55s %s\n", $1, $3, $5}')"
choice="$(printf '%s\n' "$display" | fzf --prompt="Open $DIR in: " --height=60% --reverse)" || exit 0
[[ -z "$choice" ]] && exit 0

idx="$(printf '%s\n' "$display" | grep -nF "$choice" | head -1 | cut -d: -f1)"
line="$(printf '%s\n' "$rows" | sed -n "${idx}p")"
IFS=$'\t' read -r _ _ _ kind template <<<"$line"

enc="$(jq -rn --arg p "$DIR" '$p|@uri')"

case "$kind" in
  command)  bash -c "${template//\{absolutePath\}/$DIR}" ;;
  deeplink) open "${template//\{absolutePath\}/$enc}" ;;
esac
