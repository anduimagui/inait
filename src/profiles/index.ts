// Profile launch: `inait <profile-slug>` pins a session to one app on one device,
// skipping the TUI. Profiles live in ~/.cache/inait/config.json (see src/config.ts).
import { loadConfig } from "../config.ts"
import { launchProvider } from "../launch.ts"
import { defaultAction, type Action, type Application, type DeviceInfo } from "../tui/actions.ts"
import { devices, radar } from "../tui/app.tsx"

/** Launch a profile's pinned app on its pinned device. Returns the exit code. */
export async function launchProfile(slug: string, opts: { dryRun?: boolean } = {}): Promise<number> {
  const profile = await loadConfig().then((c) => c.profiles.find((p) => p.slug === slug))
  if (!profile) {
    console.error(`No profile '${slug}' in inait — run to list profiles:`)
    console.error(`  inait profile list`)
    return 1
  }
  const apps: Application[] = (await radar()).filter((a) => defaultAction(a))
  const app = apps.find((a) => a.slug === profile.app)
  const devs = await devices()
  const device: DeviceInfo = devs.find((d) => d.slug === profile.device) ?? { slug: "local", name: "This device" }
  const action: Action | undefined = app && defaultAction(app)
  if (!app || !action) {
    console.error(`Profile '${profile.slug}': no application '${profile.app}' in the radar schema`)
    return 1
  }
  const dir = profile.dir ?? process.cwd()
  return launchProvider({ app, action, dir, device, dryRun: opts.dryRun })
}
