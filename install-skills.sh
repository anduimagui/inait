#!/usr/bin/env bash
# Installs the inait agent skills into ${AGENTS_HOME:-$HOME/.agents}/skills so all
# compatible agent tools can discover them. Run from inside the repository checkout:
#   ./install-skills.sh
# Skills are read from src/devices/SKILL.md and src/apps/SKILL.md; the target
# folder name is taken from each file's frontmatter `name`.
set -euo pipefail

AGENTS_HOME="${AGENTS_HOME:-$HOME/.agents}"
SKILL_FILES=(src/devices/SKILL.md src/apps/SKILL.md)

for f in "${SKILL_FILES[@]}"; do
  [[ -f "$f" ]] || { echo "✗ missing $f (run from the repo root)" >&2; exit 1; }
done

for f in "${SKILL_FILES[@]}"; do
  name="$(awk '/^name:/{print $2; exit}' "$f")"
  [[ "$name" =~ ^[a-z0-9-]+$ ]] || { echo "✗ $f has no valid frontmatter name" >&2; exit 1; }
  dest="$AGENTS_HOME/skills/$name"
  mkdir -p "$dest"
  cp "$f" "$dest/SKILL.md"
  echo "✓ installed: $dest  (from $f)"
done

echo "  skills are now discoverable by agent tools that scan $AGENTS_HOME/skills"
