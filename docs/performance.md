# Performance

Measured, not estimated. All numbers come from a release build on **Linux** (4 cores, no GPU,
software rendering under Xvfb) on 24 December 2026. **macOS has not been measured.**

## Application

`npx tauri build --no-bundle`, then `node scripts/measure.mjs <folder>`; median of five runs
opening this repository.

| Measure | Result |
| --- | --- |
| Time from process start until the interface is usable | 1.7 s |
| Memory, all three processes (proportional set size) | 565 MB |
| the same with `WEBKIT_DISABLE_DMABUF_RENDERER=1` | 308 MB |
| CPU use while idle | 0.1 % |
| Executable, frontend included | 20 MB |

About 240 MB of the memory figure is WebKit's compositing without a GPU; switching off the
glass effects does not change it. The rest is mostly the web process with the Monaco editor.
Loading the editor only when a first file is opened is a possible improvement that has not been
made.

## Large projects

A generated project of 50 000 files (about 90 MB of source), warm disk cache:

`cargo test --release -p purrsmith-search --test performance -- --ignored --nocapture`

| Operation | Result |
| --- | --- |
| Listing all files for quick open | 90 ms |
| Fuzzy match over those names | 7 ms |
| Text search through all files | 0.39 s |

Text search uses one thread.

## What keeps it light

- Language servers, debug adapters and terminals start only when needed; language servers
  only in trusted folders.
- Syntax grammars are loaded per language, on first use.
- Terminal output is throttled by acknowledgements, so a flood of output cannot fill memory.
- Files above the large-file threshold open without the expensive editor features.
