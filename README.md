# inait

TUI picker to open the current folder in one of the applications published in the
Raggle Radar applications schema.

```sh
inait [folder]
```

- Fetches the published applications from `https://www.raggle.co/radar.json`
  (cached for 10 minutes at `~/.cache/inait-radar.json`).
- fzf-selects among command launchers and path-based deeplinks
  (open-folder / new-session / fallback).
- Command launchers run with `{absolutePath}` substituted; deeplinks are
  URL-encoded and opened with `open`.
- Providers can override command handling with `src/<slug>/open.sh <absolutePath>
  <launcherTemplate>`. `src/t3-code/` connects to an already-running T3 Code
  server (`t3 project add` + `t3 app`, or the web origin when headless) instead
  of starting a second one.

Install: `alias inait='bash <repo-path>/open-in-app.sh'`

## Fullscreen TUI (`src/tui`)

OpenTUI replacement for the fzf picker (`bun run tui [folder]`):

- **↑/↓** — navigate the AI providers (fetched from the same radar.json, same
  10-min cache); **type to search** by name or slug, **backspace** to unfilter
- **←/→** — pick the device (`src/devices` config) to start it on
- **Enter** — launch the provider's default open-folder action (`cd {absolutePath} && <tool>`
  preferred, then any command launcher, then a deeplink). Remote devices launch
  through `ssh <host> --` (same absolute folder path assumed). Providers with
  `src/<slug>/open.sh` overrides are honoured.
- **q / Esc** — quit; the last chosen provider is remembered and sorted first.

Tests: `bun test src/tui` (uses the opentui test renderer, no terminal needed).

## Devices (`src/devices`)

Effect-based config for the machines inait can open a session on:
`~/.config/inait/devices.json` (`XDG_CONFIG_HOME` respected).

```sh
npm run devices -- init    # create an empty config
npm run devices -- hosts   # SSH aliases from ~/.ssh/config (skips globs/managed blocks)
npm run devices -- add <slug> <name> --ssh <alias> [--herdr <session>]
npm run devices -- list
npm run devices -- test    # 3s SSH probe per remote device
npm run devices -- path
```

Run with **node** (not bun — see CLAUDE.md). No devices are hardcoded — machines
are added through `add`, with `--ssh` aliases coming from the user's `~/.ssh/config`. Device entries live only in
`~/.config/inait/devices.json`. Tests: `npm test`.
