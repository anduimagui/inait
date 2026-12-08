import { test, expect } from "bun:test"
import { remoteFindScript, repoSlugFromUrl } from "../src/git.ts"

test("remoteFindScript matches remote.origin.url by owner/repo slug, name as fallback", () => {
  expect(remoteFindScript("repo")).toContain(`basename "$d"`)
  expect(remoteFindScript("repo", undefined, "anduimagui/inait")).toContain("[/:]anduimagui/inait")
  expect(remoteFindScript("repo")).toContain("$HOME/LOCAL/Github")
  expect(remoteFindScript("repo", "/remote/repo")).toContain("if git -C '/remote/repo' rev-parse --verify HEAD")
})

test("slug match requires a path boundary so prefix repos don't shadow", () => {
  const script = remoteFindScript("raggle-ai-scout", undefined, "anduimagui/raggle-ai-scout")
  const pattern = script.match(/grep -Eq "(.+?)"/)![1]
  const matches = (url: string) =>
    Bun.spawnSync(["sh", "-c", `echo "$1" | grep -Eq "${pattern}"`, "sh", url], {}).exitCode === 0
  expect(matches("https://github.com/anduimagui/raggle-ai-scout.git")).toBe(true)
  expect(matches("git@github.com:anduimagui/raggle-ai-scout")).toBe(true)
  expect(matches("https://github.com/anduimagui/raggle-ai-scout-ui.git")).toBe(false)
  expect(matches("https://github.com/anduimagui/raggle-ai-scout/subdir")).toBe(false)
})

test("repoSlugFromUrl parses https and ssh origin URLs", () => {
  expect(repoSlugFromUrl("https://github.com/anduimagui/inait.git")).toBe("anduimagui/inait")
  expect(repoSlugFromUrl("git@github.com:anduimagui/inait.git")).toBe("anduimagui/inait")
  expect(repoSlugFromUrl("not-a-url")).toBeUndefined()
})
