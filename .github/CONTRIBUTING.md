# Contributing

Thank you for wanting to help.

## Set up

Follow the requirements in the [README](../README.md#requirements), then:

```bash
npm install
```

```bash
npm run dev
```

## Before a pull request

```bash
cargo fmt --all && cargo clippy --workspace --all-targets
```

```bash
npm run lint && npm test
```

If you changed something a user can see, run the end-to-end tests on Linux and add one:

```bash
npx tauri build --debug --no-bundle && node --test --test-concurrency=1 tests/e2e/*.test.mjs
```

## House rules

- No buttons, menu entries or settings that do nothing. If something cannot be done yet, leave it
  out and say so under "Limits" in the [README](../README.md#limits).
- Colors come from theme tokens, never from literals in components.
- Actions are commands in the registry, so that they can be searched and bound to keys.
- Logic that does not need Tauri belongs in a crate, with a test.
- A bug fix comes with a test that fails without it.
- New dependencies need a permissive or file-level copyleft license; `node scripts/licenses.mjs`
  checks and regenerates the list.
- Do not copy code, style sheets or assets from other projects unless their license allows it and
  you say where they come from.

By contributing you agree that your contribution is licensed under the [MIT license](../LICENSE).
