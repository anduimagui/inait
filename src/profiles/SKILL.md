---
name: inait-profiles
description: Launch an AI coding tool pinned to a specific device with one command via inait profiles — `inait <profile-slug>` — instead of walking the TUI. Use when the user asks to create, list, remove, or run an inait profile, or says "start claude on my macbook pro" and a profile fits.
---

# inait Profiles — One Command, One App, One Device

A profile pins an app (from the radar applications schema) to a device (from the devices
config), so a session starts without the TUI. All profiles live in the one config file,
`~/.cache/inait/config.json`, next to `devices` (see `src/config.ts`).

## Run

From the repository root:

```sh
bun src/tui/index.tsx <profile-slug>          # launch (real)
bun src/tui/index.tsx <profile-slug> --dry-run # print the resolved exec/ssh plan, change nothing
```

The first argument is treated as a profile slug when it is not an existing file/dir path
and not a flag; an existing directory still opens the TUI against it. `--dry-run` prints
the remote clone offer and the planned command without spawning anything.

## Manage (devices CLI)

```sh
bun src/devices/cli.ts profile list
bun src/devices/cli.ts profile add <slug> <app-slug> <device-slug> [--dir <path>]
bun src/devices/cli.ts profile remove <slug>
```

- `<device-slug>` must exist in the devices config (`bun src/devices/cli.ts list`).
- `<app-slug>` must exist in the radar applications cache (created by running the TUI once).
- `--dir` pins a working directory; without it the launch uses the current working directory.
- Re-adding an existing slug overwrites it.

## Code

- `src/profiles/index.ts` — `launchProfile(slug, {dryRun})` resolves the profile, app
  action, and device, then delegates to the shared `launchProvider` (`src/launch.ts`),
  so remote repo mapping, cloning, and `ssh -tt` behaviour are identical to the TUI.
- `src/tui/index.tsx` — entry point: profile arg → `launchProfile`, otherwise TUI.
- `src/devices/cli.ts` — profile CRUD commands shown above.

## Example

`pro-claude` exists: claude on the `macbook-pro` device (`ssh: macbook-pro-ts`).
On first launch for a repo not yet cloned on the device, inait offers to clone it
from the local `origin`; accept once and later launches attach directly.
