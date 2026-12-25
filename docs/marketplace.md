# Marketplace

The marketplace hands out extensions that were reviewed and merged into this repository. It has no
server of its own: GitHub checks and stores, and <https://marketplace.kittycode.dev/> reads from
there.

## From a submission to "Add to KittyCode"

1. Someone opens an issue with the *Submit a plugin* form and names a public repository, or a
   folder in one.
2. `plugin-submission.yml` reads the files through GitHub's API, never running them, and checks
   them with [`scripts/plugin-rules.mjs`](../scripts/plugin-rules.mjs).
3. An AI reads the code and writes what it noticed. This is advice for the reviewer and merges
   nothing.
4. The plugin becomes a pull request that adds `extensions/<publisher>.<name>/`.
5. A person reviews and merges it.
6. `plugins-publish.yml` packs it and uploads it to the release named `extensions`, together with
   `index.json`.
7. *Add to KittyCode* on the marketplace page opens `kittycode://install/<publisher>.<name>`. The
   application reads the index, shows publisher and permissions, and installs the package after
   you agree, if its size, SHA-256 and manifest match.

## Rules

- Text files only: `.js`, `.json`, `.md`, `.txt` and `LICENSE`; at most 100 files and 2 MB.
- No line of a script longer than 1000 characters: what cannot be read is not merged.
- `publisher` is the submitter's GitHub name in lowercase. `extensions/publishers.json` records
  which account that is.
- An update needs a higher version. Published packages are never replaced.
- To withdraw a plugin, delete its folder. It leaves the index; installed copies stay.

## Setting up the repository

- *Settings, Actions, General*: allow GitHub Actions to create pull requests. For a repository of
  an organization, allow it in the organization's settings first. Without that, the issue gets a
  link from which a maintainer opens the pull request.
- The AI review, below.
- Start *Publish plugins* by hand once. Until then, merging publishes nothing.

Pull requests that a workflow opens do not start the CI. The structure check has run by then;
CI runs on `main` after the merge.

## The AI review

[`review.mjs`](../.github/review/review.mjs) sends the plugin's files to Cloudflare Workers AI,
which runs the open model `gpt-oss-120b`. Cloudflare says that it does not train on what is sent
there and does not keep it.

1. In the Cloudflare dashboard, open *Workers AI*, then *Use REST API*. Create a Workers AI API
   token there and note the account ID.
2. In the repository, under *Settings, Secrets and variables, Actions*, add the secrets
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

Without them, pull requests say that no review ran. Cloudflare gives 10,000 neurons a day for
free: a small plugin takes around 100 of them, the largest a few thousand. On the free Workers
plan, a review beyond that is refused and the pull request says so. On the paid Workers plan it
would be billed. Plugins over 200,000 characters and accounts that submit a lot get no review.

## What the checks do not do

The sandbox and the reviews lower the risk, they do not remove it. See
[SECURITY.md](../.github/SECURITY.md). Updates are not offered inside the application yet: open
the plugin's *Add to KittyCode* link again.
