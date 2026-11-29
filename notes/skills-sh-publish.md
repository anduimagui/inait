---
title: Publish inait agent skills through skills.sh
date: 2026-11-29
---

# Publish inait agent skills through skills.sh

## What exists now

- `src/devices/SKILL.md` — `inait-devices`: device config setup for handoffs, preferred provider, attach commands.
- `src/apps/SKILL.md` — `inait-handoff`: provider overrides, remote launch, session handback (attach command or URL).
- `install-skills.sh` — installs both into `${AGENTS_HOME:-$HOME/.agents}/skills/<name>/`. Verified working.

## Verified current state

| Check | Result |
| --- | --- |
| `./install-skills.sh` | Installed both skills to `~/.agents/skills/inait-{devices,handoff}` |
| `gh repo view anduimagui/inait` | **PRIVATE**, default branch `main` |
| `npx skills add anduimagui/inait --list` | `SKILLS_NO_VALID_SKILLS` — skills are not pushed, and the repo is private |

## Publish steps (in order)

1. Commit and push the three files to `main`:

   ```sh
   git add src/devices/SKILL.md src/apps/SKILL.md install-skills.sh
   git commit -m "feat: add inait-devices and inait-handoff agent skills with installer"
   git push origin main
   ```

2. Make the repository public (skills.sh indexes public repos only):

   ```sh
   gh repo edit anduimagui/inait --visibility public --accept-visibility-change-consequences
   ```

   This is a side effect — needs the repository owner's approval first.

3. Verify the skills CLI discovers them:

   ```sh
   npx skills add anduimagui/inait --list
   ```

   Install command for other machines:

   ```sh
   npx skills add anduimagui/inait --skill inait-devices -g -y
   npx skills add anduimagui/inait --skill inait-handoff -g -y
   ```

4. Add the `agent-skills` topic so the registry crawler finds the repo:

   ```sh
   gh repo edit anduimagui/inait --add-topic agent-skills
   ```

5. Check `https://skills.sh/anduimagui/inait`. If it returns 404 after the crawler pass, open a listing request issue in `vercel-labs/skills` naming the repository.

## Notes

- skills.sh scans any repo path for `SKILL.md` with `name` + `description` frontmatter, so `src/devices/` and `src/apps/` locations work without moving files.
- The frontmatter names (`inait-devices`, `inait-handoff`) are what users pass to `--skill`; folder names in the repo do not have to match.
