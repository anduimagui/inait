#!/usr/bin/env bun
// inait — fullscreen TUI replacement for open-in-app.sh.
// Up/down: navigate AI providers. Left/right: pick the device (src/devices config) to start it on.
// Enter: launch. q/Esc: quit. Last chosen provider is remembered. See README.md.
import { createCliRenderer } from "@opentui/core"
import { createRoot } from "@opentui/react"
import { LAST_PROVIDER } from "../config.ts"
import { launchProfile } from "../profiles/index.ts"
import { launchProvider } from "../launch.ts"
import { defaultAction } from "./actions.ts"
import { App, devices, radar } from "./app.tsx"

// OpenTUI's minified chunks can throw with no visible stack; route every
// failure through console.error so crashes leave a readable trace.
process.on("unhandledRejection", (e) => console.error("inait unhandledRejection:", e))
process.on("uncaughtException", (e) => {
  console.error("inait uncaughtException:", e)
  process.exit(1)
})

// `inait <profile-slug>` pins the session: launch that profile's app on its device, no TUI.
// `bun src/tui/index.tsx <dir>` opens the TUI against that directory as before.
if (process.argv[2] && !process.argv[2].startsWith("-") && !(await Bun.file(process.argv[2]).exists())) {
  process.exit(await launchProfile(process.argv[2], { dryRun: process.argv.includes("--dry-run") }))
}

const dir = process.argv[2] ? (await import("node:path")).resolve(process.argv[2]) : process.cwd()

const apps: Awaited<ReturnType<typeof radar>> = (await radar()).filter((a) => defaultAction(a))
let last = ""
try { last = (await Bun.file(LAST_PROVIDER).text()).trim() } catch {}
apps.sort((a, b) => (a.slug === last ? -1 : b.slug === last ? 1 : 0))

const renderer = await createCliRenderer()
createRoot(renderer).render(
  <App
    apps={apps}
    devs={await devices()}
    dir={dir}
    onLaunch={(app, action, device) => {
      void (async () => {
        await Bun.write(LAST_PROVIDER, app.slug + "\n")
        // Release the terminal before SSH prompts or the interactive child starts.
        await renderer.destroy()
        process.exit(await launchProvider({ app, action, dir, device }))
      })()
    }}
  />,
)
