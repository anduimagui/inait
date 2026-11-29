# Contributing

Contributions are welcome.

## Development Setup

inait runs on [Bun](https://bun.sh) with React and OpenTUI. No global install of the project is needed to develop it.

```sh
git clone https://github.com/anduimagui/inait
cd inait
bun install
```

## Running

```sh
bun run tui        # the fullscreen TUI launcher
bun run devices    # the devices CLI (init, add, list, test, path)
```

## Making Changes

1. Fork the repository.
2. Create a feature branch.
3. Make changes.
4. Run tests with `bun test`.
5. Commit with a clear message.
6. Push the branch.
7. Open a pull request.

## Test Layout

- Test files live in `tests/`, never in `src/`.
- Folders mirror `src/` (for example `src/tui/actions.ts` is tested by `tests/tui/actions.test.ts`).
- Test imports point back at source with relative paths such as `../../src/tui/actions.ts`.

## Code Style

- TypeScript, ES modules (`"type": "module"`).
- Keep the launch workflow shared between the TUI and the devices CLI in `src/launch.ts`. Entry points only parse input and report results.
- Do not add dependencies for problems the standard library or Bun APIs already solve.

## Reporting Issues

Include a clear description, reproduction steps, expected behavior, actual behavior, and your OS plus Bun version.
