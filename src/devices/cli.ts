#!/usr/bin/env bun
// Plain-arg CLI to manage ~/.cache/inait/config.json (the only config file)
// and to launch providers headlessly, mirroring the TUI launch path.
import { spawnSync } from "node:child_process"
import { CONFIG, RADAR_CACHE, type Application, type DeviceInfo, type ProfileInfo, loadConfig, saveConfig, sshHosts } from "../config.ts"
import { launchProvider } from "../launch.ts"
import { defaultAction, type Application } from "../tui/actions.ts"

const runSync = (argv: string[]): number => {
  const [cmd, ...args] = argv
  const r = spawnSync(cmd!, args, { stdio: "ignore" })
  return r.status ?? 1
}

const usage = () =>
  console.log(
    `usage: bun src/devices/cli.ts <command>\n\n` +
    `  list                show devices from ${CONFIG}\n` +
    `  init                create an empty config\n` +
    `  hosts               list ssh aliases from ~/.ssh/config\n` +
    `  add <slug> <name> [--ssh <alias>]   add a device\n` +
    `  test                probe each configured device\n` +
    `  launch <app-slug> [--dir <path>] [--device <slug>] [--dry-run] [--shell]
  launch --shell [--dir <path>] [--device <slug>]   open an ssh shell in the mapped folder,
                                                    no AI client (needs no app-slug)\n` +
    `  path                print the config path` +
    `\n\nprofiles (pin app to device, launch with: bun src/tui/index.tsx <profile-slug>):` +
    `\n  profile list` +
    `\n  profile add <slug> <app-slug> <device-slug> [--dir <path>]` +
    `\n  profile remove <slug>`,
  )

async function main(): Promise<number> {
  const [cmd, ...rest] = process.argv.slice(2)
  switch (cmd) {
    case "list": {
      const config = await loadConfig()
      for (const d of config.devices) {
        console.log(`${d.slug.padEnd(12)} ${d.name}${d.ssh ? `  ssh:${d.ssh}` : ""}`)
      }
      if (config.devices.length === 0) console.log("(no devices — use: add <slug> <name> --ssh <alias>)")
      return 0
    }
    case "init": {
      const config = await loadConfig()
      if (config.devices.length > 0) {
        console.log(`Config already exists with ${config.devices.length} devices (not overwritten)`)
        return 0
      }
      await saveConfig({ devices: [] })
      console.log(`Wrote empty config at ${CONFIG} — see: hosts, then: add <slug> <name> --ssh <alias>`)
      return 0
    }
    case "hosts": {
      const config = await loadConfig()
      const configured = config.devices.flatMap((d) => (d.ssh ? [d.ssh] : []))
      for (const h of await sshHosts()) console.log(`${h}${configured.includes(h) ? "  (configured)" : ""}`)
      return 0
    }
    case "add": {
      const [slug, name] = rest
      if (!slug || !name) {
        usage()
        return 1
      }
      const sshIdx = rest.indexOf("--ssh")
      const ssh = sshIdx !== -1 ? rest[sshIdx + 1] : undefined
      if (!/^[a-z0-9-]+$/.test(slug)) {
        console.error(`slug must match [a-z0-9-]+`)
        return 1
      }
      const config = await loadConfig()
      if (config.devices.some((d) => d.slug === slug)) {
        console.error(`Device '${slug}' already exists`)
        return 1
      }
      const device: DeviceInfo = { slug, name, ...(ssh ? { ssh } : {}) }
      await saveConfig({ devices: [...config.devices, device] })
      console.log(`Added ${slug}`)
      return 0
    }
    case "test": {
      const config = await loadConfig()
      for (const d of config.devices) {
        if (!d.ssh) {
          console.log(`${d.slug.padEnd(12)} local`)
          continue
        }
        const ok = runSync(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=3", "-o", "StrictHostKeyChecking=yes", d.ssh, "echo ok"]) === 0
        console.log(`${d.slug.padEnd(12)} ${ok ? "reachable" : "unreachable"}`)
      }
      return 0
    }
    case "profile": {
      const sub = rest[0]
      const config = await loadConfig()
      if (sub === "list") {
        for (const p of config.profiles) {
          console.log(`${p.slug.padEnd(12)} ${p.app} on ${p.device}${p.dir ? `  dir:${p.dir}` : ""}`)
        }
        if (config.profiles.length === 0) console.log("(no profiles — use: profile add <slug> <app> <device>)")
        return 0
      }
      if (sub === "remove") {
        const slug = rest[1]
        if (!slug) { usage(); return 1 }
        await saveConfig({ ...config, profiles: config.profiles.filter((p) => p.slug !== slug) })
        console.log(`Removed ${slug}`)
        return 0
      }
      if (sub === "add") {
        const [slug, appSlug, devSlug] = rest.slice(1)
        if (!slug || !appSlug || !devSlug) { usage(); return 1 }
        if (!/^[a-z0-9-]+$/.test(slug)) { console.error("slug must match [a-z0-9-]+"); return 1 }
        const dirIdx = rest.indexOf("--dir")
        const dir = dirIdx !== -1 ? rest[dirIdx + 1] : undefined
        if (!config.devices.some((d) => d.slug === devSlug)) {
          console.error(`No device '${devSlug}' in config — see: devices list`)
          return 1
        }
        const radarCache = Bun.file(RADAR_CACHE)
        if (!(await radarCache.exists())) { console.error(`No radar cache at ${RADAR_CACHE} — run inait once`); return 1 }
        const apps: { slug: string }[] = (await radarCache.json()).collections.applications
        if (!apps.some((a) => a.slug === appSlug)) {
          console.error(`No application '${appSlug}' in the radar schema`)
          return 1
        }
        const profile: ProfileInfo = { slug, app: appSlug, device: devSlug, ...(dir ? { dir } : {}) }
        await saveConfig({ ...config, profiles: [...config.profiles.filter((p) => p.slug !== slug), profile] })
        console.log(`Added profile ${slug}: ${appSlug} on ${devSlug}`)
        return 0
      }
      usage()
      return 1
    }
    case "path":
      console.log(CONFIG)
      return 0
    case "launch": {
      const appSlug = rest[0] && !rest[0].startsWith("--") ? rest[0] : undefined
      const opt = (name: string) => {
        const i = rest.indexOf(name)
        return i !== -1 ? rest[i + 1] : undefined
      }
      const dir = opt("--dir") ?? process.cwd()
      const devSlug = opt("--device") ?? "local"
      const dryRun = rest.includes("--dry-run")
      const shell = rest.includes("--shell")
      if (!appSlug && !shell) {
        usage()
        return 1
      }

      const config = await loadConfig()
      const configuredDevice = config.devices.find((d) => d.slug === devSlug)
      if (devSlug !== "local" && !configuredDevice) {
        console.error(`No device '${devSlug}' in config — see: devices list`)
        return 1
      }
      const device: DeviceInfo = configuredDevice ?? { slug: "local", name: "This device" }

      if (!appSlug) {
        return launchProvider({ dir, device, shell, dryRun })
      }

      const radarCache = Bun.file(RADAR_CACHE)
      if (!(await radarCache.exists())) {
        console.error(`No radar cache at ${RADAR_CACHE} — run inait once`)
        return 1
      }
      const apps: Application[] = (await radarCache.json()).collections.applications
      const app = apps.find((a) => a.slug === appSlug)
      if (!app) {
        console.error(`No application '${appSlug}' in the radar schema`)
        return 1
      }
      const action = defaultAction(app)
      if (!action) {
        console.error(`${appSlug} has no open-folder action`)
        return 1
      }

      return launchProvider({ app, action, dir, device, dryRun, shell })
    }
    default:
      usage()
      return cmd === undefined ? 0 : 1
  }
}

process.exit(await main())
