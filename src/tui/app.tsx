// App component + data loading, kept separate from index.tsx bootstrap so tests can render it.
import { useKeyboard } from "@opentui/react"
import { useEffect, useRef, useState } from "react"
import { actionRows, defaultAction, installArgv, installPackage, launchArgv, missingCheck, remoteDir, remoteDirCheck, type Action, type Application } from "./actions.ts"
import { askYesNo, runInherit } from "./install.ts"

export const CACHE = `${process.env.HOME}/.cache/inait-radar.json`
export const LAST_PROVIDER = `${process.env.HOME}/.cache/inait-last-provider`

export interface DeviceInfo {
  slug: string
  name: string
  ssh?: string
  remoteBase?: string
}

export async function radar(): Promise<Application[]> {
  const stat = await Bun.file(CACHE).stat()
  const fresh = stat && Date.now() - stat.mtime.getTime() < 600_000
  if (!fresh) {
    const res = await fetch("https://www.raggle.co/radar.json")
    if (res.ok) await Bun.write(CACHE, await res.text())
  }
  const data = await Bun.file(CACHE).json()
  return data.collections.applications
}

export async function devices(): Promise<DeviceInfo[]> {
  // "This device" is always first: launching it runs the command in the current terminal (no ssh)
  const thisDevice: DeviceInfo = { slug: "local", name: "This device" }
  const file = Bun.file(`${process.env.XDG_CONFIG_HOME ?? process.env.HOME + "/.config"}/inait/devices.json`)
  if (!(await file.exists())) return [thisDevice]
  const parsed = await file.json()
  const remote = parsed.devices
    .map((d: any) => ({ slug: d.slug, name: d.name, ssh: d.ssh ?? undefined, remoteBase: d.remoteBase ?? undefined }))
    .filter((d: DeviceInfo) => d.ssh)
  return [thisDevice, ...remote]
}

export async function launch(
  app: Application,
  action: Action,
  dir: string,
  dev: DeviceInfo,
  // the TUI renderer must release the terminal before spawning an interactive child
  releaseTerminal?: () => Promise<void>,
): Promise<never> {
  const ssh = dev.ssh
  dir = remoteDir(dir, dev)
  // make the launch traceable: which app, which machine, which command
  console.log(`\x1b[1;36m→ Running ${app.name} on ${dev.name}${ssh ? ` [${ssh}]` : ""}\x1b[0m  (${dir})`)
  await Bun.write(LAST_PROVIDER, app.slug + "\n")
  // provider override, e.g. src/t3-code/open.sh reconnects to a running T3 Code server
  const override = new URL(`../${app.slug}/open.sh`, import.meta.url).pathname
  const useOverride = action.kind === "command" && (await Bun.file(override).exists())

  // Fail loudly before spawning on remote-device problems that otherwise
  // surface as a bare "command not found"/127 from an inherited stderr.
  if (!useOverride) {
    await releaseTerminal?.()
    if (ssh) {
      const dirProbe = Bun.spawn(remoteDirCheck(dir, ssh), { stdout: "ignore", stderr: "ignore" })
      if ((await dirProbe.exited) !== 0) {
        console.error(
          `\x1b[1;31m✗ cannot launch ${app.name} on ${ssh}:\x1b[0m folder \`${dir}\` does not exist there.\n` +
          `  Clone or sync the repo on ${ssh} first, then retry.`,
        )
        process.exit(1)
      }
    }
    const missing = missingCheck(action, dir, ssh)
    if (missing) {
      const probe = Bun.spawn(missing.probe, { stdout: "ignore", stderr: "ignore" })
      if ((await probe.exited) !== 0) {
        const where = ssh ?? "this machine"
        const pkg = installPackage(missing.binary)
        console.error(
          `\x1b[1;31m✗ cannot launch ${app.name} on ${where}:\x1b[0m \`${missing.binary}\` is not installed there.` +
          `  (provider action: ${action.id})`,
        )
        // one-time setup offer: install the tool on the target device right now
        if (await askYesNo(`  Install \`${pkg}\` on ${where} via npm now?`)) {
          console.log(`\x1b[1;36m→ Installing ${pkg} on ${where}${ssh ? ` [${ssh}]` : ""}\x1b[0m`)
          const code = await runInherit(installArgv(missing.binary, ssh))
          if (code !== 0) {
            console.error(`\x1b[1;31m✗ install failed (exit ${code})\x1b[0m — install manually on ${where}, then retry.`)
            process.exit(code)
          }
          const recheck = Bun.spawn(missing.probe, { stdout: "ignore", stderr: "ignore" })
          if ((await recheck.exited) !== 0) {
            console.error(`\x1b[1;31m✗ ${missing.binary} still not found on ${where} after install\x1b[0m — check PATH there, then retry.`)
            process.exit(1)
          }
          console.log(`\x1b[1;32m✓ ${missing.binary} installed on ${where}\x1b[0m`)
        } else {
          console.error(`  Install it on ${where} yourself, e.g.:  npm install -g ${pkg}`)
          process.exit(1)
        }
      }
    }
  }

  const argv = useOverride ? ["bash", override, dir, action.template] : launchArgv(action, dir, ssh)
  const proc = Bun.spawn(argv, { stdin: "inherit", stdout: "inherit", stderr: "inherit" })
  process.exit(await proc.exited)
}

export function filterApps(apps: Application[], query: string): Application[] {
  const q = query.toLowerCase()
  if (!q) return apps
  return apps.filter((a) => a.name.toLowerCase().includes(q) || a.slug.toLowerCase().includes(q))
}

export function App(props: {
  apps: Application[]
  devs: DeviceInfo[]
  dir: string
  onLaunch?: (app: Application, action: Action, dev: DeviceInfo) => void
}) {
  const { apps, devs, dir, onLaunch } = props
  const [app, setApp] = useState(apps[0]!)
  const [dev, setDev] = useState(devs[0]!)
  const [query, setQuery] = useState("")
  // ref keeps the query current across batched key events (state updates lag in one batch)
  const queryRef = useRef("")
  const filtered = filterApps(apps, query)
  useKeyboard((key) => {
    if (key.name === "down" && filtered.length > 0) setApp(filtered[(filtered.indexOf(app) + 1) % filtered.length] ?? app)
    else if (key.name === "up" && filtered.length > 0) setApp(filtered[(filtered.indexOf(app) - 1 + filtered.length) % filtered.length] ?? app)
    else if (key.name === "right") setDev(devs[(devs.indexOf(dev) + 1) % devs.length]!)
    else if (key.name === "left") setDev(devs[(devs.indexOf(dev) - 1 + devs.length) % devs.length]!)
    else if (key.name === "return" || key.name === "enter")
      (onLaunch ?? ((a, act, d) => void launch(a, act, dir, d)))(app, defaultAction(app)!, dev)
    else if (key.name === "escape") process.exit(0)
    else if (key.name === "q" && !query) process.exit(0)
    else if (key.name === "backspace") {
      queryRef.current = queryRef.current.slice(0, -1)
      setQuery(queryRef.current)
    } else if (key.sequence && key.sequence.length === 1 && /[\x20-\x7e]/.test(key.sequence)) {
      queryRef.current = queryRef.current + key.sequence
      const next = queryRef.current
      const list = filterApps(apps, next)
      setQuery(next)
      // keep selection inside the filtered list
      if (!list.includes(app) && list.length > 0) setApp(list[0]!)
    }
  })
  useEffect(() => {}, [])
  // window the provider list so it never overflows the terminal (overflow garbles later rows)
  const MAX_ROWS = 10
  const idx = filtered.indexOf(app)
  const start = Math.max(0, Math.min(idx - (MAX_ROWS >> 1), filtered.length - MAX_ROWS))
  const visible = filtered.slice(start, start + MAX_ROWS)
  return (
    <box
      title={` Open ${dir} in `}
      titleAlignment="center"
      style={{
        width: "100%", height: "100%", flexDirection: "column", padding: 1, border: true,
        borderStyle: "rounded",
      }}
    >
      <text content={`search: ${query}${filtered.length === 0 ? "  (no matches)" : ""}`} style={{ fg: "magenta" }} />
      {visible.map((a) => (
        <text
          key={a.slug}
          content={` ${a === app ? "❯ " : "  "}${a.name.padEnd(20)} ${a.slug}`}
          style={a === app ? { fg: "black", bg: "cyan" } : { fg: "black" }}
        />
      ))}
      <box style={{ flexGrow: 1 }} />
      <text content="Device (left/right)" style={{ fg: "cyan" }} />
      <text
        content={` ${devs.map((d) => (d === dev ? `[${d.name}]` : ` ${d.name} `)).join("  ")}`}
        style={{ fg: "black" }}
      />
      <text content={`default action: ${defaultAction(app)?.template ?? "—"}`} style={{ fg: "gray" }} />
      <text content="type to search · enter: open · left/right: device · q: quit" style={{ fg: "yellow" }} />
    </box>
  )
}
