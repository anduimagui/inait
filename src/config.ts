// Single source of paths and device config for inait. Everything lives in one
// folder — ~/.cache/inait — whose only config file is config.json (devices).
// Uses os.homedir()/node:path so it resolves the same on Linux, macOS, Windows.
import { mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const INAIT_DIR = join(homedir(), ".cache", "inait")
export const CONFIG = join(INAIT_DIR, "config.json")
// Radar cache sits alongside config.json — third-party data, not user config.
export const RADAR_CACHE = join(INAIT_DIR, "radar.json")
// Legacy pre-config.json location of the last-provider preference; migrated into config.json.
export const LAST_PROVIDER = join(INAIT_DIR, "last-provider")

ensureDir()
export function ensureDir(): void {
  mkdirSync(INAIT_DIR, { recursive: true })
}

export interface DeviceInfo {
  slug: string
  name: string
  ssh?: string
  herdrSession?: string
}

// Shared data shapes for the cached Raggle Radar applications schema.
export interface Launcher {
  id: string
  kind: string
  intent?: string
  urlTemplate: string
  variables?: { key: string }[]
}
export interface Action {
  id?: string
  kind: "command" | "deeplink"
  template: string // urlTemplate, {absolutePath} placeholder
}
export interface Application {
  slug: string
  name: string
  launchers?: Launcher[]
  deeplinks?: Launcher[]
}

// A profile pins one app to one device, so `inait <profile-slug>` skips the TUI.
export interface ProfileInfo {
  slug: string
  app: string
  device: string
  dir?: string
}

export interface Config {
  devices: DeviceInfo[]
  profiles: ProfileInfo[]
  // Last provider chosen in the TUI, so it sorts first next time.
  lastProvider?: string
  // Where each repo was last found on each remote device, keyed by ssh alias.
  repoDirs?: Record<string, Record<string, string>>
}

export async function loadConfig(): Promise<Config> {
  const file = Bun.file(CONFIG)
  if (!(await file.exists())) return { devices: [], profiles: [] }
  try {
    const parsed = await file.json()
    return {
      devices: parsed.devices ?? [],
      profiles: parsed.profiles ?? [],
      lastProvider: parsed.lastProvider,
      repoDirs: parsed.repoDirs,
    }
  } catch {
    throw new Error(`${CONFIG} is not valid JSON — fix or delete it, then retry.`)
  }
}

export async function saveConfig(config: Config): Promise<Config> {
  ensureDir()
  await Bun.write(CONFIG, JSON.stringify(config, null, 2) + "\n")
  return config
}

// SSH aliases from ~/.ssh/config — the source for `add --ssh <alias>`.
export async function sshHosts(): Promise<string[]> {
  const file = join(homedir(), ".ssh", "config")
  const content = await Bun.file(file).text().catch(() => "")
  // skip managed blocks (e.g. boxd markers) and wildcard/glob patterns
  let managed = false
  const hosts: string[] = []
  for (const line of content.split("\n")) {
    if (/^#\s*BEGIN\s/.test(line)) managed = true
    if (/^#\s*END\s/.test(line)) managed = false
    if (managed) continue
    const m = line.match(/^Host\s+(.+)$/i)
    if (m?.[1]) {
      for (const h of m[1].trim().split(/\s+/)) {
        if (!h.includes("*") && !h.includes("!") && !hosts.includes(h)) hosts.push(h)
      }
    }
  }
  return hosts
}
