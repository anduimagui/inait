// Pure helpers to pick launch actions from the published Raggle Radar applications schema.
// Mirrors the filtering that open-in-app.sh did with jq.

export interface Launcher {
  id: string
  kind: string
  intent?: string
  urlTemplate: string
  variables?: { key: string }[]
}

export interface Application {
  slug: string
  name: string
  launchers?: Launcher[]
  deeplinks?: Launcher[]
}

export interface Action {
  kind: "command" | "deeplink"
  template: string // urlTemplate, {absolutePath} placeholder
}

const onlyAbsolutePath = (l: Launcher) =>
  l.intent !== "resume-session" &&
  (l.variables ?? []).map((v) => v.key).sort().join(",") === "absolutePath"

/** All eligible open-folder actions for an application (commands first, then deeplinks). */
export function actionRows(app: Application): (Action & { id: string })[] {
  return [
    ...(app.launchers ?? []).filter((l) => l.kind === "command" && onlyAbsolutePath(l)),
    ...(app.deeplinks ?? []).filter(onlyAbsolutePath),
  ].map((l) => ({ id: l.id, kind: l.kind as Action["kind"], template: l.urlTemplate }))
}

/** Default action per provider: prefer `cd {absolutePath} && ...` command, then any command, then a deeplink. */
export function defaultAction(app: Application): Action | undefined {
  const rows = actionRows(app)
  return (
    rows.find((r) => r.kind === "command" && r.template.startsWith("cd {absolutePath} && ")) ??
    rows.find((r) => r.kind === "command") ??
    rows[0]
  )
}

export function fetchUrl(template: string, dir: string): string {
  return template.replace("{absolutePath}", encodeURIComponent(dir))
}

/** POSIX single-quote a string for passing through a remote login shell (ssh re-tokenizes argv). */
export function shellQuote(s: string): string {
  return `'${s.replaceAll("'", `'\''`)}'`
}

// Remote shells (especially macOS over ssh) often lack homebrew/npm global
// bins in PATH — add the common tool locations to every remote script.
export const REMOTE_PATH_FIX = 'PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.bun/bin:$HOME/.local/bin:$HOME/.local/share/mise/shims:$PATH"; export PATH; '

/** argv to run an action for a device. Remote devices are reached via ssh (same absolute path assumed). */
export function launchArgv(action: Action, dir: string, ssh?: string): string[] {
  if (action.kind === "deeplink") return ["open", fetchUrl(action.template, dir)]
  const cmd = action.template.replace("{absolutePath}", dir)
  // ssh re-assembles argv into a remote shell command line, so the bash -c
  // argument must be quoted or the remote shell splits it again.
  // bash -lc: login shell picks up /etc/paths (homebrew etc.) over ssh
  // -tt forces a remote TTY so interactive CLIs (claude etc.) don't drop into
  // print mode and hang waiting on stdin.
  return ssh ? ["ssh", "-tt", ssh, `bash -lc ${shellQuote(REMOTE_PATH_FIX + cmd)}`] : ["bash", "-c", cmd]
}

/** The binary a command action runs first (e.g. `claude` from `cd {x} && claude`). */
export function commandBinary(template: string): string | undefined {
  if (template.startsWith("cd {absolutePath} && ")) {
    return template.slice("cd {absolutePath} && ".length).split(/\s+/)[0]
  }
  return undefined
}

/** Probes a binary on the target device: {ok, hint}. Hint names the tool and how to install it. */
export function missingCheck(action: Action, dir: string, ssh?: string): { binary: string; probe: string[] } | undefined {
  if (action.kind !== "command") return undefined
  const binary = commandBinary(action.template)
  if (!binary) return undefined
  const remote = (script: string) => ["ssh", "-tt", ssh!, `bash -lc ${shellQuote(REMOTE_PATH_FIX + script)}`]
  const probe = ssh
    ? remote(`command -v ${binary} >/dev/null`)
    : ["bash", "-c", `command -v ${binary} >/dev/null`]
  return { binary, probe }
}

/** Checks the folder exists on a remote device. */
export function remoteDirCheck(dir: string, ssh: string): string[] {
  return ["ssh", ssh, `bash -lc ${shellQuote(REMOTE_PATH_FIX + `test -d ${dir}`)}`]
}

/** Maps a local repo dir onto a device that mirrors ~/Documents/GitHub at a different base. */
export function remoteDir(dir: string, dev: { ssh?: string; remoteBase?: string }): string {
  if (!dev.remoteBase) return dir
  const localBase = `${process.env.HOME}/Documents/GitHub`
  return dir.startsWith(localBase + "/")
    ? dev.remoteBase.replace(/\/$/, "") + dir.slice(localBase.length)
    : dir
}


/** npm package names where the binary name is not the package name. */
export const INSTALL_PACKAGES: Record<string, string> = {
  claude: "@anthropic-ai/claude-code",
  opencode: "opencode-ai",
  codex: "@openai/codex",
  gemini: "@google/gemini-cli",
}

export function installPackage(binary: string): string {
  return INSTALL_PACKAGES[binary] ?? binary
}

/** npm install of the tool's package on the target device (ssh -tt keeps interactive installers working). */
export function installArgv(binary: string, ssh?: string): string[] {
  const cmd = `npm install -g ${installPackage(binary)}`
  return ssh
    ? ["ssh", "-tt", ssh, `bash -lc ${shellQuote(REMOTE_PATH_FIX + cmd)}`]
    : ["bash", "-lc", cmd]
}
