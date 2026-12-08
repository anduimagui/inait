import { test, expect } from "bun:test"
import { launchProvider } from "../../src/launch.ts"
import { radar } from "../../src/tui/app.tsx"
import { devices } from "../../src/tui/app.tsx"
import { defaultAction } from "../../src/tui/actions.ts"
import { nodeBootstrapCmd } from "../../src/launch.ts"

// Full launch pipeline in dry-run mode: the same launchProvider the TUI calls
// on enter, minus the final spawn. Proves the whole chain (config → device →
// remote repo check → missing-binary probe → argv) works for claude.

const apps = (await radar()).filter((a) => defaultAction(a))
const claude = apps.find((a) => a.slug === "claude")
const devs = await devices()
const macbook = devs.find((d) => d.slug === "macbook-pro")

function sshReachable(ssh: string): Promise<boolean> {
  return new Promise((resolve) => {
    const p = Bun.spawn(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5", ssh, "true"], { stdout: "ignore", stderr: "ignore" })
    p.exited.then((c) => resolve(c === 0))
  })
}

test("dry-run launch of claude on this device succeeds", async () => {
  if (!claude) return
  const local = devs[0]!
  const captured: string[] = []
  const origLog = console.log
  console.log = (...a) => captured.push(a.join(" "))
  const code = await launchProvider({ app: claude, action: defaultAction(claude)!, dir: import.meta.dir, device: local, dryRun: true })
  console.log = origLog
  expect(code).toBe(0)
  expect(captured.join("\n")).toContain("dry-run ok")
})

test("dry-run launch of claude on the MacBook Pro device", async () => {
  if (!claude || !macbook) return
  if (!(await sshReachable(macbook.ssh!))) return // device offline — skip, config path still covered above
  const captured: string[] = []
  const origLog = console.log
  console.log = (...a) => captured.push(a.join(" "))
  const code = await launchProvider({ app: claude, action: defaultAction(claude)!, dir: import.meta.dir, device: macbook, dryRun: true })
  console.log = origLog
  expect(code).toBe(0)
  expect(captured.join("\n")).toContain("dry-run ok")
}, 30000)

test("nodeBootstrapCmd uses sudo only when not root and requires apt-get", () => {
  const cmd = nodeBootstrapCmd("sherlock")
  expect(cmd).toContain('id -u')
  expect(cmd).toContain("$SUDO apt-get install -y nodejs npm")
})
