// Git operations shared by the TUI and devices CLI.
// GitHub credentials come from the local `gh` login and cross SSH only through
// stdin. Tokens never appear in arguments, logs, remote files, or the repo URL.
import { basename } from "node:path"
import { REMOTE_REPO_ROOTS, shellQuote, sshArgv } from "./tui/actions.ts"

export interface RemoteClonePlan {
  origin: string
  root: string
  target: string
}

/** Reads the local repository's origin URL. */
async function gitOrigin(dir: string): Promise<string | undefined> {
  const proc = Bun.spawn(["git", "-C", dir, "remote", "get-url", "origin"], { stdout: "pipe", stderr: "ignore" })
  const [output, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
  return code === 0 ? output.trim() || undefined : undefined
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
  const [origin, root] = await Promise.all([gitOrigin(dir), remoteCloneRoot(ssh)])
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
