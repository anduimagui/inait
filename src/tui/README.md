# inait TUI

Fullscreen OpenTUI replacement for `open-in-app.sh`.

```sh
bun src/tui/index.tsx [dir]
```

- **↑/↓** — navigate the AI providers from the published Raggle Radar applications schema
  (https://www.raggle.co/radar.json, cached 10 min at `~/.cache/inait/radar.json`)
- **←/→** — pick the device (from `~/.cache/inait/config.json`) to start it on
- **Enter** — launch the provider's default open-folder action (prefer `cd {absolutePath} && <tool>` commands,
  falls back to any command launcher, then a deeplink). The last chosen provider is remembered and sorted first.
- **q / Esc** — quit

Remote devices launch over a multiplexed SSH connection reused for 10 minutes, with macOS
keychain support for key passphrases. The shared workflow in `src/launch.ts` finds the repository
on the device, offers to clone the local `origin` if it is missing, checks the provider
binary, and honours `src/apps/<slug>/open.sh` overrides. The devices CLI uses the same workflow.
