#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process"
import { askYesNo } from "../tui/install.ts"

type SyncResult = { status: number | null }
const spawnSyncP = (argv: string[], opts: { stdio: "ignore" | "inherit" }): Promise<SyncResult> =>
  new Promise((resolve, reject) => {
    const [cmd, ...args] = argv
    const r = spawnSync(cmd!, args, opts)
    if (r.error) reject(r.error)
    else resolve({ status: r.status })
  })
const spawnP = (argv: string[]): Promise<number> =>
  new Promise((resolve, reject) => {
    const [cmd, ...args] = argv
    const p = spawn(cmd!, args, { stdio: "inherit" })
    p.on("exit", (code) => resolve(code ?? 1))
    p.on("error", reject)
  })
import { Effect, Option, Schema } from "effect"
import { Args, Command, Options } from "@effect/cli"
import * as Cmd from "@effect/platform/Command"
import { NodeContext, NodeRuntime } from "@effect/platform-node"
import { Device, DevicesFile } from "./schema.ts"
import { FileSystem } from "@effect/platform/FileSystem"
import { ConfigError, configPath, loadDevices, saveDevices, sshHosts } from "./config.ts"
import {
  defaultAction,
  installArgv,
  installPackage,
  launchArgv,
  missingCheck,
  remoteDir,
  remoteDirCheck,
  type Action,
  type Application,
} from "../tui/actions.ts"

const list = Command.make("list", {}, () =>
  Effect.gen(function* () {
    const { devices } = yield* loadDevices
    for (const d of devices) {
      const ssh = Option.match(d.ssh, { onNone: () => "", onSome: (s) => `  ssh:${s}` })
      const herdr = Option.match(d.herdrSession, { onNone: () => "", onSome: (s) => `  herdr:${s}` })
      const base = Option.match(d.remoteBase, { onNone: () => "", onSome: (s) => `  base:${s}` })
      console.log(`${d.slug.padEnd(12)} ${d.name}${ssh}${herdr}${base}`)
    }
  }))

const init = Command.make("init", {}, () =>
  loadDevices.pipe(
    Effect.flatMap((existing) => Effect.log(`Config already exists with ${existing.devices.length} devices (not overwritten)`)),
    Effect.catchTag("ConfigError", () => saveDevices(new DevicesFile({ devices: [] }))),
    Effect.andThen(() => Effect.log('Wrote empty config — see hosts, then: add <slug> <name> --ssh <alias>')),
  ))

// SSH aliases from ~/.ssh/config — the known setup to connect devices from.
const hosts = Command.make("hosts", {}, () =>
  Effect.gen(function* () {
    const configured = yield* loadDevices.pipe(Effect.map((f) => f.devices.flatMap((d) => Option.getOrUndefined(d.ssh) ?? [])), Effect.orElseSucceed(() => []))
    for (const h of yield* sshHosts) {
      console.log(`${h}${configured.includes(h) ? "  (configured)" : ""}`)
    }
  }))

const add = Command.make(
  "add",
  {
    slug: Args.text({ name: "slug" }),
    name: Args.text({ name: "name" }),
    ssh: Options.optional(Options.text("ssh")),
    herdr: Options.optional(Options.text("herdr")),
    remoteBase: Options.optional(Options.text("remote-base")),
  },
  ({ slug, name, ssh, herdr, remoteBase }) =>
    Effect.gen(function* () {
      const file = yield* loadDevices
      if (file.devices.some((d) => d.slug === slug)) {
        return yield* new ConfigError({ message: `Device '${slug}' already exists` })
      }
      const device = Schema.decodeUnknownSync(Device)({ // validates the slug pattern
        slug,
        name,
        ssh: Option.isSome(ssh) ? ssh.value : undefined,
        herdrSession: Option.isSome(herdr) ? herdr.value : undefined,
        remoteBase: Option.isSome(remoteBase) ? remoteBase.value : undefined,
      })
      yield* saveDevices(new DevicesFile({ devices: [...file.devices, device] }))
      yield* Effect.log(`Added ${slug}`)
    }),
)

// 3-second batch-mode SSH probe per remote device.
const test = Command.make("test", {}, () =>
  Effect.gen(function* () {
    const { devices } = yield* loadDevices
    for (const d of devices) {
      if (Option.isNone(d.ssh)) {
        console.log(`${d.slug.padEnd(12)} local`)
        continue
      }
      const ok = yield* Cmd.exitCode(
        Cmd.make(
          "ssh",
          "-o", "BatchMode=yes", "-o", "ConnectTimeout=3", "-o", "StrictHostKeyChecking=yes",
          d.ssh.value, "echo ok",
        ),
      ).pipe(
        Effect.either,
        Effect.map((r) => r._tag === "Right" && r.right === 0),
      )
      console.log(`${d.slug.padEnd(12)} ${ok ? "reachable" : "unreachable"}`)
    }
  }))

const path = Command.make("path", {}, () => configPath.pipe(Effect.tap((p) => console.log(p))))

// Headless twin of the TUI launch path — same preflight, same argv — so
// launches can be tested and traced without opening the picker.
const launch = Command.make(
  "launch",
  {
    app: Args.text({ name: "app" }),
    dir: Options.optional(Options.text("dir")),
    device: Options.optional(Options.text("device")),
    dryRun: Options.boolean("dry-run"),
  },
  ({ app: appSlug, dir: dirOpt, device: deviceOpt, dryRun }) =>
    Effect.gen(function* () {
      const dir = Option.isSome(dirOpt) ? dirOpt.value : process.cwd()
      const devices = (yield* loadDevices).devices
      const devSlug = Option.isSome(deviceOpt) ? deviceOpt.value : "local"
      const dev = devices.find((d) => d.slug === devSlug)
      if (!dev) return yield* new ConfigError({ message: `No device '${devSlug}' in config — see: launch hosts/list` })

      const cache = process.env.HOME + "/.cache/inait-radar.json"
      const fs2 = yield* (yield* FileSystem).readFileString(cache).pipe(
        Effect.mapError(() => new ConfigError({ message: `No radar cache at ${cache} — run bun tui once` })),
      )
      const apps: Application[] = JSON.parse(fs2).collections.applications
      const app = apps.find((a) => a.slug === appSlug)
      if (!app) return yield* new ConfigError({ message: `No application '${appSlug}' in the radar schema` })
      const action: Action | undefined = defaultAction(app)
      if (!action) return yield* new ConfigError({ message: `${appSlug} has no open-folder action` })

      const ssh = Option.getOrUndefined(dev.ssh)
      const target = remoteDir(dir, { ssh, remoteBase: Option.getOrUndefined(dev.remoteBase) })

      console.log(`\x1b[1;36m→ Running ${app.name} on ${dev.name}${ssh ? ` [${ssh}]` : ""}\x1b[0m  (${target})`)
      console.log(`\x1b[2m  ${action.kind}: ${action.template}\x1b[0m`)

      if (ssh) {
        const dirProbe = yield* Effect.promise(() => spawnSyncP(remoteDirCheck(target, ssh), { stdio: "ignore" }))
        if (dirProbe.status !== 0) {
          return yield* new ConfigError({ message: `folder ${target} does not exist on ${ssh} — clone or sync it there first` })
        }
      }
      const missing = missingCheck(action, target, ssh)
      if (missing) {
        const probe = yield* Effect.promise(() => spawnSyncP(missing.probe, { stdio: "ignore" }))
        if (probe.status !== 0) {
          const where = ssh ?? "this machine"
          const pkg = installPackage(missing.binary)
          console.error(
            `\x1b[1;31m✗ cannot launch ${app.name} on ${where}:\x1b[0m \`${missing.binary}\` is not installed there.` +
            `  (provider action: ${action.id})`,
          )
          if ((yield* Effect.promise(() => askYesNo(`  Install \`${pkg}\` on ${where} via npm now?`)))) {
            console.log(`\x1b[1;36m→ Installing ${pkg} on ${where}${ssh ? ` [${ssh}]` : ""}\x1b[0m`)
            const code = yield* Effect.promise(() => spawnP(installArgv(missing.binary, ssh)))
            if (code !== 0) {
              console.error(`\x1b[1;31m✗ install failed (exit ${code})\x1b[0m — install manually on ${where}, then retry.`)
              process.exit(code)
            }
            const recheck = yield* Effect.promise(() => spawnSyncP(missing.probe, { stdio: "ignore" }))
            if (recheck.status !== 0) {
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

      const argv = launchArgv(action, target, ssh)
      console.log(`\x1b[2m  exec: ${argv.join(" ")}\x1b[0m`)
      if (dryRun) {
        console.log("dry-run ok")
        return
      }
      const code = yield* Effect.promise(() => spawnP(argv))
      process.exit(code)
    }),
)

const command = Command.withSubcommands(Command.make("devices"), [list, init, hosts, add, test, launch, path])

// executable + full argv: Command.run drops argv[0..1], prefixes the root command name itself
const run = Command.run(command, { name: "inait devices", version: "0.1.0" })

// full argv — Command.run strips runtime + script itself
const argv = (globalThis as any).Bun?.argv ?? process.argv

run(argv).pipe(
  Effect.provide(NodeContext.layer),
  NodeRuntime.runMain,
)
