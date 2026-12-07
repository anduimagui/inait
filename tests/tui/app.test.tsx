import { test, expect } from "bun:test"
import { act } from "react"
import { testRender } from "@opentui/react/test-utils"
import { App, devices, radar } from "../../src/tui/app.tsx"
import { defaultAction } from "../../src/tui/actions.ts"

// real schema data from the cache (fetched on demand by radar())
const apps = (await radar()).filter((a) => defaultAction(a))
const devs = await devices()

async function render() {
  const launched: { app: string; dev: string }[] = []
  const setup = await testRender(
    <App
      apps={apps}
      devs={devs}
      dir="/tmp/proj"
      online={new Map([["local", true], ["omarchy", true], ["mac-studio", true], ["macbook-pro", false]])}
      onLaunch={(app, _action, dev) => launched.push({ app: app.slug, dev: dev.slug })}
    />,
    { width: 80, height: 24 },
  )
  await setup.waitForFrame((f) => f.includes("search:"))
  // mockInput events must be wrapped in act when IS_REACT_ACT_ENVIRONMENT is set by testRender
  const press = async (key: "down" | "right" | "enter") =>
    act(async () => {
      await setup.mockInput[key === "enter" ? "pressEnter" : "pressArrow"](key as any)
      await new Promise((r) => setTimeout(r, 20))
    })
  const type = async (text: string) =>
    act(async () => {
      await setup.mockInput.typeText(text)
      await new Promise((r) => setTimeout(r, 20))
    })
  return { setup, launched, press, type }
}

test("renders providers (windowed), devices, and footer without overlap", async () => {
  const { setup } = await render()
  const frame = setup.captureCharFrame()
  // first window of providers is visible
  for (const a of apps.slice(0, 10)) expect(frame).toContain(a.name)
  for (const d of devs.filter((x) => !x.ssh)) expect(frame).toContain(d.name) // "This device" only — offline remote hidden
  expect(frame).toContain("Open /tmp/proj in")
  expect(frame).toContain("type to search · enter: open · ←/→ device · ctrl+y: copy cmd · q: quit")
  // no overflow: the device label appears exactly once
  expect(frame.split("Device (left/right)").length - 1).toBe(1)
  await setup.dispose()
})

test("down arrows scroll the window; right moves device; enter launches", async () => {
  const { setup, launched, press } = await render()
  // walk to the last provider
  for (let i = 0; i < apps.length - 1; i++) await press("down")
  await setup.waitForVisualIdle()
  expect(setup.captureCharFrame()).toContain(apps[apps.length - 1]!.name)
  await press("right")
  await setup.waitForFrame((f) => f.includes(`[✓ ${devs[1]!.name}]`))
  await press("enter")
  await setup.waitForVisualIdle()
  expect(launched).toEqual([{ app: apps[apps.length - 1]!.slug, dev: devs[1]!.slug }])
  await setup.dispose()
})

test("typing filters providers; backspace unfilters", async () => {
  const { setup, type } = await render()
  await type("cur")
  await setup.waitForVisualIdle()
  const frame = setup.captureCharFrame()
  expect(frame).toContain("search: cur")
  expect(frame).toContain("Cursor")
  expect(frame).not.toContain("Amp")
  await act(async () => {
    for (let i = 0; i < 3; i++) {
      setup.mockInput.pressBackspace()
      await new Promise((r) => setTimeout(r, 10))
    }
  })
  await setup.waitForVisualIdle()
  expect(setup.captureCharFrame()).toContain("Amp")
  await setup.dispose()
})

test("offline device is hidden and left/right skips it", async () => {
  const { setup, press } = await render()
  await setup.waitForVisualIdle()
  expect(setup.captureCharFrame()).not.toContain("macbook-pro")
  // cycle right repeatedly: selection must never land on the hidden offline device
  for (let i = 0; i < 6; i++) {
    await press("right")
    const frame = setup.captureCharFrame()
    expect(frame).not.toContain("macbook-pro")
  }
  // wraps through every online device (incl. back to This device)
  expect(setup.captureCharFrame()).toContain("This device")
  await setup.dispose()
})
