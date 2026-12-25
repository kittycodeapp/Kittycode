# Status

What exists, and how it was checked. State of 25 December 2026.

- **App** — an end-to-end test drives the real application (Linux).
- **Test** — a unit or integration test covers the logic, not the interface.
- **Untested** — implemented, but nothing automated checks it.
- **Missing** — not there.

Unless the platform table says otherwise, everything was checked on Linux only.

## Editor and workbench

| Feature | State |
| --- | --- |
| Open folder, explorer, open, edit, save, tabs, reopen closed tab, split editor | App |
| Create, rename, move, copy, trash; drag a file onto a folder | App |
| Quick open, command palette, search and replace across files | App |
| Syntax highlighting, editor shortcuts | App |
| Folding, multi-cursor, bracket pairs, minimap, find in file | Untested (Monaco's own) |
| Diff view, local file history, auto save | App |
| Multi-root workspaces | App |
| Recent folders | Test |
| Restore folders and layout after a restart | App |
| Restore open editors after a restart | Missing |
| Move views between side bar and panel, resize, hide | App |
| Settings page, ten themes, settings shared between windows | App |
| Rebind shortcuts, conflicts, reset | App |
| Import and export shortcuts | Untested (needs the system's file dialogs) |

## Terminal, Git, tasks

| Feature | State |
| --- | --- |
| Terminal: run commands, split, search | App |
| Terminal: several shells, links, copy on selection | Untested |
| Git: changes, diff, stage, commit, branches, merge conflicts, gutter, blame | App |
| Git: fetch, pull, push | Test (against a local remote); no network remote was tried |
| Tasks from `tasks.json`, npm, Cargo; build before debugging | App |
| Task problem matchers, background tasks, dependencies | Missing |

## Language servers

| Feature | State |
| --- | --- |
| rust-analyzer: diagnostics, completion, hover, definition, rename, format | App |
| TypeScript language server, Pyright: startup and diagnostics | App |
| References | Test |
| clangd, gopls, HTML, CSS, JSON, YAML, TOML, Markdown servers | Untested |

## Debugger

| Feature | State |
| --- | --- |
| LLDB with a Cargo project: breakpoints, stepping, variables, watch, evaluate | App |
| debugpy: conditions, exception breakpoints, pause, restart, stop | App |
| Logpoints, attaching to a running program | Test |
| GDB | Test |
| Delve (Go) | Untested |
| Node.js, browser JavaScript | Missing |

lldb-dap 18 on Linux crashes while it exits. KittyCode hides what it prints at that point.

Attaching to a running process needs the system to allow it. Ubuntu and others forbid it by
default (`kernel.yama.ptrace_scope`); the debugger's message says so.

Pausing a Python program in its first moments can show no call stack, because only debugpy's own
start-up code is running then. The view says so; continue and pause again.

## Extensions

| Feature | State |
| --- | --- |
| Install, enable, disable, uninstall, permissions, settings, themes, commands | App |
| Sandbox: no network, storage or threads; file access limited to the open folder | App |
| Marketplace, signing, automatic updates | Missing |

## Discord presence

| Feature | State |
| --- | --- |
| Folder, line, language, theme logo, download button; hiding the folder; switching off | App, against a stand-in for Discord |
| With the real Discord app | Untested |
| Windows named pipe | Test, in CI |
| Pictures visible in Discord | Not yet: they are served by the website, which is not online |

It stays off until a Discord application ID is entered or built in.

## Platform

"CI" is GitHub's own machines, without a person looking at the screen.

| Feature | State |
| --- | --- |
| Linux: build from source, all checks, end-to-end tests | Checked, here and in CI |
| Linux `.deb` and AppImage: install, start | Checked in CI |
| Windows installer: build, silent install, start, uninstall | Checked in CI |
| Windows: unit tests | Checked in CI |
| Windows: end-to-end tests | Not passing: Microsoft's web driver cannot start a session (`DevToolsActivePort`) |
| Windows installer wizard, clicked through by a person | Untested |
| macOS Intel: build, `.dmg`, ad-hoc signature, start | Checked in CI |
| macOS Apple silicon: build | Checked in CI (built on Intel; never started) |
| macOS menu bar, keyboard, terminal, debugger | Untested |

On CI's Linux machine, which has no desktop, the installed packages needed about 30 seconds
until usable; on the development machine it takes 2. The cause has not been looked into.

## Website

| Feature | State |
| --- | --- |
| Detects Windows, macOS, Linux, phones and tablets | Test, with the names browsers give |
| Demo: edit, save, search, diff, commit, terminal, themes | Checked in Chromium by script |
| Demo: open and run a script | Checked in WebKit, the engine of Safari |
| Firefox, real Safari, real phones | Untested |
| Server script `deploy/install.sh`: install, update, broken download, uninstall | Tested with a stand-in for systemd; never on a real server |
| Online at kittycode.dev | Not yet: tunnel and DNS exist, the server script has not been run |

## Seen, not reproduced

- Twice in roughly 80 screenshots taken under software rendering (Linux, Xvfb), the command palette
  appeared as an empty box right after opening, once on Glass Pink and once on Purple. Its content
  was there when asked for. 100 further targeted tries did not show it, so it is unknown whether
  someone at a real screen would see it.
