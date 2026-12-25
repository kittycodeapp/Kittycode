# Architecture

```
frontend/                 React, TypeScript, Monaco, Shiki, xterm.js
      |  Tauri IPC: commands and channels
apps/desktop/src-tauri/   thin layer: commands, windows, the macOS menu
      |
crates/                   no dependency on Tauri, testable on their own
```

| Crate | Does |
| --- | --- |
| `fs` | Listing, reading, atomic writing, watching; keeps encoding, BOM and line endings |
| `search` | File list, fuzzy matching, text search and replace (ripgrep's libraries) |
| `git` | Runs the user's `git` and parses its porcelain output |
| `terminal` | PTY sessions with flow control |
| `protocol` | Starts processes and frames messages (`Content-Length`) for LSP and DAP |
| `language-server` | Which servers exist and where they are installed |
| `debugger` | Which debug adapters exist and where they are installed |
| `settings` | JSON configuration files and an SQLite state database |
| `extensions` | Installing, validating and permission checks for extensions |

## Decisions

- **Protocol logic in TypeScript.** Rust only moves framed messages. The LSP client and the debug
  session sit behind a `Transport` interface, so the unit tests run them in Node against real
  language servers and debug adapters.
- **Git through the CLI**, so SSH keys, credential helpers and hooks behave as in your terminal.
- **TextMate grammars through Shiki**, not Tree-sitter: Monaco needs tokens, and Shiki delivers
  them for every language in scope, TSX and TOML included.
- **One command registry** feeds the palette, shortcuts, menus and buttons. A button cannot exist
  without a command behind it.
- **Views** appear only once they are listed in `frontend/src/layouts/ViewHost.tsx`.
- **Themes are data.** `themes/<id>/theme.json` holds every color; the loader turns them into CSS
  variables, a Monaco theme and terminal colors. Components never contain color literals.

## Where things live

| Path | Contents |
| --- | --- |
| `frontend/src/app` | Start-up, the commands, the window |
| `frontend/src/editor` | Monaco setup, tabs, documents, highlighting |
| `frontend/src/lsp`, `dap`, `debug`, `tasks`, `git` | The tools |
| `frontend/src/extensions` | The extension host and its view |
| `frontend/src/state`, `commands`, `lib`, `components`, `styles` | Shared pieces |

## Trust

A folder that has not been trusted gets no language server, debugger, task or Git hook. The check
for starting processes is made in Rust (`process_start`), not only in the interface.

## Testing

- `cargo test` — the crates and the desktop layer.
- `npm test -w frontend` — protocol clients against real servers and adapters; parsers; a test
  that every setting is read and every bound key names an existing command.
- `tests/e2e` — the built application, driven with a small WebDriver client of our own: on Linux
  through `tauri-driver` and `WebKitWebDriver`, on Windows through `msedgedriver`, attached to the
  web view of an application the tests start themselves. macOS has no WebDriver for WKWebView.

Two quirks of `WebKitWebDriver` matter when writing tests: after a synthetic right click it
releases the wrong button, and it does not always hold Shift for typed characters that need it.
