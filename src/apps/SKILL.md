---
name: inait-handoff
description: Launch an AI coding provider on a local or remote device through inait with provider-specific overrides, then hand the user back a command or URL to view the session they just started.
---

# inait Handoff — Provider Overrides And Session Handback

Use this skill when starting an AI coding session for a user — locally or over SSH — and the user needs a way back into that session afterwards: "start amp on the remote box", "open this repo in T3 Code on my homelab", "how do I check that session".

Device setup (`~/.cache/inait/config.json`) is covered by the `inait-devices` skill. This skill covers the launch itself and the handback.

## Launch

From the repository root:

```sh
bun src/devices/cli.ts launch <app-slug> [--dir <repo>] [--device <slug>] [--dry-run]
```

- `--device` defaults to `local`. Remote slugs must exist in the devices config.
- Always dry-run first when the outcome matters: it prints the resolved `exec:` line and any remote clone plan without touching anything.
- The launch workflow (`src/launch.ts`) is shared by the TUI and this CLI. It resolves the remote repo path, offers clone and install steps, then spawns the provider through `ssh -tt` so interactive CLIs keep their TTY.

## Provider overrides (`src/apps/<slug>/open.sh`)

For a `command` action, inait runs `src/apps/<slug>/open.sh` instead of the raw schema template when that file exists. The script runs **on the target device** (shipped over SSH as a base64 temp file, so quoting never breaks).

Contract:

```sh
open.sh <absolutePath> [launcherTemplate]
```

Existing overrides:

- `t3-code` — reconnects to a running T3 Code server (`t3 project add` + `t3 app`); on a headless server it opens the web origin from `~/.t3/userdata/server-runtime.json` instead of starting a second server (only one server per base dir is allowed).
- `amp`, `opencode` — pass-through hooks with the same contract.

Add an override only when the provider needs launch-specific behaviour, such as reusing a running server or rewriting the command.

## Hand back the session to the user

After a successful launch, tell the user how to see the session. Pick the first matching case:

1. **Interactive TUI/CLI session, remote device** — give the attach command:

   ```sh
   ssh -tt <alias> 'cd <remote-repo-path> && <provider-binary>'
   ```

   The remote repo path is printed by the launch (`Running <app> on <device> [<alias>]  (<dir>)`) and cached in `~/.cache/inait/remote-<host>.json`.

2. **Interactive session, local device**:

   ```sh
   cd <repo-path> && <provider-binary>
   ```

3. **Provider with a web surface** — point at the URL instead of a terminal:
   - `t3-code` (headless server): read `jq -r '.origin' ~/.t3/userdata/server-runtime.json` on the target device and give the user that URL (default `http://127.0.0.1:3773`).
   - `amp`: the session's thread is viewable at ampcode.com for the authenticated account.
   - `opencode`: sessions are resumable with `opencode` in the same directory, or shareable via the provider's own share command.

4. **Long-running headless agent** — the session keeps running on the remote machine. Give the user the `ssh -tt` attach command from case 1; attaching later shows the session's current state.

Always report: device and SSH alias, provider slug, repo path on that device, and the one attach command or URL.
