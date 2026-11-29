---
title: Keep the inait TUI and headless CLI in sync
type: open-source-code-research
date: 2026-11-29
---

# Keep the inait TUI and headless CLI in sync

## Summary

**Recommendation: use one shared launch function. Make the TUI and the devices CLI thin shells around it.**

Do not add a server, an event system, or a framework to solve this problem. The useful pattern from other projects is a shared application core with separate user-interface entry points. For inait, one `src/launch.ts` module is enough.

The main rule is:

> Share the complete operation, not only its helper functions.

## The current drift

The TUI launch path is in `src/tui/app.tsx`. The devices CLI repeats the same steps in `src/devices/cli.ts`:

1. Find the repository on the remote device.
2. Check that the provider binary exists.
3. Offer to install the provider.
4. Build the command arguments.
5. Start the process.

`src/tui/actions.ts` already shares the low-level helpers. That did not prevent drift:

- The TUI supports `apps/<slug>/open.sh` provider overrides. The CLI does not.
- The CLI supports `--dry-run`. The TUI does not need it.
- The two paths have different error handling and process exit points.
- A future change to remote discovery or installation must currently be made twice.

## Recommended structure

```text
src/tui/index.tsx       Provider/device picker and terminal renderer
src/devices/cli.ts      Argument parser and device/app lookup
          │                         │
          └───────────┬─────────────┘
                      ▼
src/launch.ts         The only launch workflow:
                      remote repo discovery, binary check,
                      install prompt, provider override,
                      command construction, dry-run, spawn
                      │
                      ▼
src/tui/actions.ts    Pure action, SSH, path, and argv helpers
src/config.ts         Paths and device configuration
```

### The shared contract

Use a small request and return an exit code:

```ts
type LaunchRequest = {
  app: Application
  action: Action
  dir: string
  device: DeviceInfo
  dryRun?: boolean
}

async function launchProvider(request: LaunchRequest): Promise<number>
```

`launchProvider` must not:

- import React or OpenTUI;
- parse command-line arguments;
- call `process.exit()`;
- remember the last selected provider.

Those jobs belong to the entry points. The TUI can keep writing `last-provider`, because that is a picker preference, not part of a launch.

### Concrete scenario

Alice selects Claude Code and Mac Studio in the TUI. The TUI closes its renderer, then calls `launchProvider`.

Bob runs `inait devices launch claude --device mac-studio --dry-run`. The CLI parses the arguments, finds the same application and device, then calls the same `launchProvider`.

Both now get the same repository search, SSH checks, installation offer, provider override, and final command. Alice's TUI only chooses the inputs and manages the display. Bob's CLI only chooses the inputs and reports the returned exit code.

## What other open-source projects do

Repository metadata was observed on 2026-11-29. Code links use fixed commits.

| Rank | Repository | UI frameworks | Pattern that matters | Caveat |
| --- | --- | --- | --- | --- |
| 1 | [Charm Crush](https://github.com/charmbracelet/crush) — Go, about 29k stars, FSL-1.1-MIT | Bubble Tea and Cobra | Both interactive and non-interactive commands build the same workspace and application service. | Larger client/server system than inait needs. Copy the boundary, not the infrastructure. |
| 2 | [OpenAI Codex](https://github.com/openai/codex) — Rust, about 137k stars, Apache-2.0 | Ratatui and Clap | TUI and `exec` use the same app-server protocol and in-process client. | Correct for multiple live clients, but too heavy for one local launch operation. |
| 3 | [Google Gemini CLI](https://github.com/google-gemini/gemini-cli) — TypeScript, about 109k stars, Apache-2.0 | Ink and Yargs | Both modes use the same core configuration and Gemini client. | Separate interactive and non-interactive loops still duplicate workflow. This is the pattern to avoid. |

### 1. Charm Crush: the closest model

The interactive Cobra command calls `setupWorkspaceWithProgressBar`, creates the Bubble Tea model, and starts the renderer:

- [Interactive entry point, `internal/cmd/root.go`, lines 133–186](https://github.com/charmbracelet/crush/blob/3141f4fcb66aae1bf184e5b50bf5ed82c4d757f9/internal/cmd/root.go#L133-L186)

The non-interactive `run` command uses the same local workspace setup, then calls the application service:

- [Headless entry point, `internal/cmd/run.go`, lines 68–174](https://github.com/charmbracelet/crush/blob/3141f4fcb66aae1bf184e5b50bf5ed82c4d757f9/internal/cmd/run.go#L68-L174)
- [Shared workspace setup, `internal/cmd/root.go`, lines 429–446](https://github.com/charmbracelet/crush/blob/3141f4fcb66aae1bf184e5b50bf5ed82c4d757f9/internal/cmd/root.go#L429-L446)

The application service also makes the interactive/headless difference explicit. Both initializers call one internal function with an `interactive` flag:

- [`RunNonInteractive`, `internal/app/app.go`, line 354](https://github.com/charmbracelet/crush/blob/3141f4fcb66aae1bf184e5b50bf5ed82c4d757f9/internal/app/app.go#L354)
- [Shared agent initialization, `internal/app/app.go`, lines 897–920](https://github.com/charmbracelet/crush/blob/3141f4fcb66aae1bf184e5b50bf5ed82c4d757f9/internal/app/app.go#L897-L920)

**Why it matters:** Bubble Tea and Cobra do not keep behavior in sync by themselves. Crush keeps the setup and application service shared, so each front end has little behavior to duplicate.

### 2. OpenAI Codex: a shared service boundary

Codex separates `codex-rs/tui`, `codex-rs/exec`, `codex-rs/core`, and app-server crates. The manifests verify the use of Ratatui, Clap, and the shared app-server client/protocol.

The headless `exec` path starts an in-process app-server client:

- [`run_exec_session`, `codex-rs/exec/src/lib.rs`, line 892](https://github.com/openai/codex/blob/8b2a4a40a9fd10b7371ceaaf4d9b3d2cdcdef4df/codex-rs/exec/src/lib.rs#L892)
- [In-process client creation, lines 1069–1071](https://github.com/openai/codex/blob/8b2a4a40a9fd10b7371ceaaf4d9b3d2cdcdef4df/codex-rs/exec/src/lib.rs#L1069-L1071)

The TUI starts its interface with shared backend sessions and an app-server session:

- [TUI backend and app startup, `codex-rs/tui/src/lib.rs`, lines 2360–2410](https://github.com/openai/codex/blob/8b2a4a40a9fd10b7371ceaaf4d9b3d2cdcdef4df/codex-rs/tui/src/lib.rs#L2360-L2410)

**Why it matters:** a common service contract gives every client the same session behavior. Inait does not need a protocol or daemon because its TUI and CLI can call one function in the same codebase.

### 3. Google Gemini CLI: shared core, but remaining workflow drift

The CLI package depends on `@google/gemini-cli-core`, Ink, and Yargs. Both modes get the same `GeminiClient` from the shared `Config` object:

- [Non-interactive client use, `nonInteractiveCli.ts`, line 276](https://github.com/google-gemini/gemini-cli/blob/60f8082b14ffa7f10b608270232f3f57b5abbec8/packages/cli/src/nonInteractiveCli.ts#L276)
- [Interactive client use, `AppContainer.tsx`, lines 1454–1456](https://github.com/google-gemini/gemini-cli/blob/60f8082b14ffa7f10b608270232f3f57b5abbec8/packages/cli/src/ui/AppContainer.tsx#L1454-L1456)

However, the non-interactive path owns its own turn loop and stream handling:

- [Non-interactive turn loop and `sendMessageStream`, lines 352–377](https://github.com/google-gemini/gemini-cli/blob/60f8082b14ffa7f10b608270232f3f57b5abbec8/packages/cli/src/nonInteractiveCli.ts#L352-L377)

The interactive path has a separate `useGeminiStream` hook.

**Why it matters:** sharing a client and configuration removes some duplication, but separate workflows can still change independently. For inait, the launch workflow itself must be shared.

## Recommended change for inait

1. Create `src/launch.ts` by moving the TUI's existing `launch()` workflow.
2. Change it to return an exit code instead of calling `process.exit()`.
3. Add the existing CLI `dryRun` option to that shared workflow.
4. Make the TUI destroy its renderer before calling `launchProvider()`. This removes the need for a `releaseTerminal` callback inside the workflow.
5. Replace the CLI's copied launch block with one call to `launchProvider()`.
6. Keep provider selection, `--dir`, `--device`, and `--dry-run` parsing in the CLI. Keep keyboard handling and the provider picker in the TUI.
7. Run the existing tests and compare one local and one remote launch through both entry points.

This change keeps the current behavior and removes the second implementation. It does not require Effect or any new dependency.

## Technology verification

| Repository | Claim | Source evidence | Verified |
| --- | --- | --- | --- |
| Crush | TUI and headless mode share setup and application state | `root.go`, `run.go`, and `app.go` linked above | Yes |
| Crush | Bubble Tea and Cobra are used | `go.mod` contains `charm.land/bubbletea/v2` and `github.com/spf13/cobra` | Yes |
| Codex | TUI and headless mode share an app-server boundary | `tui/src/lib.rs`, `exec/src/lib.rs`, and crate manifests | Yes |
| Codex | Ratatui and Clap are used | TUI/exec `Cargo.toml` files | Yes |
| Gemini CLI | Interactive and non-interactive modes share the core client | `AppContainer.tsx` and `nonInteractiveCli.ts` | Yes |
| Gemini CLI | Workflow loops remain separate | `nonInteractiveCli.ts` turn loop versus `useGeminiStream` in `AppContainer.tsx` | Yes |

## Verdict

**Use the Crush pattern at the smallest possible scale: one `launchProvider()` function, two thin entry points, and no launch behavior outside that function.**
