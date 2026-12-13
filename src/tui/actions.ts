// Pure helpers to pick launch actions from the published Raggle Radar applications schema.
// Mirrors the filtering that open-in-app.sh did with jq.
import { INAIT_DIR, ensureDir, type Launcher, type Action, type Application } from "../config.ts"
import { basename, join } from "node:path"

export type { Launcher, Action, Application }

/** Dedicated control path: inait's ssh calls share one authenticated connection per host.
 *  The master is reused for 10 minutes. On macOS, UseKeychain also stores
 *  and retrieves key passphrases, so authentication survives agent restarts.
 *  Windows OpenSSH has no ControlMaster — skip muxing there (keys are handled by the agent). */
export const SSH_MUX = process.platform === "win32" ? [] : [
  "-o", "ControlMaster=auto",
  "-o", `ControlPath=${join(INAIT_DIR, "ssh-%r@%h-%p")}`,
  "-o", "ControlPersist=600",
  "-o", "AddKeysToAgent=yes",
  ...(process.platform === "darwin" ? ["-o", "UseKeychain=yes"] : []),
]

/** Interactive sessions own a direct connection: when a tty session starts the shared master
 *  (ControlPersist backgrounds it), the session dies with 255 under output-capturing wrappers like `al`. */
export const SSH_DIRECT = process.platform === "win32" ? [] : [
  "-o", "ControlMaster=no",
  "-o", "ControlPath=none",
  ...SSH_MUX.slice(6),
]

/** ssh argv for a remote `bash -lc` script; tty adds -tt for interactive CLIs. */
export function sshArgv(ssh: string, script: string, tty = false): string[] {
  return ["ssh", ...(tty ? ["-tt", ...SSH_DIRECT] : SSH_MUX), ssh, `bash -lc ${shellQuote(REMOTE_PATH_FIX + script)}`]
}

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
  id?: string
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
  return `'${s.replaceAll("'", "'\\''")}'`
}

// Remote shells (especially macOS over ssh) often lack homebrew/npm global
// bins in PATH — add the common tool locations to every remote script.
export const REMOTE_PATH_FIX = 'PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.bun/bin:$HOME/.local/bin:$HOME/.local/share/mise/shims:$PATH"; export PATH; '

/** argv to run an action for a device. Remote devices are reached via ssh.
 *  `suffix` is appended to the command template, pre-quoted by the caller. */
export function launchArgv(action: Action, dir: string, ssh?: string, suffix?: string, fresh?: boolean): string[] {
  if (action.kind === "deeplink") return ["open", fetchUrl(action.template, dir)]
  const cmd = action.template.replace("{absolutePath}", dir) + (suffix ? ` ${suffix}` : "")
  // bash -lc: login shell picks up /etc/paths (homebrew etc.) over ssh;
  // tty (-tt) forces a remote TTY so interactive CLIs (claude etc.) don't drop
  // into print mode and hang waiting on stdin.
  return ssh ? sshArgv(ssh, tmuxWrap(cmd, dir, fresh), true) : ["bash", "-c", cmd]
}

/** tmux session name for a repo dir: inait-<basename>, non-alphanumerics dashed. */
export function tmuxSessionName(dir: string): string {
  return "inait-" + dir.replace(/[^A-Za-z0-9_-]/g, "-")
}

/** Wraps a remote command in tmux so sessions survive disconnects. Falls back to
 *  the bare command when tmux is not installed on the device. Default attaches to
 *  an existing session with that name; `fresh` always kills it and starts a new one. */
export function tmuxWrap(cmd: string, dir: string, fresh?: boolean): string {
  const name = tmuxSessionName(dir)
  const q = shellQuote(name)
  return (
    `if command -v tmux >/dev/null; then${fresh ? ` tmux kill-session -t ${q} 2>/dev/null;` : ""} tmux new-session ${fresh ? "" : "-A "}-s ${q} bash -lc ${shellQuote(cmd)}; else ${cmd}; fi`
  )
}

/** Providers whose interactive sessions support remote control (phone access). */
export const REMOTE_CONTROL_FLAG: Record<string, string> = { claude: "--remote-control" }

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
  const remote = (script: string) => sshArgv(ssh!, script, true)
  const probe = ssh
    ? remote(`command -v ${binary} >/dev/null`)
    : ["bash", "-c", `command -v ${binary} >/dev/null`]
  return { binary, probe }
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
  return ssh ? sshArgv(ssh, cmd, true) : ["bash", "-lc", cmd]
}
