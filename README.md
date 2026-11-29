# inait

Fullscreen TUI picker to open the current folder in one of the applications
published in the Raggle Radar applications schema.

```sh
inait [folder]      # after running ./install.sh, or: bun run tui [folder]
```

- Fetches the published applications from `https://www.raggle.co/radar.json`
  (cached for 10 minutes at `~/.cache/inait/radar.json`).
- Providers can override command handling with `src/apps/<slug>/open.sh <absolutePath>
  <launcherTemplate>`. `src/apps/t3-code/` connects to an already-running T3 Code
  server (`t3 project add` + `t3 app`, or the web origin when headless) instead
  of starting a second one.

## Install

```sh
./install.sh    # writes ~/.local/bin/inait → the TUI launcher (bun install included)
```


## TUI (`src/tui`)

- **↑/↓** — navigate the AI providers (fetched from the same radar.json, same
  10-min cache); **type to search** by name or slug, **backspace** to unfilter
- **←/→** — pick the device (`src/devices` config) to start it on
- **Enter** — launch the provider's default open-folder action (`cd {absolutePath} && <tool>`
  preferred, then any command launcher, then a deeplink). Remote devices launch
  through `ssh -tt <host>` over a multiplexed connection reused for 10 minutes.
  On macOS, key passphrases are stored in and read from the keychain after approval.
  The repo's clone is found on the device automatically by searching common
  clone roots (~/LOCAL/Github, ~/Documents/GitHub, ~/src, …) and cached per host.
  If no clone exists, both interfaces offer to clone the local `origin` into
  the first existing remote clone root before launch.
  Missing tools on the target device are detected first and can be installed
  over SSH from a y/N prompt. Providers with `src/apps/<slug>/open.sh` overrides
  are honoured.
- **q / Esc** — quit; the last chosen provider is remembered and sorted first.

Tests: `bun test src/tui` (uses the opentui test renderer, no terminal needed).

## Devices (`src/devices`)

Config for the machines inait can open a session on. One folder, one config file:
`~/.cache/inait/config.json` (all platforms — Linux, macOS, Windows).

```sh
npm run devices -- init    # create an empty config
npm run devices -- hosts   # SSH aliases from ~/.ssh/config (skips globs/managed blocks)
npm run devices -- add <slug> <name> --ssh <alias> [--herdr <session>]
npm run devices -- list
npm run devices -- test    # 3s SSH probe per remote device
npm run devices -- path
```

Run with **bun** (the launch path shares the TUI's Bun-based helpers). No devices are hardcoded — machines
are added through `add`, with `--ssh` aliases coming from the user's `~/.ssh/config`. Device entries live only in
`~/.cache/inait/config.json`. Tests: `npm test`.
