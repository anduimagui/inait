import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { Effect, Schema } from "effect"
import { NodeContext } from "@effect/platform-node"
import { configPath, sshHosts } from "./config.ts"
import { DevicesFile } from "./schema.ts"

describe("devices config", () => {
  it("resolves ~/.config/inait/devices.json", async () => {
    const path = await configPath.pipe(Effect.provide(NodeContext.layer), Effect.runPromise)
    assert.ok(path.endsWith("devices.json"))
  })

  it("parses ssh config Host lines, skipping globs and managed blocks", async () => {
    const hosts = await sshHosts.pipe(Effect.provide(NodeContext.layer), Effect.runPromise)
    // whatever the local ~/.ssh/config holds: no glob patterns may leak through
    assert.ok(hosts.every((h) => !h.includes("*") && !h.includes("!")))
    assert.ok(!hosts.some((h) => h.startsWith("remote-work.boxd")))
  })

  it("devices.json round-trips through the schema", () => {
    const decoded = Schema.decodeUnknownSync(DevicesFile)({ devices: [{ slug: "testhost", name: "Test Host", ssh: "testhost" }] })
    assert.equal(decoded.devices[0].slug, "testhost")
    assert.throws(() => Schema.decodeUnknownSync(DevicesFile)({ devices: [{ slug: "Bad Slug", name: "x" }] }))
  })
})
