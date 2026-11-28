#!/usr/bin/env bun
// inait — fullscreen TUI replacement for open-in-app.sh.
// Up/down: navigate AI providers. Left/right: pick the device (src/devices config) to start it on.
// Enter: launch. q/Esc: quit. Last chosen provider is remembered. See README.md.
import { createCliRenderer } from "@opentui/core"
import { createRoot } from "@opentui/react"
import { defaultAction } from "./actions.ts"
import { App, devices, launch, radar } from "./app.tsx"

const dir = process.argv[2] ? (await import("node:path")).resolve(process.argv[2]) : process.cwd()

const apps: Awaited<ReturnType<typeof radar>> = (await radar()).filter((a) => defaultAction(a))
let last = ""
try { last = (await Bun.file(`${process.env.HOME}/.cache/inait-last-provider`).text()).trim() } catch {}
apps.sort((a, b) => (a.slug === last ? -1 : b.slug === last ? 1 : 0))

const renderer = await createCliRenderer()
createRoot(renderer).render(
  <App
    apps={apps}
    devs={await devices()}
    dir={dir}
    onLaunch={(app, action, dev) => void launch(app, action, dir, dev, async () => renderer.destroy())}
  />,
)
