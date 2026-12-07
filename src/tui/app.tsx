// App component + data loading, kept separate from index.tsx bootstrap so tests can render it.
import { useKeyboard } from "@opentui/react"
import { useEffect, useRef, useState } from "react"
import { RADAR_CACHE, type DeviceInfo, loadConfig } from "../config.ts"
import { defaultAction, type Action, type Application } from "./actions.ts"
import { shortCommand } from "./cli.ts"

export async function radar(): Promise<Application[]> {
  const file = Bun.file(RADAR_CACHE)
  const stat = (await file.exists()) ? await file.stat() : null
  const fresh = stat && Date.now() - stat.mtime.getTime() < 600_000
  if (!fresh) {
    const res = await fetch("https://www.raggle.co/radar.json")
    if (res.ok) await Bun.write(RADAR_CACHE, await res.text())
  }
  const data = await Bun.file(RADAR_CACHE).json()
  return data.collections.applications
}

export async function devices(): Promise<DeviceInfo[]> {
  // "This device" is always first: launching it runs the command in the current terminal (no ssh)
  const thisDevice: DeviceInfo = { slug: "local", name: "This device" }
  const config = await loadConfig()
  return [thisDevice, ...config.devices.filter((d) => d.ssh)]
}

export function filterApps(apps: Application[], query: string): Application[] {
  const q = query.toLowerCase()
  if (!q) return apps
  return apps.filter((a) => a.name.toLowerCase().includes(q) || a.slug.toLowerCase().includes(q))
}

export function deviceStatuses(devs: DeviceInfo[]): Map<string, Promise<boolean>> {
  // "This device" (no ssh) is always available; remotes get one batched-mode probe each.
  return new Map(devs.map((d) => [d.slug, d.ssh ? sshAvailable(d.ssh) : Promise.resolve(true)]))
}

export function sshAvailable(ssh: string): Promise<boolean> {
  return new Promise((resolve) => {
    const p = Bun.spawn(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=3", ssh, "true"], { stdout: "ignore", stderr: "ignore" })
    p.exited.then((code) => resolve(code === 0)).catch(() => resolve(false))
  })
}

/** Copy text to the system clipboard via the first available tool. */
export async function copyText(text: string): Promise<boolean> {
  const bins = process.platform === "darwin"
    ? [["pbcopy"]]
    : [["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]]
  for (const [bin, ...args] of bins) {
    if (Bun.spawnSync(["which", bin!]).exitCode !== 0) continue
    const p = Bun.spawn([bin!, ...args], { stdin: "pipe", stdout: "ignore", stderr: "ignore" })
    // spawnSync's `input` never reaches pbcopy; write+end the pipe explicitly
    p.stdin!.write(text)
    p.stdin!.end()
    return (await p.exited) === 0
  }
  return false
}

export function App(props: {
  apps: Application[]
  devs: DeviceInfo[]
  dir: string
  onLaunch: (app: Application, action: Action, dev: DeviceInfo) => void
  // pre-computed reachability (tests); when absent the App probes ssh itself
  online?: Map<string, boolean>
}) {
  const { apps, devs, dir, onLaunch } = props
  const [app, setApp] = useState(apps[0]!)
  const [dev, setDev] = useState(devs[0]!)
  const [query, setQuery] = useState("")
  const [copied, setCopied] = useState(false)
  const [onlineState, setOnline] = useState<Map<string, boolean>>(new Map())
  // reachability probe: one ssh per remote device, shown as ✓/✗ next to each name
  const online = props.online ?? onlineState
  // offline remotes are hidden from the picker until they connect; "This device" always stays
  const onlineDevs = devs.filter((d) => !d.ssh || online.get(d.slug) !== false)
  useEffect(() => {
    if (props.online) return
    void (async () => {
      const done = new Map<string, boolean>()
      for (const [slug, promise] of deviceStatuses(devs)) done.set(slug, await promise)
      setOnline(done)
    })()
  }, [])
  // selection may point at a device that went offline — fall back to the first visible one
  useEffect(() => {
    if (!onlineDevs.includes(devRef.current)) setDevRef(onlineDevs[0]!)
  }, [online])
  // ref keeps the query current across batched key events (state updates lag in one batch)
  const queryRef = useRef("")
  const devRef = useRef(dev)
  const setDevRef = (next: DeviceInfo) => { devRef.current = next; setDev(next) }
  const filtered = filterApps(apps, query)
  useKeyboard((key) => {
    const dev = devRef.current
    if (key.name === "down" && filtered.length > 0) setApp(filtered[(filtered.indexOf(app) + 1) % filtered.length] ?? app)
    else if (key.name === "up" && filtered.length > 0) setApp(filtered[(filtered.indexOf(app) - 1 + filtered.length) % filtered.length] ?? app)
    else if (key.name === "right") setDevRef(onlineDevs[(onlineDevs.indexOf(dev) + 1) % onlineDevs.length]!)
    else if (key.name === "left") setDevRef(onlineDevs[(onlineDevs.indexOf(dev) - 1 + onlineDevs.length) % onlineDevs.length]!)
    else if (key.name === "return" || key.name === "enter") {
      if (dev.ssh && online.get(dev.slug) === false) return // offline remote: enter does nothing, status shows why
      onLaunch(app, defaultAction(app)!, dev)
    }
    else if (key.name === "y" && (key.ctrl || key.meta)) {
      // copy the short launch command (inait re-expands the ssh details)
      if (app) void copyText(shortCommand(app.slug, dev.slug === "local" ? undefined : dev.slug, dir)).then(setCopied)
    }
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
        content={` ${onlineDevs.map((d) => {
          const status = online.get(d.slug)
          const mark = d.ssh ? (status === undefined ? "·" : status ? "✓" : "✗") : " "
          return d === dev ? `[${mark} ${d.name}]` : `${mark}  ${d.name} `
        }).join("  ")}`}
        style={{ fg: "black" }}
      />
      <text content={`default action: ${defaultAction(app)?.template ?? "—"}${copied ? "  copied to clipboard ✓" : ""}`} style={{ fg: "gray" }} />
      <text content="type to search · enter: open · ←/→ device · ctrl+y: copy cmd · q: quit" style={{ fg: "yellow" }} />
    </box>
  )
}
