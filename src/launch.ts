// The single launch workflow shared by the TUI and the headless devices CLI.
// Entry points select inputs and manage their interface; this function does the rest.
import { basename } from "node:path"
import { fileURLToPath } from "node:url"
import type { DeviceInfo } from "./config.ts"
import { cloneRemoteRepository, gitInside, gitRepoRoot, planRemoteClone, REMOTE_REPO_ROOTS, remoteRepoDir } from "./git.ts"
import { shellQuote, sshArgv } from "./tui/actions.ts"
import {
  installArgv,
  installPackage,
  launchArgv,
  missingCheck,
  REMOTE_CONTROL_FLAG,
  tmuxSessionName,
  type Action,
  type Application,
} from "./tui/actions.ts"
import { askYesNo, runInherit } from "./tui/install.ts"

export interface LaunchRequest {
  app?: Application
  action?: Action
  dir: string
  device: DeviceInfo
  dryRun?: boolean
  prompt?: string // optional initial prompt/query for the provider
  cont?: boolean // resume the most recent session in dir
  shell?: boolean // open an ssh shell in the mapped folder instead of any provider
}

/** Remote shell that installs Node.js+npm via apt (sudo when not root); fails loudly elsewhere. */
export function nodeBootstrapCmd(where: string): string {
  return (
    `if [ "$(id -u)" = 0 ]; then SUDO=""; else SUDO="sudo"; fi; ` +
    `command -v apt-get >/dev/null || { echo "no apt-get: install Node.js manually on ${where}" >&2; exit 1; }; ` +
    "$SUDO apt-get update -qq && $SUDO apt-get install -y nodejs npm"
  )
}

export async function launchProvider(opts: LaunchRequest): Promise<number> {
  let { dir } = opts
  const { app, action, device, dryRun = false, prompt, cont = false, shell = false } = opts
  const ssh = device.ssh
  // Fallback for `--shell` when no repo mapping applies (not a repo, no origin, or declined):
  // land in the remote home so "ssh into the device" always works.
  const plainShell = () => runInherit(sshArgv(ssh!, "exec bash -l", true))
  // Nested folder inside a repo (no own .git): map the whole repo, then re-enter the subfolder remotely.
  let mapped = false
  if (ssh && (await gitInside(dir))) {
    const repoRoot = await gitRepoRoot(dir)
    const rel = repoRoot !== dir ? dir.slice(repoRoot.length + 1) : ""
    let found = await remoteRepoDir(repoRoot, ssh)
    if (!found) {
      const repo = basename(repoRoot)
      let plan
      try {
        plan = await planRemoteClone(repoRoot, ssh)
      } catch (error) {
        if (!shell) {
          console.error(`\x1b[1;31m✗ cannot clone automatically:\x1b[0m ${error instanceof Error ? error.message : error}`)
          return 1
        }
        plan = undefined
      }
      if (plan) {
        const { origin, target } = plan
        const roots = REMOTE_REPO_ROOTS.map((r) => r.replace("$HOME", "~"))
        console.log(
          `No clone of \`${repo}\` found on ${ssh}.\n` +
          `  Searched:\n` +
          `    ${roots.slice(0, 4).join(" ")}\n` +
          `    ${roots.slice(4).join(" ")}`,
        )
        if (!origin) {
          if (!shell) {
            console.error(`\x1b[1;31m✗ cannot clone automatically:\x1b[0m local repository has no \`origin\` remote.`)
            return 1
          }
          plan = undefined
        }
      }
      if (plan && !dryRun) {
        const { origin, target } = plan
        if (!(await askYesNo(`\n  Origin: ${origin}\n  Target: ${ssh}:${target}\n\n  Clone this repository now?`))) {
          console.error(shell
            ? `  Clone declined — opening a shell in the home folder on ${ssh}.`
            : `  Clone declined. Clone or sync the repository on ${ssh}, then retry.`)
          if (!shell) return 1
          return plainShell()
        }
      }
      if (plan) {
        const { origin, target } = plan
        if (dryRun) {
          console.log(`Would offer to clone:\n  Origin: ${origin}\n  Target: ${ssh}:${target}`)
          console.log("dry-run ok")
          return 0
        }
        console.log(`\x1b[1;36m→ Cloning into ${ssh}:${target}\x1b[0m`)
        const code = await cloneRemoteRepository(plan, ssh)
        if (code !== 0) {
          console.error(`\x1b[1;31m✗ clone failed (exit ${code})\x1b[0m`)
          return code
        }
        found = await remoteRepoDir(repoRoot, ssh)
        if (!found) {
          console.error(`\x1b[1;31m✗ clone finished, but ${target} was not found on ${ssh}\x1b[0m`)
          return 1
        }
        console.log(`\x1b[1;32m✓ Repository cloned on ${ssh}\x1b[0m`)
      }
    }
    if (found) {
      dir = rel ? `${found}/${rel}` : found
      mapped = true
    }
  }

  // `--shell`: just land in the (mapped) folder — no provider, no install checks.
  if (opts.shell) {
    if (!ssh) {
      console.log(dir)
      return 0
    }
    const remoteDir = mapped ? dir : "~"
    if (dryRun) {
      console.log(`Would shell into ${ssh}:${remoteDir}`)
      console.log("dry-run ok")
      return 0
    }
    console.log(`\x1b[1;36m→ Shell on ${device.name} [${ssh}]\x1b[0m  (${remoteDir})`)
    if (!mapped) return plainShell()
    return runInherit(sshArgv(ssh, `cd ${shellQuote(dir)} && exec bash -l`, true))
  }

  console.log(`\x1b[1;36m→ Running ${app!.name} on ${device.name}${ssh ? ` [${ssh}]` : ""}\x1b[0m  (${dir})`)
  console.log(`\x1b[2m  ${action!.kind}: ${action!.template}\x1b[0m`)

  // command suffix: remote-control flag, session resume, initial prompt.
  // Claude Code default is a fresh session (new tmux + no -c); --continue resumes.
  const fresh = app!.slug === "claude" && !cont
  const suffix = [
    REMOTE_CONTROL_FLAG[app!.slug],
    cont ? "-c" : "",
    prompt ? shellQuote(prompt) : "",
  ].filter(Boolean).join(" ")

  // Provider override, e.g. src/apps/t3-code/open.sh reconnects to a running T3 Code server.
  const override = fileURLToPath(new URL(`./apps/${app!.slug}/open.sh`, import.meta.url))
  const useOverride = action!.kind === "command" && (await Bun.file(override).exists())

  // Fail loudly before spawning on target-device problems that otherwise
  // surface as a bare "command not found"/127 from an inherited stderr.
  // Applies to overrides too: they exec the same binary as the template.
  {
    const missing = missingCheck(action, dir, ssh)
    if (missing) {
      const probe = Bun.spawn(missing.probe, { stdout: "ignore", stderr: "ignore" })
      if ((await probe.exited) !== 0) {
        const where = ssh ?? "this machine"
        const pkg = installPackage(missing.binary)
        console.error(
          `\x1b[1;31m✗ cannot launch ${app!.name} on ${where}:\x1b[0m \`${missing.binary}\` is not installed there.` +
          `  (provider action: ${action!.id})`,
        )
        if (await askYesNo(`  Install \`${pkg}\` on ${where} via npm now?`)) {
          // npm itself may be missing (fresh VPS): bootstrap Node first, via apt
          if (ssh) {
            const npm = Bun.spawn(sshArgv(ssh, "command -v npm >/dev/null"), { stdout: "ignore", stderr: "ignore" })
            if ((await npm.exited) !== 0) {
              if (!(await askYesNo(`  \`npm\` is missing on ${where} — install Node.js there via apt first?`))) {
                console.error(`  Install Node.js on ${where} yourself, then retry.`)
                return 1
              }
              console.log(`\x1b[1;36m→ Installing Node.js on ${where} [${ssh}]\x1b[0m`)
              const nodeCode = await runInherit(sshArgv(ssh, nodeBootstrapCmd(where), true))
              if (nodeCode !== 0) {
                console.error(`\x1b[1;31m✗ Node.js install failed (exit ${nodeCode})\x1b[0m — install Node.js on ${where} manually, then retry.`)
                return nodeCode
              }
              const npmRecheck = Bun.spawn(sshArgv(ssh, "command -v npm >/dev/null"), { stdout: "ignore", stderr: "ignore" })
              if ((await npmRecheck.exited) !== 0) {
                console.error(`\x1b[1;31m✗ npm still not found on ${where} after Node.js install\x1b[0m — check PATH there, then retry.`)
                return 1
              }
              console.log(`\x1b[1;32m✓ Node.js installed on ${where}\x1b[0m`)
            }
          }
          console.log(`\x1b[1;36m→ Installing ${pkg} on ${where}${ssh ? ` [${ssh}]` : ""}\x1b[0m`)
          const code = await runInherit(installArgv(missing.binary, ssh))
          if (code !== 0) {
            console.error(`\x1b[1;31m✗ install failed (exit ${code})\x1b[0m — install manually on ${where}, then retry.`)
            return code
          }
          const recheck = Bun.spawn(missing.probe, { stdout: "ignore", stderr: "ignore" })
          if ((await recheck.exited) !== 0) {
            console.error(`\x1b[1;31m✗ ${missing.binary} still not found on ${where} after install\x1b[0m — check PATH there, then retry.`)
            return 1
          }
          console.log(`\x1b[1;32m✓ ${missing.binary} installed on ${where}\x1b[0m`)
        } else {
          console.error(`  Install it on ${where} yourself, e.g.:  npm install -g ${pkg}`)
          return 1
        }
      }
    }
  }

  // Overrides run on the target device: locally by path, or shipped to a remote
  // device through a base64-embedded temp file so the remote shell never sees
  // quoting problems. The tty keeps interactive CLIs (amp, opencode) usable.
  let argv: string[]
  if (useOverride) {
    if (!ssh) {
      argv = ["bash", override, dir, action!.template]
    } else {
      const b64 = Buffer.from(await Bun.file(override).arrayBuffer()).toString("base64")
      const script =
        `f=$(mktemp); printf '%s' '${b64}' | base64 -d > "$f"; bash "$f" ${shellQuote(dir)} ${shellQuote(action!.template)}; rc=$?; rm -f "$f"; exit $rc`
      argv = sshArgv(ssh, script, true)
    }
  } else {
    argv = launchArgv(action, dir, ssh, suffix || undefined, fresh)
  }
  console.log(`\x1b[2m  exec: ${argv.join(" ")}\x1b[0m`)
  // how to reconnect to this session later (same dir, last session)
  if (ssh) console.log(`\x1b[2m  reconnect: ssh -tt ${ssh} 'tmux attach -t ${tmuxSessionName(dir)}'\x1b[0m`)
  console.log(`\x1b[2m  reconnect: inait ${app!.slug}${ssh ? ` @${device.slug}` : ""} ${dir} --continue\x1b[0m`)
  if (dryRun) {
    console.log("dry-run ok")
    return 0
  }
  return runInherit(argv)
}
