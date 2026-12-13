#!/usr/bin/env bun
// inait — fullscreen TUI replacement for open-in-app.sh.
// Up/down: navigate AI providers. Left/right: pick the device (src/devices config) to start it on.
// Enter: launch. q/Esc: quit. Last chosen provider is remembered. See README.md.
import { createCliRenderer } from "@opentui/core"
import { createRoot } from "@opentui/react"
import { LAST_PROVIDER, loadConfig, saveConfig } from "../config.ts"
import { launchProfile } from "../profiles/index.ts"
import { launchProvider } from "../launch.ts"
import { defaultAction } from "./actions.ts"
import { parseCli } from "./cli.ts"
import { App, devices, radar } from "./app.tsx"

// OpenTUI's minified chunks can throw with no visible stack; route every
// failure through console.error so crashes leave a readable trace.
process.on("unhandledRejection", (e) => console.error("inait unhandledRejection:", e))
process.on("uncaughtException", (e) => {
  console.error("inait uncaughtException:", e)
  process.exit(1)
})

// Quick-launch forms:
//   `inait <profile-slug>` — pinned app+device (skips the TUI)
//   `inait <app-slug> [@device] [dir]` — e.g. `inait claude @macbook-pro-ts /repo`
//   `inait --shell [@device] [dir]` — ssh into the mapped folder, no AI client
const args = process.argv.slice(2)
if (args[0] === "--shell") {
  const positional = args.slice(1).filter((a) => !a.startsWith("-"))
  const devSlug = positional[0]?.startsWith("@") ? positional[0]!.slice(1) : undefined
  const dirArg = positional[devSlug ? 1 : 0]
  const devs = await devices()
  const device = devSlug ? devs.find((d) => d.slug === devSlug) : devs[0]
  if (devSlug && !device) {
    console.error(`No device '${devSlug}' in inait config — known: ${devs.map((d) => d.slug).join(", ")}`)
    process.exit(1)
  }
  process.exit(
    await launchProvider({
      dir: dirArg ? (await import("node:path")).resolve(dirArg) : process.cwd(),
      device: device ?? { slug: "local", name: "This device" },
      shell: true,
      dryRun: args.includes("--dry-run"),
    }),
  )
}
if (args[0] && !args[0].startsWith("-") && !(await Bun.file(args[0]).exists())) {
  process.exit(await quickLaunch(args, process.argv.includes("--dry-run")))
}

/** Parse + run a profile or short CLI launch; never returns to the TUI. */
async function quickLaunch(args: string[], dryRun: boolean): Promise<number> {
  const allApps = (await radar()).filter((a) => defaultAction(a))
  const positional = args.filter((a) => !a.startsWith("-"))
  const parsed = parseCli(allApps.map((a) => a.slug), positional)
  if (!parsed) return launchProfile(args[0]!, { dryRun })
  const app = allApps.find((a) => a.slug === parsed.app)
  if (!app) {
    console.error(`No application '${parsed.app}' in the radar schema`)
    return 1
  }
  const devs = await devices()
  const device = parsed.device
    ? devs.find((d) => d.slug === parsed.device)
    : devs[0]!
  if (!device) {
    console.error(`No device '${parsed.device}' in inait config — known: ${devs.map((d) => d.slug).join(", ")}`)
    return 1
  }
  return launchProvider({
    app,
    action: defaultAction(app)!,
    dir: parsed.dir ? (await import("node:path")).resolve(parsed.dir) : process.cwd(),
    device,
    dryRun,
    prompt: parsed.prompt,
    cont: parsed.cont,
  })
}

const dir = process.argv[2] ? (await import("node:path")).resolve(process.argv[2]) : process.cwd()

const apps: Awaited<ReturnType<typeof radar>> = (await radar()).filter((a) => defaultAction(a))
const config = await loadConfig()
let last = config.lastProvider ?? ""
// One-time migration: the preference used to live in a separate text file.
if (!last) {
  try {
    last = (await Bun.file(LAST_PROVIDER).text()).trim()
    await saveConfig({ ...config, lastProvider: last })
    await Bun.$`rm -f ${LAST_PROVIDER}`.quiet()
  } catch {}
}
apps.sort((a, b) => (a.slug === last ? -1 : b.slug === last ? 1 : 0))

const renderer = await createCliRenderer()
createRoot(renderer).render(
  <App
    apps={apps}
    devs={await devices()}
    dir={dir}
    onLaunch={(app, action, device) => {
      void (async () => {
        const current = await loadConfig()
        await saveConfig({ ...current, lastProvider: app.slug })
        // Release the terminal before SSH prompts or the interactive child starts.
        await renderer.destroy()
        process.exit(await launchProvider({ app, action, dir, device }))
      })()
    }}
  />,
)
