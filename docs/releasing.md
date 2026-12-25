# Releases and updates

## How updates reach people

KittyCode asks `https://update.kittycode.dev/latest.json` for the newest version, at start and
every few hours. That address is a Cloudflare Worker ([`scripts/update-worker.js`](../scripts/update-worker.js))
which hands on the `latest.json` of the latest GitHub release. A newer version is downloaded,
checked against the public key built into the application, and installed when the person chooses
*Restart now*. An update therefore goes out the moment a release is published.

## The signing key, once

Updates are only installed if they are signed. Make the key on your own computer:

```bash
npx @tauri-apps/cli signer generate -w kittycode.key
```

1. Put the content of `kittycode.key.pub` into `plugins.updater.pubkey` in
   `apps/desktop/src-tauri/tauri.conf.json`.
2. On GitHub, under *Settings, Secrets and variables, Actions*, add the secret
   `TAURI_SIGNING_PRIVATE_KEY` with the content of `kittycode.key`, and
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` with its password.
3. Keep `kittycode.key` and the password somewhere safe, and never commit them. Without them, no
   installed copy can be updated again.

The release workflow starts by signing a trial file, and stops at once if the secret is missing,
its password is wrong, or it does not belong to the public key.

## Each release

1. Set the version in `Cargo.toml` and `tauri.conf.json`, run `cargo update -w`, and describe the
   changes in `CHANGELOG.md` and `.github/release-notes.md`. Each update raises the last number by
   one (0.5.1, 0.5.2, and so on). After a 9 the number before it goes up: 0.5.9 is followed by
   0.6.0, and 0.9.9 by 1.0.0.
2. On GitHub, under *Actions, Release, Run workflow*, enter the tag, for example `v0.5.1`.
3. Read the draft under *Releases* and publish it.

Do not push changes under `.github/workflows` while a release runs: GitHub then refuses to create
the draft for the older commit (`403 Resource not accessible by integration`). Start it again.
