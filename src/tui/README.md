# inait TUI

Fullscreen OpenTUI replacement for `open-in-app.sh`.

```sh
bun src/tui/index.tsx [dir]
```

- **↑/↓** — navigate the AI providers from the published Raggle Radar applications schema
  (https://www.raggle.co/radar.json, cached 10 min at `~/.cache/inait-radar.json`)
- **←/→** — pick the device (from `~/.config/inait/devices.json`, the `src/devices` CLI config) to start it on
- **Enter** — launch the provider's default open-folder action (prefer `cd {absolutePath} && <tool>` commands,
  falls back to any command launcher, then a deeplink). The last chosen provider is remembered and sorted first.
- **q / Esc** — quit

Remote devices launch through `ssh <host> --` assuming the same absolute folder path exists there.
Providers with a `src/<slug>/open.sh` override are not yet honoured from the TUI (the shell script still is).
