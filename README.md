<div align="center">

<img src="assets/logos/kittycode-icon.svg" width="112" alt="KittyCode logo">

# KittyCode

**A small, soft, fast IDE.** Rust and Tauri underneath, Monaco on top, ten hand-made themes.

</div>

![KittyCode with the Glass Pink theme](assets/screenshots/glass-pink.png)

> **Status: early (0.1.0), nothing released yet.** Developed and tested on **Linux**. The
> installers for Windows, macOS (Intel) and Linux were built and started once on GitHub's
> machines; nobody has used KittyCode on a real Windows PC or Mac yet. Details:
> [docs/status.md](docs/status.md).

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
- **Private:** no telemetry, no account, no cloud of its own. Folders you have not trusted cannot
  run anything.
- **Discord presence:** once a Discord application ID is set in the settings, your profile shows
  the folder's name, the line you are on and the language's logo in your theme's colours, with a
  "Download now" button. The file's name and paths are never sent. Each part can be switched off
  under Settings, Privacy.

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

There are no published releases yet. Once there are, each one has these files:

| System | File | How |
| --- | --- | --- |
| Windows 10 and 11 | `KittyCode-windows-x64-setup.exe` | An installer wizard: license, folder, install |
| macOS 13.3 or newer | `KittyCode-macos-arm64.dmg` or `-x64.dmg` | Drag KittyCode into Applications |
| Linux | `KittyCode-linux-x86_64.AppImage` or `-amd64.deb` | Make it executable, or `apt install` it |

The builds are **not signed with a paid certificate**, so the system warns at the first start.
Windows: *More info*, then *Run anyway*. macOS: *System Settings → Privacy & Security → Open
Anyway*. Do not turn SmartScreen or Gatekeeper off.

To build it yourself:

### Requirements

- Rust through [rustup](https://rustup.rs), which installs the version named in `rust-toolchain.toml`
- Node.js 22 or newer
- **Windows:** the Microsoft C++ Build Tools and WebView2 (part of Windows 11)
- **macOS 13.3 or newer** with Xcode Command Line Tools (`xcode-select --install`). The interface
  needs the WebKit of Safari 16.4; this minimum is derived from that and has not been tried.
- **Linux (Debian, Ubuntu):**

```bash
sudo apt-get install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

### Build

```bash
git clone https://github.com/realryz/kittycode.git
```

```bash
cd kittycode && npm install
```

```bash
npm run build
```

The application is written to `target/release/bundle/`. To run it while developing:

```bash
npm run dev
```

### Tools KittyCode uses when they are installed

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

- Using the app on macOS and Windows: menu bar, keyboard, terminal, debugger. There the
  installers were only installed and started by a script.
- Starting the Apple silicon build: it is built, but never ran.
- Discord presence with the real Discord app: it was tested against a stand-in.
- The release workflow, which has never run.

## Website

`website/` is the project page in English and German. It offers the download that fits the
visitor's computer and runs the real interface in the browser on a made-up project
(`frontend/src/demo/`): files, Git and the shell there are imitations in memory, so nothing
touches the visitor's computer.

```bash
npm run build:site
```

```bash
npm run preview -w website
```

The `Website` workflow builds it into the branch `site`; [deploy/README.md](deploy/README.md) says
how an own server shows it at kittycode.dev.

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

KittyCode's design is its own. [KittyCord](https://github.com/KittyCord-Production/kittycord)
(GPL-3.0) was read for inspiration; no code, style sheet or asset of it is used.
