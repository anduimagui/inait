// Short launch form: `inait <app> [@device] [dir] [prompt words…]` — e.g.
// `inait claude @macbook-pro /repo fix the login bug`.
// The TUI copies this via ctrl+y instead of the full ssh argv.
// Flags: --continue/-c resumes the most recent session in that dir.

export interface CliLaunch {
  app: string
  device?: string // device slug without the leading @
  dir?: string
  prompt?: string
  cont?: boolean
}

export function parseCli(appSlugs: string[], args: string[]): CliLaunch | undefined {
  const [first, ...rest] = args
  if (!first || first.startsWith("-") || first.startsWith("@")) return undefined
  if (!appSlugs.includes(first)) return undefined
  const cont = rest.includes("-c") || rest.includes("--continue")
  const positional = rest.filter((a) => a !== "-c" && a !== "--continue")
  let device: string | undefined
  if (positional[0]?.startsWith("@")) {
    device = positional[0].slice(1)
    positional.shift()
  }
  // first remaining positional is the dir (may be missing); the rest is the prompt
  let dir: string | undefined
  if (positional[0]) {
    dir = positional[0]
    positional.shift()
  }
  const prompt = positional.join(" ") || undefined
  return { app: first, device, dir, prompt, ...(cont ? { cont: true } : {}) }
}

/** Short, pasteable launch command for a TUI selection. The trailing
 *  "prompt…" placeholder shows that everything after the dir is the prompt. */
export function shortCommand(appSlug: string, deviceSlug: string | undefined, dir: string): string {
  return `inait ${appSlug}${deviceSlug ? ` @${deviceSlug}` : ""} ${dir} "prompt…"`
}
