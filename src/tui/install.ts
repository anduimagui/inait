// Interactive y/N prompt + inherited-stdio runner, shared by the TUI and the
// headless devices CLI. Uses node:child_process so it works under both runtimes.
import readline from "node:readline/promises"
import { spawn } from "node:child_process"

export async function askYesNo(question: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = (await rl.question(`${question} \x1b[1m[y/N]\x1b[0m `)).trim().toLowerCase()
    return answer === "y" || answer === "yes"
  } catch (error) {
    // Ctrl+C / Ctrl+D at the prompt means "no", not a crash
    if (error instanceof Error && (error.name === "AbortError" || (error as { code?: string }).code === "ABORT_ERR")) {
      process.stdout.write("\n")
      return false
    }
    throw error
  } finally {
    rl.close()
  }
}

/** Spawns argv with inherited stdio and resolves the exit code. */
export function runInherit(argv: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const [cmd, ...args] = argv
    const proc = spawn(cmd!, args, { stdio: "inherit" })
    proc.on("exit", (code) => resolve(code ?? 1))
    proc.on("error", reject)
  })
}
