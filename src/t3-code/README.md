# t3-code provider

T3 Code only allows one server per base dir — starting a second one fails with:

```
A T3 Code server is already running for /Users/you/.t3 (pid N, http://127.0.0.1:3773).
```

`open.sh` handles that instead of running the schema launcher blindly:

- **Server already running** (`~/.t3/userdata/server-runtime.json` exists and a
  `t3 serve` process is alive):
  1. `  1. `t3 project add <dir>` — registers the folder as a project (no-op if already added).
  2. `t3 app <dir>` — opens it in the running desktop app.
  3. If no desktop app is reachable (headless server), opens the server's web
     `origin` from `server-runtime.json` in the browser.
- **No server running**: executes the schema launcher template
  (`cd <dir> && t3 --auto-bootstrap-project-from-cwd`).

## Usage

```sh
open.sh <absolutePath> [launcherTemplate]
```

Called automatically by `../../open-in-app.sh` for any `t3-code` command action.

## Limitation

Only the default `~/.t3` base dir is detected; servers started with a custom
`--base-dir` are not seen.
