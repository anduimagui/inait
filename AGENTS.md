# inait

TUI launcher (OpenTUI/React + Bun) that opens AI coding tools against local projects and remote devices.

## Test layout

- Keep all test files out of `src/`. Put them in `tests/`, mirroring the `src/` subfolders (for example `src/tui/actions.ts` is tested by `tests/tui/actions.test.ts`).
- Point test imports back at source with relative paths such as `../../src/tui/actions.ts`.

## Commands

Run from the repo root:

```bash
bun test
```

- Tests live anywhere; Bun discovers `*.test.*` files in `tests/` automatically. No `package.json` change is needed when adding or moving tests.
