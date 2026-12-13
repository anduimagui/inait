import { test, expect } from "bun:test"
import { shellQuote } from "../../src/tui/actions.ts"
import { actionRows, commandBinary, defaultAction, fetchUrl, launchArgv, missingCheck, tmuxWrap, REMOTE_PATH_FIX, SSH_DIRECT, type Action } from "../../src/tui/actions.ts"

const app = {
  slug: "amp", name: "Amp",
  launchers: [
    { id: "prompt", kind: "command", urlTemplate: "cd {absolutePath} && echo {prompt} | amp", variables: [{ key: "absolutePath" }, { key: "prompt" }] },
    { id: "open", kind: "command", intent: "new-session", urlTemplate: "cd {absolutePath} && amp", variables: [{ key: "absolutePath" }] },
    { id: "resume", kind: "command", intent: "resume-session", urlTemplate: "amp resume", variables: [{ key: "absolutePath" }] },
  ],
  deeplinks: [{ id: "link", kind: "deeplink", urlTemplate: "amp://open?path={absolutePath}", variables: [{ key: "absolutePath" }] }],
}

test("default action prefers cd-command", () => {
  expect(defaultAction(app)!.template).toBe("cd {absolutePath} && amp")
})

test("action rows skip resume and multi-var launchers", () => {
  expect(actionRows(app).map((r) => r.id)).toEqual(["open", "link"])
})

test("launch argv wraps ssh (direct connection) for remote devices", () => {
  expect(launchArgv({ kind: "command", template: "cd {absolutePath} && amp" }, "/tmp/x", "testhost"))
    .toEqual(["ssh", "-tt", ...SSH_DIRECT, "testhost", `bash -lc ${shellQuote(REMOTE_PATH_FIX + tmuxWrap("cd /tmp/x && amp", "/tmp/x"))}`])
  expect(launchArgv({ kind: "command", template: "cd {absolutePath} && amp" }, "/tmp/x"))
    .toEqual(["bash", "-c", "cd /tmp/x && amp"])
  expect(launchArgv({ kind: "deeplink", template: "amp://open?path={absolutePath}" }, "/tmp/x"))
    .toEqual(["open", fetchUrl("amp://open?path={absolutePath}", "/tmp/x")])
})

test("commandBinary extracts the tool from a cd-command", () => {
  expect(commandBinary("cd {absolutePath} && claude")).toBe("claude")
  expect(commandBinary("cd {absolutePath} && echo {prompt} | amp")).toBe("echo")
  expect(commandBinary("amp://open?path={absolutePath}")).toBeUndefined()
})

test("missingCheck probes the right device", () => {
  const cmd: Action = { kind: "command", template: "cd {absolutePath} && claude" }
  expect(missingCheck(cmd, "/tmp/x", "testhost")!.probe).toEqual(["ssh", "-tt", ...SSH_DIRECT, "testhost", `bash -lc '${REMOTE_PATH_FIX}command -v claude >/dev/null'`])
  expect(missingCheck(cmd, "/tmp/x")!.probe).toEqual(["bash", "-c", "command -v claude >/dev/null"])
  expect(missingCheck({ kind: "deeplink", template: "x" }, "/tmp/x")).toBeUndefined()
})

test("remote ssh argv quotes the bash -c payload for the remote shell", () => {
  expect(launchArgv({ kind: "command", template: "cd {absolutePath} && amp" }, "/tmp/x", "testhost"))
    .toEqual(["ssh", "-tt", ...SSH_DIRECT, "testhost", `bash -lc ${shellQuote(REMOTE_PATH_FIX + tmuxWrap("cd /tmp/x && amp", "/tmp/x"))}`])
})
