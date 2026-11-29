import { test, expect } from "bun:test"
import { remoteFindScript, repoSlugFromUrl } from "../src/git.ts"

test("remoteFindScript matches remote.origin.url by owner/repo slug, name as fallback", () => {
  expect(remoteFindScript("repo")).toContain(`basename "$d"`)
  expect(remoteFindScript("repo", undefined, "anduimagui/inait")).toContain(`*'anduimagui/inait'*`)
  expect(remoteFindScript("repo")).toContain("$HOME/LOCAL/Github")
  expect(remoteFindScript("repo", "/remote/repo")).toContain("if git -C '/remote/repo' rev-parse --verify HEAD")
})

test("repoSlugFromUrl parses https and ssh origin URLs", () => {
  expect(repoSlugFromUrl("https://github.com/anduimagui/inait.git")).toBe("anduimagui/inait")
  expect(repoSlugFromUrl("git@github.com:anduimagui/inait.git")).toBe("anduimagui/inait")
  expect(repoSlugFromUrl("not-a-url")).toBeUndefined()
})
