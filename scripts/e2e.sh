#!/usr/bin/env bash
# End-to-end tests against the real application, on Linux. Needs webkit2gtk-driver,
# `cargo install tauri-driver` and, without a display, xvfb. The README says how Windows runs
# them; macOS has no WebDriver for its web view.
set -euo pipefail
cd "$(dirname "$0")/.."

npx tauri build --debug --no-bundle
# One file at a time: they share the WebDriver port.
run=(node --test --test-concurrency=1 --test-reporter=spec tests/e2e/*.test.mjs)
if [[ -z "${DISPLAY:-}" ]]; then
  exec xvfb-run -a -s "-screen 0 1440x900x24" "${run[@]}"
fi
exec "${run[@]}"
