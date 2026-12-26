# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/), versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.5.4] - 2026-12-26

### Fixed

- macOS: in full screen the title bar no longer keeps room for the three window buttons, which are
  away there, so the icon and the tabs start at the left edge.

## [0.5.3] - 2026-12-26

### Changed

- A new layout. With one editor its tabs sit in the title bar, and the views are switched from a
  row on top of the side bar instead of a bar of its own.
- The side bar and the editor are two cards of one shape, with the same rounding and the same gap
  around each.
- Windows and Linux: the menus open from one button beside the icon. macOS keeps the menu at the
  top of the screen.
- Clicking the view that is already open no longer hides the side bar. The button in the title bar
  and *Toggle Side Bar* still do.
- Corners are less rounded again.

### Fixed

- With the side bar on the right, the edge that resizes it is now between it and the editor.

## [0.5.2] - 2026-12-26

### Changed

- AI agents: one *Connect* button installs a missing program and then signs in. A status strip
  says what is going on from the first moment, and the command is the terminal's first line.
- AI agents: Claude, ChatGPT and Cursor are shown as connected when their program says so.
- AI agents: *Connect* for Gemini now signs in with `agy login`.

### Fixed

- AI agents: the view no longer shows an empty box while an installer downloads without saying
  anything.
- AI agents: installing ChatGPT no longer stops at the question whether to start Codex, so the
  sign-in follows by itself.
- AI agents: on Linux an installer no longer stops to ask about the `PATH`.
- Terminal: links that a program marks as such, as Claude's sign-in link, now open in the browser
  when clicked.
- Source control: committing right after staging no longer asks to stage everything because the
  status on screen has not caught up yet.
- Source control: the Enter of Ctrl+Enter no longer goes on to answer the question it opens.

## [0.5.1] - 2026-12-25

### Added

- AI agents: the extension *AI Agents* adds a button to the bar on the left. The view behind it
  runs Claude Code, Codex (ChatGPT), GitHub Copilot, Cursor and Antigravity (Gemini) beside your
  code. Each is the provider's own program and signs you in with your own account.

### Changed

- A calmer look: corners are rounded less, menus and drop-down lists are new, the command palette
  has a search line, headings are no longer in capitals and the status bar is quiet.

## [0.5.0] - 2026-12-25

### Added

- The Extensions view searches the marketplace and installs and updates from it. Every extension
  has a page with its publisher, downloads, permissions and, where it has one, its README.
- "Add to KittyCode": a link from the marketplace opens KittyCode, shows what the extension may do
  and installs it once you agree.
- Four extensions to start with: JSON Tools, Encode and Decode, Case Converter and Markdown Tools.
- Extensions can be sent in on the marketplace website; they are checked, reviewed and added by
  pull request.
- A new "About KittyCode" window with the version, the system, links and a button that copies the
  details for a bug report.

### Changed

- Starting KittyCode again while it runs opens a window of the running one, on Windows and Linux.
- Discord also shows the file's name and the number of errors. Whoever sees your profile can read
  the name; both can be switched off under *Settings, Privacy*.

## [0.4.0] - 2026-12-25

### Changed

- Updates have a window of their own: it opens at start when a new version is out, shows what it
  brings and how far the download is, and says what is new after the restart.

### Fixed

- Saving again right after a save, or auto save doing so, could report that another program had
  changed the file.

## [0.3.0] - 2026-12-25

### Added

- Liquid Glass, a theme with nine colors and an adjustable strength.
- Eight themes: Ocean, Neon, Sunset, Mocha, Matcha, Peach, Mint and Arctic.
- File icons to choose from: letters, language logos, or logos in the theme's color.
- Folder icons to choose from: outline, filled, colored by purpose, or with cat ears.

### Fixed

- A setting changed right after another could show its old value for a moment.

## [0.2.0] - 2026-12-25

Versions before this one cannot update themselves: install this one by hand, once.

### Added

- Automatic updates through `update.kittycode.dev`, signed, with a notice to restart, and
  *Help, Check for Updates*.
- Windows and Linux: a menu bar with File, Edit, Selection, View, Go, Run, Terminal and Help.
- Windows: a title bar of the application's own, in the colors of the theme.

### Changed

- macOS: the disk image opens as a designed window, with the way into Applications drawn and the
  first start explained. The system menu gained View, Go and Terminal.

### Fixed

- Windows: the cursor could stand inside the letters, more so the further right.
- Windows: stopping a debug session attached to a running program could end that program.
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
