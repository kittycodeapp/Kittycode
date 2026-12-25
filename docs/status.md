# Status

What exists, and how it was checked. State of 24 December 2026.

- **App** — an end-to-end test drives the real application (Linux).
- **Test** — a unit or integration test covers the logic, not the interface.
- **Untested** — implemented, but nothing automated checks it.
- **Missing** — not there.

Nothing on this page has been checked on macOS.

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

lldb-dap 18 on Linux crashes while it exits. Purrsmith hides what it prints at that point.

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

## Platform

| Feature | State |
| --- | --- |
| Linux build from source | Checked |
| macOS: Rust code type checks and passes Clippy for Apple silicon | Checked (nothing linked or run) |
| macOS build, menu bar, signing, `.dmg` | Untested |
| Linux `.deb` package | App |
| Windows | Missing (not a goal yet) |

## Seen, not reproduced

- Twice in roughly 80 screenshots taken under software rendering (Linux, Xvfb), the command palette
  appeared as an empty box right after opening, once on Glass Pink and once on Purple. Its content
  was there when asked for. 100 further targeted tries did not show it, so it is unknown whether
  someone at a real screen would see it.
