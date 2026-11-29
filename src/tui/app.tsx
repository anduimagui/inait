// App component + data loading, kept separate from index.tsx bootstrap so tests can render it.
import { useKeyboard } from "@opentui/react"
import { useEffect, useRef, useState } from "react"
import { RADAR_CACHE, type DeviceInfo, loadConfig } from "../config.ts"
import { defaultAction, type Action, type Application } from "./actions.ts"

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

export function App(props: {
  apps: Application[]
  devs: DeviceInfo[]
  dir: string
  onLaunch: (app: Application, action: Action, dev: DeviceInfo) => void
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
      onLaunch(app, defaultAction(app)!, dev)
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
