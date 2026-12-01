import { test, expect } from "bun:test"
import { join } from "node:path"

// End-to-end test of the real launcher under a real pty (via /usr/bin/script),
// replaying the terminal responses OpenTUI asks for (CPR, OSC 10/11, DECRPM,
// kitty keyboard/graphics, XTGETTCAP) — the path unit tests with testRender
// can't cover and the one that crashed once in Terminal.app.

const REPO = join(import.meta.dir, "../..")

// The responder must be piped by bash itself: macOS `script` rejects the
// socket-pair stdin that Bun.spawn gives it, but accepts a real bash pipe.
const HARNESS = `#!/bin/bash
{
  sleep 0.5
  printf '\\033[24;80R'
  printf '\\033]10;rgb:ffff/ffff/ffff\\033\\\\'
  printf '\\033]11;rgb:0000/0000/0000\\033\\\\'
  for n in 1016 2027 2031 2004 2026; do printf "\\033[?%s;2\\$y" "$n"; done
  printf '\\033[?0u'
  printf '\\033_Gi=31337;OK\\033\\\\'
  printf '\\033P1+r4d73=31\\033\\\\'
  sleep 1
  printf 'q'
  sleep 1
} | script -q /tmp/inait-pty-test.log bash -c "cd ${REPO} && TERM=xterm-256color bun src/tui/index.tsx"
echo "EXIT=$?"
`

test("inait TUI survives real-pty terminal responses and quits cleanly on q", async () => {
  if (!(await Bun.file("/usr/bin/script").exists())) return
  const harness = "/tmp/inait-pty-harness.sh"
  await Bun.write(harness, HARNESS)
  await Bun.$`chmod +x ${harness}`.quiet()

  const proc = Bun.spawn(["/bin/bash", harness], { stdout: "pipe", stderr: "pipe" })
  const timeout = setTimeout(() => proc.kill(), 20000)
  const stdout = await new Response(proc.stdout).text()
  const stderr = await new Response(proc.stderr).text()
  const exit = await proc.exited
  clearTimeout(timeout)

  expect(stderr).toBe("")
  // rendered the launcher UI
  expect(stdout).toContain("Open")
  expect(stdout).toContain("type to search")
  // quit via 'q' without a crash trace
  expect(stdout).toContain("EXIT=0")
  expect(stdout).not.toContain("Bun v")
})
