<div align="center">

<img src="assets/logos/purrsmith-icon.svg" width="112" alt="Purrsmith logo">

# Purrsmith

**A small, soft, fast IDE.** Rust and Tauri underneath, Monaco on top, ten hand-made themes.

</div>

![Purrsmith with the Glass Pink theme](assets/screenshots/glass-pink.png)

> **Status: early (0.1.0).** Purrsmith is developed and tested on **Linux**. It is designed for
> macOS, but **no macOS build has been run yet**. Treat macOS as untested until this line
> disappears.

## What it does

- **Editor:** Monaco with TextMate highlighting, tabs, split editors, diff view, breadcrumbs,
  multi-cursor, find and replace, folding, minimap, format on save, local file history.
- **Language servers:** diagnostics, completion, hover, go to definition, references, rename and
  formatting through LSP (rust-analyzer, TypeScript, Pyright, clangd, gopls and more).
- **Debugger:** Debug Adapter Protocol with breakpoints, conditions, logpoints, stepping,
  variables, watches, call stack, debug console and exception breakpoints (lldb-dap, debugpy,
  gdb, Delve).
- **Terminal:** real PTY with your shell, tabs, splits, search.
- **Git:** changes, diffs, staging, commits, branches, merge conflicts, history, inline blame,
  fetch, pull and push through your own `git`.
- **Tasks:** `tasks.json`, npm scripts and Cargo commands; build tasks before debugging.
- **Extensions:** one Web Worker each, with permissions you see before enabling them.
- **Yours:** command palette, rebindable shortcuts with conflict detection, movable panels,
  multi-root workspaces, settings that are plain JSON.
- **Private:** no telemetry, no account, no cloud. Folders you have not trusted cannot run
  anything.

No AI features are included. [docs/ai-providers.md](docs/ai-providers.md) describes how an
optional, local-first interface could be added.

## Themes

| Candy | Glass Pink | Sakura | Lavender | Midnight |
| --- | --- | --- | --- | --- |
| ![](assets/screenshots/candy.png) | ![](assets/screenshots/glass-pink.png) | ![](assets/screenshots/sakura.png) | ![](assets/screenshots/lavender.png) | ![](assets/screenshots/midnight.png) |
| **Mono Glass** | **AMOLED Black** | **Purple** | **White** | **Black** |
| ![](assets/screenshots/mono-glass.png) | ![](assets/screenshots/amoled-black.png) | ![](assets/screenshots/purple.png) | ![](assets/screenshots/white.png) | ![](assets/screenshots/black.png) |

The screenshots are taken on Linux. Window decorations and font rendering differs on macOS.

## Install

There are no published releases yet. Build it from source.

### Requirements

- Rust through [rustup](https://rustup.rs), which installs the version named in `rust-toolchain.toml`
- Node.js 22 or newer
- **macOS 13.3 or newer** with Xcode Command Line Tools (`xcode-select --install`). The interface
  needs the WebKit of Safari 16.4; this minimum is derived from that and has not been tried.
- **Linux (Debian, Ubuntu):**

```bash
sudo apt-get install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

### Build

```bash
git clone https://github.com/realryz/purrsmith.git
```

```bash
cd purrsmith && npm install
```

```bash
npm run build
```

The application is written to `target/release/bundle/`. To run it while developing:

```bash
npm run dev
```

macOS builds are signed ad hoc and **not notarized**. A build you make yourself runs; a build
downloaded from somewhere else is stopped by Gatekeeper. Do not turn Gatekeeper off.

### Tools Purrsmith uses when they are installed

| For | Install |
| --- | --- |
| Rust | `rustup component add rust-analyzer` |
| TypeScript, JavaScript | `npm install -g typescript-language-server typescript` |
| Python | `npm install -g pyright`, and `python3 -m pip install debugpy` to debug |
| C, C++ | `clangd`; debugging uses `lldb-dap` (in the macOS command line tools) or `gdb` |
| Go | `gopls`, and `dlv` to debug |

*Settings → Language Servers* and *Settings → Debugger* show what was found.

## Keyboard

`⌘` is `Ctrl` on Linux. Every shortcut can be changed under *Keyboard Shortcuts* (`⌘K ⌘S`).

| Action | Shortcut | Action | Shortcut |
| --- | --- | --- | --- |
| Command palette | `⌘⇧P` | Go to file | `⌘P` |
| Toggle side bar | `⌘B` | Toggle panel | `⌘J` |
| Explorer | `⌘⇧E` | Search everywhere | `⌘⇧F` |
| Save / Save as | `⌘S` / `⌘⇧S` | Close / reopen tab | `⌘W` / `⌘⇧T` |
| Add next match | `⌘D` | Delete line | `⌘⇧K` |
| Move line | `⌥↑` `⌥↓` | Copy line | `⇧⌥↑` `⇧⌥↓` |
| Definition / references | `F12` / `⇧F12` | Start / stop debugging | `F5` / `⇧F5` |
| Terminal | ``⌃` `` | Settings | `⌘,` |

## What is tested, and what is not

"Tested" means an automated test exercises it, most of them by driving the real application on
Linux. The full table is in [docs/status.md](docs/status.md).

**Not there yet**

- Debugging JavaScript and TypeScript (no Node debug adapter is included).
- Problem matchers, background tasks and task dependencies.
- Open editors are not restored after a restart (folders and layout are).
- With several folders open, tasks and debugging use the first one, and source control shows one
  repository at a time.
- No extension marketplace, no auto update.
- Opening a folder by dropping it on the macOS Dock icon.

**Present but not verified**

- Everything on macOS: the menu bar, keyboard behaviour, the app bundle, signing.
- The GitHub workflows in `.github/`, which have never run.
- The Rust code type checks for Apple silicon Macs, but nothing was linked or run there.

## Documentation

- [Architecture](docs/architecture.md)
- [Writing extensions](docs/extensions.md) and the [marketplace plan](docs/marketplace.md)
- [Performance measurements](docs/performance.md)
- [Contributing](CONTRIBUTING.md), [security](SECURITY.md), [changelog](CHANGELOG.md)

## Development

```bash
npm run lint
```

```bash
npm test
```

End-to-end tests drive the real application and need Linux with `tauri-driver`,
`WebKitWebDriver`, a display and the language tools above:

```bash
npx tauri build --debug --no-bundle && node --test --test-concurrency=1 tests/e2e/*.test.mjs
```

## License

[MIT](LICENSE). Dependencies and their licenses are listed in
[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

Purrsmith's design is its own. [KittyCord](https://github.com/KittyCord-Production/kittycord)
(GPL-3.0) was read for inspiration; no code, style sheet or asset of it is used.
