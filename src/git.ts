// Git operations shared by the TUI and devices CLI.
// GitHub credentials come from the local `gh` login and cross SSH only through
// stdin. Tokens never appear in arguments, logs, remote files, or the repo URL.
import { basename } from "node:path"
import { shellQuote, sshArgv } from "./tui/actions.ts"
import { loadConfig, saveConfig } from "./config.ts"

export interface RemoteClonePlan {
  origin: string
  root: string
  target: string
}

/** Common clone roots searched on remote machines when mapping a local repo dir. */
export const REMOTE_REPO_ROOTS = [
  "$HOME/LOCAL/Github", "$HOME/Documents/GitHub", "$HOME/GitHub", "$HOME/git",
  "$HOME/src", "$HOME/repos", "$HOME/code", "$HOME/dev", "$HOME/Projects", "$HOME/projects",
]

/** Nearest enclosing git checkout (walks up past nested folders); falls back to `dir` itself. */
export async function gitRepoRoot(dir: string): Promise<string> {
  const proc = Bun.spawn(["git", "-C", dir, "rev-parse", "--show-toplevel"], { stdout: "pipe", stderr: "ignore" })
  const [output, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
  return code === 0 ? output.trim() || dir : dir
}

/** Extracts `owner/repo` from a git remote URL (https or ssh); undefined when unrecognized. */
export function repoSlugFromUrl(url: string): string | undefined {
  const match = url.match(/[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/)
  return match ? `${match[1]}/${match[2]}` : undefined
}

/** True when `dir` sits inside any git worktree. */
export async function gitInside(dir: string): Promise<boolean> {
  const proc = Bun.spawn(["git", "-C", dir, "rev-parse", "--is-inside-work-tree"], { stdout: "ignore", stderr: "ignore" })
  return (await proc.exited) === 0
}

/** Reads the local repository's origin URL. */
export async function localGitOrigin(dir: string): Promise<string | undefined> {
  const proc = Bun.spawn(["git", "-C", dir, "remote", "get-url", "origin"], { stdout: "pipe", stderr: "ignore" })
  const [output, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
  return code === 0 ? output.trim() || undefined : undefined
}

/** Remote shell script: echo the first complete git checkout whose origin matches `slug`
 *  (falls back to matching the directory name `repo`), preferring `cached`. */
export function remoteFindScript(repo: string, cached?: string, slug?: string): string {
  const search =
    `for root in ${REMOTE_REPO_ROOTS.join(" ")}; do ` +
    `[ -d "$root" ] || continue; ` +
    `p=$(find "$root" -maxdepth 4 -name .git -type d 2>/dev/null | while read -r g; do ` +
    `d=$(dirname "$g"); git -C "$d" rev-parse --verify HEAD >/dev/null 2>&1 || continue; ` +
    `u=$(git -C "$d" config --get remote.origin.url 2>/dev/null); ` +
    // macOS 26's rebuilt bash 3.2 cannot parse `case` inside $(...); use if/grep
    (slug
      // exact owner/repo match: slug must start the final path segment and end the URL (ssh URLs use `:`, https use `/`)
      ? `if echo "$u" | grep -Eq "[/:]${slug}(\\.git)?$"; then echo "$d"; break; fi; `
      : `if [ "$(basename "$d")" = ${shellQuote(repo)} ]; then echo "$d"; break; fi; `) +
    `done); ` +
    `[ -n "$p" ] && echo "$p" && break; done`
  return cached
    ? `if git -C ${shellQuote(cached)} rev-parse --verify HEAD >/dev/null 2>&1; then echo ${shellQuote(cached)}; else ${search}; fi`
    : search
}

/** Remote shell: prints the dir's git origin URL (empty when absent). */
function remoteOriginScript(dir: string): string {
  return `git -C ${shellQuote(dir)} config --get remote.origin.url`
}

/** Finds where `dir`'s repo is cloned on a remote device; caches the hit per host in config.json. */
export async function remoteRepoDir(dir: string, ssh: string): Promise<string | undefined> {
  const repo = basename(dir)
  const slug = repoSlugFromUrl((await localGitOrigin(dir)) ?? "")
  const match = slug
    // exact owner/repo match: final path segment ends in slug or slug.git (ssh URLs use `:`, https use `/`)
    ? (origin: string | undefined) =>
        !!origin && new RegExp(`[/:]${slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\.git)?$`).test(origin)
    : (origin: string | undefined) => origin === undefined && false // basename matching handled by the search script
  const config = await loadConfig()
  const cache = config.repoDirs?.[ssh] ?? {}
  const cached = cache[repo]
  // never trust a cached hit blindly: stale mappings (moved/renamed repos) must re-verify
  if (cached) {
    const proc = Bun.spawn(sshArgv(ssh, remoteOriginScript(cached)), { stdout: "pipe", stderr: "ignore" })
    const [origin, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
    if (code === 0 && match(origin.trim())) return cached
  }
  const proc = Bun.spawn(sshArgv(ssh, remoteFindScript(repo, undefined, slug)), { stdout: "pipe", stderr: "ignore" })
  const found = (await new Response(proc.stdout).text()).trim().split("\n")[0] || undefined
  if (found && found !== cached) {
    await saveConfig({ ...config, repoDirs: { ...(config.repoDirs ?? {}), [ssh]: { ...cache, [repo]: found } } })
  }
  return found
}

/** Uses the first existing remote clone root; defaults to ~/LOCAL/Github. */
async function remoteCloneRoot(ssh: string): Promise<string> {
  const script =
    `for root in ${REMOTE_REPO_ROOTS.join(" ")}; do ` +
    `[ -d "$root" ] && echo "$root" && exit 0; done; ` +
    `echo "$HOME/LOCAL/Github"`
  const proc = Bun.spawn(sshArgv(ssh, script), { stdout: "pipe", stderr: "ignore" })
  const output = (await new Response(proc.stdout).text()).trim().split("\n")[0]
  return output || "$HOME/LOCAL/Github"
}

export async function planRemoteClone(dir: string, ssh: string): Promise<RemoteClonePlan> {
  const [origin, root] = await Promise.all([localGitOrigin(dir), remoteCloneRoot(ssh)])
  if (!origin) throw new Error("Local repository has no `origin` remote.")
  return { origin, root, target: `${root}/${basename(dir)}` }
}

/** Reads the local GitHub CLI token without sending it to stdout or stderr. */
async function gitHubToken(): Promise<string | undefined> {
  const proc = Bun.spawn(["gh", "auth", "token"], { stdout: "pipe", stderr: "ignore" })
  const [output, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
  return code === 0 ? output.trim() || undefined : undefined
}

/** Clones through the existing local GitHub CLI login. Never waits for a Git password prompt. */
export async function cloneRemoteRepository(plan: RemoteClonePlan, ssh: string): Promise<number> {
  if (!plan.origin.startsWith("https://github.com/")) {
    console.error("\x1b[1;31m✗ automatic clone requires an HTTPS GitHub origin\x1b[0m")
    return 1
  }
  const token = await gitHubToken()
  if (!token) {
    console.error("\x1b[1;31m✗ no local GitHub CLI login found\x1b[0m — run: gh auth login")
    return 1
  }

  const target = shellQuote(plan.target)
  const cleanup =
    `if [ -d ${target}/.git ] && ! git -C ${target} rev-parse --verify HEAD >/dev/null 2>&1; then ` +
    `if [ -z "$(find ${target} -mindepth 1 -maxdepth 1 ! -name .git -print -quit)" ]; then ` +
    `rm -rf -- ${target}/.git; ` +
    `else echo "Cannot replace a partial checkout that contains working files" >&2; exit 1; fi; fi`
  const credential = `'!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'`
  const script =
    `set -e; set +x; IFS= read -r GH_TOKEN; export GH_TOKEN; ` +
    `${cleanup}; mkdir -p ${shellQuote(plan.root)}; ` +
    `GIT_TERMINAL_PROMPT=0 git -c credential.helper=${credential} clone -- ${shellQuote(plan.origin)} ${target}`

  // No TTY: the token must not be echoed. stdin carries one line, then closes.
  const proc = Bun.spawn(sshArgv(ssh, script), { stdin: "pipe", stdout: "inherit", stderr: "inherit" })
  proc.stdin.write(token + "\n")
  proc.stdin.end()
  return proc.exited
}
