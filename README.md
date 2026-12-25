<div align="center">

<img src="assets/logos/kittycode-icon.svg" width="128" alt="KittyCode logo">

# KittyCode

**The code editor that purrs.**<br>
A small, soft, fast IDE with a terminal, Git, a debugger, hand-made themes and Liquid Glass.

[![Latest release](https://img.shields.io/github/v/release/kittycodeapp/kittycode?color=ff6fb5&label=release)](https://github.com/kittycodeapp/kittycode/releases/latest)
[![CI](https://github.com/kittycodeapp/kittycode/actions/workflows/ci.yml/badge.svg)](https://github.com/kittycodeapp/kittycode/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-9d7bff)](LICENSE)

### Download

[**Windows**](https://github.com/kittycodeapp/kittycode/releases/latest/download/KittyCode-windows-x64-setup.exe)
&nbsp;&nbsp;·&nbsp;&nbsp;
[**macOS, Apple silicon**](https://github.com/kittycodeapp/kittycode/releases/latest/download/KittyCode-macos-arm64.dmg)
&nbsp;&nbsp;·&nbsp;&nbsp;
[**macOS, Intel**](https://github.com/kittycodeapp/kittycode/releases/latest/download/KittyCode-macos-x64.dmg)
&nbsp;&nbsp;·&nbsp;&nbsp;
[**Linux AppImage**](https://github.com/kittycodeapp/kittycode/releases/latest/download/KittyCode-linux-x86_64.AppImage)
&nbsp;&nbsp;·&nbsp;&nbsp;
[**Debian, Ubuntu**](https://github.com/kittycodeapp/kittycode/releases/latest/download/KittyCode-linux-amd64.deb)

</div>

![KittyCode with the Glass Pink theme](assets/screenshots/glass-pink.png)

> **An early version.** KittyCode is developed and tested on Linux. The Windows and macOS
> downloads were installed and started by a script, but nobody has used them on a real PC or Mac
> yet. Please [report what breaks](https://github.com/kittycodeapp/kittycode/issues).

## What it does

| | |
| --- | --- |
| **Editor** | Monaco with TextMate highlighting, tabs, split editors, diff view, multi-cursor, minimap, format on save, local file history |
| **Languages** | Diagnostics, completion, hover, go to definition, rename and formatting through language servers |
| **Debugger** | Breakpoints, conditions, logpoints, stepping, variables, watches and call stack through the Debug Adapter Protocol |
| **Terminal** | Your own shell in a real PTY, with tabs, splits and search |
| **Git** | Diffs, staging, commits, branches, merge conflicts, history and inline blame |
| **Tasks** | `tasks.json`, npm scripts and Cargo, also before debugging |
| **Extensions** | Search and install them inside the app or from the [marketplace](https://marketplace.kittycode.dev/). Sandboxed, with permissions you see first |
| **Yours** | Command palette, every shortcut changeable, movable panels, several folders at once |
| **AI agents** | Claude, ChatGPT, GitHub Copilot, Cursor and Gemini beside your code, with their own programs and your own account, once you add the *AI Agents* extension |
| **Private** | No telemetry, no account of its own. Folders you have not trusted cannot run anything |

Under the hood: Rust, Tauri 2, React and Monaco.

## Themes

**Liquid Glass** is clear glass over colored light. Click it and choose one of nine colors and how
strong the effect is. It is drawn inside the window; the desktop does not show through.

![Liquid Glass](assets/screenshots/liquid-glass.png)

Eighteen more, each with a live preview:

| **Candy** | **Glass Pink** | **Sakura** |
| --- | --- | --- |
| ![Candy](assets/screenshots/candy.png) | ![Glass Pink](assets/screenshots/glass-pink.png) | ![Sakura](assets/screenshots/sakura.png) |
| **Lavender** | **Midnight** | **Mono Glass** |
| ![Lavender](assets/screenshots/lavender.png) | ![Midnight](assets/screenshots/midnight.png) | ![Mono Glass](assets/screenshots/mono-glass.png) |
| **AMOLED Black** | **Purple** | **Ocean** |
| ![AMOLED Black](assets/screenshots/amoled-black.png) | ![Purple](assets/screenshots/purple.png) | ![Ocean](assets/screenshots/ocean.png) |
| **Neon** | **Sunset** | **Mocha** |
| ![Neon](assets/screenshots/neon.png) | ![Sunset](assets/screenshots/sunset.png) | ![Mocha](assets/screenshots/mocha.png) |
| **Matcha** | **White** | **Peach** |
| ![Matcha](assets/screenshots/matcha.png) | ![White](assets/screenshots/white.png) | ![Peach](assets/screenshots/peach.png) |
| **Mint** | **Arctic** | **Black** |
| ![Mint](assets/screenshots/mint.png) | ![Arctic](assets/screenshots/arctic.png) | ![Black](assets/screenshots/black.png) |

## Icons

Under *Settings, Themes*: files as letters, language logos or logos in the theme's color, and
folders plain, outlined, filled, colored by what they hold, or with cat ears.

## Discord presence

While KittyCode and the Discord desktop app are open, your profile shows the folder's name, the
file's name, the line you are on, the number of errors (not of warnings) and the language's logo in
your theme's colors (newer themes borrow the closest ones), with a "Download now" button. It is on
by default. Paths and what is in your files are never sent. The folder name, the file name and the
number of errors can each be switched off under *Settings, Privacy*, or the whole activity.

## Updates

KittyCode asks `update.kittycode.dev` for the newest version, at start and every few hours. A new
one opens a window that shows what it brings, downloads it, checks its signature and offers to
restart. Nothing about you or your files is sent. It can be switched off under *Settings, Privacy*,
and *Help, Check for Updates* looks at once.

## Install

| System | File | How |
| --- | --- | --- |
| Windows 10 and 11 | `KittyCode-windows-x64-setup.exe` | An installer wizard: license, folder, install |
| macOS 13.3 or newer | `KittyCode-macos-arm64.dmg` or `-x64.dmg` | Drag KittyCode into Applications |
| Linux | `KittyCode-linux-x86_64.AppImage` or `-amd64.deb` | Make it executable, or `sudo apt install ./` it |

The builds are **not signed with a paid certificate**, so your system warns at the first start.
Windows: *More info*, then *Run anyway*. macOS: *System Settings, Privacy & Security, Open Anyway*.
Do not turn SmartScreen or Gatekeeper off.

### Tools KittyCode uses when they are installed

| For | Install |
| --- | --- |
| Rust | `rustup component add rust-analyzer rust-src`; debugging uses `lldb-dap` or `gdb`. On Windows take LLVM 23 or newer: LLVM 20 ends the session when it reads variables |
| TypeScript, JavaScript | `npm install -g typescript-language-server typescript` |
| Python | `npm install -g pyright`, and `python3 -m pip install debugpy` to debug |
| C, C++ | `clangd`; debugging uses `lldb-dap` (in the macOS command line tools) or `gdb` |
| Go | `gopls`, and `dlv` to debug |

*Settings, Language Servers* and *Settings, Debugger* show what was found.

## Keyboard

`⌘` is `Ctrl` on Windows and Linux. Every shortcut can be changed under *Keyboard Shortcuts*
(`⌘K ⌘S`).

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

## Limits

- No debugging of JavaScript and TypeScript (no Node debug adapter is included).
- No problem matchers, background tasks or task dependencies.
- Open editors are not restored after a restart (folders and layout are).
- With several folders open, tasks and debugging use the first one, and source control shows one
  repository at a time.
- No AI suggestions while you type. The AI agents are the providers' own programs in a side
  view.
- Not verified: keyboard, terminal and debugger on real Macs and Windows PCs, and the Discord
  presence with the real Discord app.

## Build it yourself

You need Rust through [rustup](https://rustup.rs), Node.js 22 or newer and:

- **Windows:** the Microsoft C++ Build Tools and WebView2 (part of Windows 11)
- **macOS:** Xcode Command Line Tools (`xcode-select --install`)
- **Linux (Debian, Ubuntu):**

```bash
sudo apt-get install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

```bash
git clone https://github.com/kittycodeapp/kittycode.git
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

Checks and tests:

```bash
npm run lint && npm test
```

End-to-end tests drive the real application and need the language tools above and `debugpy`.
On Linux they also need `tauri-driver`, `WebKitWebDriver` and a display. On Windows they need the
`msedgedriver` of the same version as the WebView2 runtime, on the `PATH` or named by
`KITTYCODE_NATIVE_DRIVER`, and LLVM 23 or newer for the Rust debugger. macOS offers no WebDriver
for its web view.

```bash
npx tauri build --debug --no-bundle && node --test --test-concurrency=1 tests/e2e/*.test.mjs
```

## More

[Architecture](docs/architecture.md) ·
[Releases and updates](docs/releasing.md) ·
[Writing extensions](docs/extensions.md) ·
[Marketplace](docs/marketplace.md) ·
[Performance](docs/performance.md) ·
[Changelog](CHANGELOG.md) ·
[Contributing](.github/CONTRIBUTING.md) ·
[Security](.github/SECURITY.md)

[MIT licensed](LICENSE). Dependencies and their licenses are listed in
[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
