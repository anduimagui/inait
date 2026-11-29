import { test, expect } from "bun:test"
import { CONFIG, sshHosts } from "../../src/config.ts"

test("config lives in ~/.cache/inait/config.json", () => {
  expect(CONFIG).toContain(".cache/inait")
  expect(CONFIG.endsWith("config.json")).toBe(true)
})

test("parses ssh config Host lines, skipping globs and managed blocks", async () => {
  const hosts = await sshHosts()
  // whatever the local ~/.ssh/config holds: no glob patterns may leak through
  expect(hosts.every((h) => !h.includes("*") && !h.includes("!"))).toBe(true)
  expect(hosts.some((h) => h.startsWith("remote-work.boxd"))).toBe(false)
})
