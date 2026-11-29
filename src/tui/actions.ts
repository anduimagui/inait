// Pure helpers to pick launch actions from the published Raggle Radar applications schema.
// Mirrors the filtering that open-in-app.sh did with jq.
import { INAIT_DIR, ensureDir } from "../config.ts"
import { basename, join } from "node:path"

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

/** ssh argv for a remote `bash -lc` script; tty adds -tt for interactive CLIs. */
export function sshArgv(ssh: string, script: string, tty = false): string[] {
  return ["ssh", ...(tty ? ["-tt"] : []), ...SSH_MUX, ssh, `bash -lc ${shellQuote(REMOTE_PATH_FIX + script)}`]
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

/** argv to run an action for a device. Remote devices are reached via ssh. */
export function launchArgv(action: Action, dir: string, ssh?: string): string[] {
  if (action.kind === "deeplink") return ["open", fetchUrl(action.template, dir)]
  const cmd = action.template.replace("{absolutePath}", dir)
  // bash -lc: login shell picks up /etc/paths (homebrew etc.) over ssh;
  // tty (-tt) forces a remote TTY so interactive CLIs (claude etc.) don't drop
  // into print mode and hang waiting on stdin.
  return ssh ? sshArgv(ssh, cmd, true) : ["bash", "-c", cmd]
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
  const remote = (script: string) => sshArgv(ssh!, script, true)
  const probe = ssh
    ? remote(`command -v ${binary} >/dev/null`)
    : ["bash", "-c", `command -v ${binary} >/dev/null`]
  return { binary, probe }
}

/** Common clone roots searched on remote machines when mapping a local repo dir. */
export const REMOTE_REPO_ROOTS = [
  "$HOME/LOCAL/Github", "$HOME/Documents/GitHub", "$HOME/GitHub", "$HOME/git",
  "$HOME/src", "$HOME/repos", "$HOME/code", "$HOME/dev", "$HOME/Projects", "$HOME/projects",
]

/** Remote shell script: echo the first complete git checkout of `repo`, preferring `cached`. */
export function remoteFindScript(repo: string, cached?: string): string {
  const search =
    `for root in ${REMOTE_REPO_ROOTS.join(" ")}; do ` +
    `[ -d "$root" ] || continue; ` +
    `p=$(find "$root" -maxdepth 3 -type d -name ${shellQuote(repo)} -exec sh -c 'git -C "$1" rev-parse --verify HEAD >/dev/null 2>&1' _ '{}' ';' -print -quit 2>/dev/null); ` +
    `[ -n "$p" ] && echo "$p" && break; done`
  return cached
    ? `if git -C ${shellQuote(cached)} rev-parse --verify HEAD >/dev/null 2>&1; then echo ${shellQuote(cached)}; else ${search}; fi`
    : search
}

/** Finds where `dir`'s repo is cloned on a remote device; caches the hit per host. */
export async function remoteRepoDir(dir: string, ssh: string): Promise<string | undefined> {
  ensureDir()
  const repo = basename(dir)
  const cacheFile = join(INAIT_DIR, `remote-${ssh.replaceAll(/[^\w.-]/g, "_")}.json`)
  const cache: Record<string, string> = await Bun.file(cacheFile).json().catch(() => ({}))
  const proc = Bun.spawn(sshArgv(ssh, remoteFindScript(repo, cache[repo])), { stdout: "pipe", stderr: "ignore" })
  const found = (await new Response(proc.stdout).text()).trim().split("\n")[0] || undefined
  if (found && found !== cache[repo]) {
    cache[repo] = found
    await Bun.write(cacheFile, JSON.stringify(cache, null, 2) + "\n")
  }
  return found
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
