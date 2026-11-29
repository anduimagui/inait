# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project follows [Semantic Versioning](https://semver.org/) where practical.

## [Unreleased]

### Added

- First public release.
- Fullscreen TUI picker for opening a folder in AI coding tools on local and remote devices.
- Devices CLI (`bun run devices`) for managing target machines in `~/.cache/inait/config.json`.
- Shared launch workflow (`src/launch.ts`) used by both the TUI and the CLI, with remote repo discovery, install prompts, and provider overrides.
- `install.sh` writes a `~/.local/bin/inait` launcher.
