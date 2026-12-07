import { test, expect } from "bun:test"
import { parseCli, shortCommand } from "../../src/tui/cli.ts"

const SLUGS = ["claude", "codex", "pi"]

test("parseCli reads `inait <app> [@device] [dir]`", () => {
  expect(parseCli(SLUGS, ["claude"])).toEqual({ app: "claude" })
  expect(parseCli(SLUGS, ["claude", "@macbook-pro-ts"])).toEqual({ app: "claude", device: "macbook-pro-ts" })
  expect(parseCli(SLUGS, ["claude", "@macbook-pro-ts", "/tmp/x"])).toEqual({ app: "claude", device: "macbook-pro-ts", dir: "/tmp/x" })
  expect(parseCli(SLUGS, ["claude", "/tmp/x"])).toEqual({ app: "claude", dir: "/tmp/x" })
  // unknown app / flags / dir-only / profile fallback → undefined
  expect(parseCli(SLUGS, ["amp"])).toBeUndefined()
  expect(parseCli(SLUGS, ["--dry-run", "claude"])).toBeUndefined()
  expect(parseCli(SLUGS, [])).toBeUndefined()
})

test("shortCommand omits the device for This device", () => {
  expect(shortCommand("claude", undefined, "/repo")).toBe('inait claude /repo "prompt…"')
  expect(shortCommand("claude", "macbook-pro-ts", "/repo")).toBe('inait claude @macbook-pro-ts /repo "prompt…"')
})

test("parseCli reads a prompt and --continue", () => {
  expect(parseCli(SLUGS, ["claude", "/tmp/x", "fix", "the", "bug"])).toEqual({ app: "claude", dir: "/tmp/x", prompt: "fix the bug" })
  expect(parseCli(SLUGS, ["claude", "-c"])).toEqual({ app: "claude", cont: true })
  expect(parseCli(SLUGS, ["claude", "@mac", "/r", "-c", "hello"])).toEqual({ app: "claude", device: "mac", dir: "/r", prompt: "hello", cont: true })
})
