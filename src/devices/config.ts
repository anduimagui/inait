import { Data, Effect, Option, Schema } from "effect"
import { FileSystem } from "@effect/platform/FileSystem"
import { Path } from "@effect/platform/Path"
import { Device, DevicesFile } from "./schema.ts"

export class ConfigError extends Data.TaggedError("ConfigError")<{ message: string }> {}

// No built-in device list — your machines are added through the CLI
// (`list` of `~/.ssh/config` aliases + `add`), so personal setup lives in
// ~/.config/inait/devices.json, not in this repo.

// ~/.config/inait/devices.json (XDG_CONFIG_HOME respected)
export const configPath = Effect.gen(function* () {
  const path = yield* Path
  const base = process.env.XDG_CONFIG_HOME ?? path.join(process.env.HOME!, ".config")
  return path.join(base, "inait", "devices.json")
})

export const loadDevices = Effect.gen(function* () {
  const fs = yield* FileSystem
  const file = yield* configPath
  const content = yield* fs.readFileString(file).pipe(
    Effect.mapError(() => new ConfigError({ message: `No config at ${file} — run: npm run devices -- init` })),
  )
  return yield* Schema.decodeUnknown(Schema.parseJson(DevicesFile))(content).pipe(
    Effect.mapError(() => new ConfigError({ message: `${file} is not a valid devices.json` })),
  )
})

export const saveDevices = (devices: DevicesFile) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem
    const path = yield* Path
    const file = yield* configPath
    yield* fs.makeDirectory(path.dirname(file), { recursive: true })
    yield* fs.writeFileString(file, JSON.stringify(Schema.encodeSync(DevicesFile)(devices), null, 2) + "\n")
  })

// SSH aliases from ~/.ssh/config — the source for `add --ssh <alias>`.
export const sshHosts = Effect.gen(function* () {
  const fs = yield* FileSystem
  const path = yield* Path
  const file = path.join(process.env.HOME!, ".ssh", "config")
  const content = yield* fs.readFileString(file).pipe(
    Effect.mapError(() => new ConfigError({ message: `Cannot read ${file}` })),
  )
  // skip managed blocks (e.g. boxd markers) and wildcard/glob patterns
  let managed = false
  const hosts: string[] = []
  for (const line of content.split("\n")) {
    if (/^#\s*BEGIN\s/.test(line)) managed = true
    if (/^#\s*END\s/.test(line)) managed = false
    if (managed) continue
    const m = line.match(/^Host\s+(.+)$/i)
    if (m) {
      for (const h of m[1].trim().split(/\s+/)) {
        if (!h.includes("*") && !h.includes("!") && !hosts.includes(h)) hosts.push(h)
      }
    }
  }
  return hosts
})
