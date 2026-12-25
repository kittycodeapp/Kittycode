# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/), versions follow
[Semantic Versioning](https://semver.org/).

## [0.1.1] - 2026-12-25

### Changed

- macOS: the disk image opens as a designed window, with the way into Applications drawn and the
  first start explained.

### Fixed

- Opening the list of color themes no longer switches to the first theme for a moment, which
  showed as a flash and a short freeze.

## [0.1.0] - 2026-12-25

The first version.

### Added

- Editor with tabs, splits, diff view, breadcrumbs, local file history and multi-root workspaces.
- Explorer, quick open, command palette, search and replace across files.
- Ten themes with live preview, and a settings page.
- Rebindable keyboard shortcuts with conflict detection, import and export.
- Integrated terminal with tabs, splits and search.
- Git: changes, diffs, commits, branches, conflicts, history, blame, fetch, pull, push.
- Language server support and a debugger for LLDB, debugpy, GDB and Delve.
- Tasks from `tasks.json`, npm scripts and Cargo.
- Windows support: PowerShell, Command Prompt and Git Bash in the terminal, and an installer
  wizard.
- AppImage for Linux and separate disk images for Apple silicon and Intel Macs.
- Extensions in sandboxed workers with declared permissions.
- Workspace trust.
- Discord presence: folder name, line number and the language's logo in the chosen theme, with a
  download button. It can be switched off.

### Known limitations

See "Limits" in the [README](README.md#limits). Nobody has used it on a real Windows PC or Mac yet.
