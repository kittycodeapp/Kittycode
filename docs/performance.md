# Performance

Measured, not estimated. All numbers come from a release build on **Linux** (4 cores, no GPU,
software rendering under Xvfb) on 24 December 2026. **macOS has not been measured.**

## Application

`npx tauri build --no-bundle`, then `node scripts/measure.mjs <folder>` opening this repository.
The first, second and fourth row are medians of five runs.

| Measure | Result |
| --- | --- |
| Time from process start until the interface is usable | 1.7 s |
| Memory, all three processes (proportional set size) | 565 MB |
| the same with `WEBKIT_DISABLE_DMABUF_RENDERER=1` (a single run) | 308 MB |
| CPU use while idle | 0.1 % |
| Executable, frontend included | 20 MB |

Disabling WebKit's DMA-BUF renderer removed about 250 MB in a single comparison, and switching
off the glass effects changed nothing. The likely explanation is that compositing without a GPU
costs that memory; this was not verified on a machine with one. The web process holds most of the
rest, and the Monaco editor is probably its largest part.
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
