---
name: inait-devices
description: Set up and manage the inait devices config so a user can hand off AI coding sessions to local or remote machines, including choosing the preferred provider and returning the attach command for the started session.
---

# inait Devices — Setup For Handoffs

Use this skill when a user wants to start an AI coding session on another machine (or locally) and come back to it later — "set up my devices", "add my studio machine", "run a handoff on my homelab box", "which provider should I use", "how do I see that session".

inait keeps all device state in one file: `~/.cache/inait/config.json`. There is nothing else to configure.

## Prerequisites

- [Bun](https://bun.sh) and this repository checked out. Every command below runs from the repository root.
- For remote devices: an SSH alias the user can already authenticate with, defined in `~/.ssh/config`. inait never stores passwords or keys.

## Device setup recipe

Run from the repository root:

```sh
bun src/devices/cli.ts init     # create an empty config (safe: never overwrites)
bun src/devices/cli.ts hosts    # list SSH aliases from ~/.ssh/config
bun src/devices/cli.ts add <slug> <name> --ssh <alias>
bun src/devices/cli.ts list     # confirm
bun src/devices/cli.ts test     # 3s SSH probe per remote device
bun src/devices/cli.ts path     # print the config path
```

- `slug` must match `[a-z0-9-]+` (for example `homelab`, `studio`).
- Omit `--ssh` for the user's own machine; slug `local` is implicit and needs no entry.
- A device entry can also carry `--herdr <session>` to name a Herdr workspace on that machine.

Verify the result: `test` prints `reachable` for every remote device. Do not hand off to a device that shows `unreachable`; fix SSH first (check `ssh <alias> echo ok` works in BatchMode).

## Preferred provider

Two places decide which provider a session uses:

1. **TUI default**: the file `~/.cache/inait/last-provider` holds one slug. The TUI sorts that provider first. Set it with:

   ```sh
   echo "claude" > ~/.cache/inait/last-provider
   ```

2. **Headless launch**: the slug is a direct argument, so a handoff does not depend on the TUI at all:

   ```sh
   bun src/devices/cli.ts launch claude --device studio --dir /path/to/repo
   ```

Valid slugs come from the published applications schema, cached at `~/.cache/inait/radar.json`. Common provider binaries: `claude`, `codex`, `gemini`, `opencode`, `amp`, `t3-code`.

## Handoff workflow (remote machine)

1. **Check the device**: `bun src/devices/cli.ts test`.
2. **Preview the launch** without side effects:

   ```sh
   bun src/devices/cli.ts launch <app-slug> --device <slug> --dir <repo> --dry-run
   ```

   The dry run prints the exact `exec:` argv and, when the repo is not cloned on the remote, the clone plan.
3. **Run the real launch** without `--dry-run`. inait then automatically:
   - searches the remote for the repo clone (`~/LOCAL/Github`, `~/Documents/GitHub`, `~/GitHub`, `~/git`, `~/src`, `~/repos`, `~/code`, `~/dev`, `~/Projects`, `~/projects`) and caches the hit per host;
   - offers to clone the local `origin` into the first existing remote clone root if no clone exists (uses the local `gh` token over SSH stdin; the token never appears in argv or logs);
   - detects a missing provider binary on the target and offers `npm install -g <package>` over SSH. Known packages: `claude` → `@anthropic-ai/claude-code`, `opencode` → `opencode-ai`, `codex` → `@openai/codex`, `gemini` → `@google/gemini-cli`.
4. **Hand back the attach command** so the user can see the session. The launch terminal holds the live session, but the user may want to attach from their own terminal later. Give them:

   ```sh
   ssh -tt <alias> 'cd <remote-repo-path> && <provider-binary>'
   ```

   For the local device, drop the ssh part:

   ```sh
   cd <repo-path> && <provider-binary>
   ```

Report to the user: which device, which provider, the repo path on that device, and the attach command above.

## SSH gotchas learned the hard way

- **Keychain blocks headless SSH auth on macOS targets**: a provider login done in a local terminal does NOT work over non-interactive SSH. For `claude`, either run `/login` inside `ssh -tt` (approve the Keychain prompt on the target's screen) or run `claude setup-token` locally on the target and inject `CLAUDE_CODE_OAUTH_TOKEN` via Deadbolt.
- **PATH differs over SSH**: homebrew (`/opt/homebrew/bin`) and nvm binaries are often missing from non-interactive SSH PATH. Probe with a fallback: `BIN=$(command -v <provider> || echo /opt/homebrew/bin/<provider>)`.
- **Providers probe differently**: `claude -p "..."` vs `opencode run "..."`. `t3-code` cannot be probed headlessly at all (it is a browser-session runner).
- **Username mismatches break the alias silently**: the alias's `User` must match the target's real account name (they differ per machine here: `andrewmagu`, `andrewmaguire`). Symptom: `Permission denied (publickey,…)` even though the key is in `authorized_keys`.
- **Key passphrase + agent**: after adding a passphrase to a key, `ssh-add --apple-use-keychain ~/.ssh/id_ed25519` is required before BatchMode SSH works again.
- **Host key verification**: `ssh-keyscan <ip> >> ~/.ssh/known_hosts` removes the interactive prompt that otherwise breaks BatchMode probes.
