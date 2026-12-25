# Marketplace

The marketplace hands out extensions that were reviewed and merged into this repository. GitHub
checks and stores them, and <https://marketplace.kittycode.dev/> reads from there. The page's only
server of its own takes a submitted link and starts the check on GitHub.

## From a submission to "Add to KittyCode"

1. Someone enters a public repository, or a folder of one, on the marketplace page. Nobody has to
   sign in. The page runs the structure check in the browser and sends on the link.
2. `plugin-submission.yml` reads the files through GitHub's API, never running them, and checks
   them with [`scripts/plugin-rules.mjs`](../scripts/plugin-rules.mjs) and
   [`scripts/submission-rules.mjs`](../scripts/submission-rules.mjs).
3. An AI reads the code and writes what it noticed. This is advice for the reviewer and merges
   nothing.
4. The plugin becomes a pull request that adds `extensions/<publisher>.<name>/`. Sending a newer
   version updates the same pull request.
5. A person reviews and merges it.
6. `plugins-publish.yml` packs it and uploads it to the release named `extensions`, together with
   `index.json`.
7. *Add to KittyCode* on the marketplace page opens `kittycode://install/<publisher>.<name>`. The
   application reads the index, shows publisher and permissions, and installs the package after
   you agree, if its size, SHA-256 and manifest match. *Install* in the application's Extensions
   view goes the same way.

## Rules

- Text files only: `.js`, `.json`, `.md`, `.txt` and `LICENSE`; at most 100 files and 2 MB.
- No line of a script longer than 1000 characters: what cannot be read is not merged.
- `publisher` is the GitHub name of the repository's owner in lowercase, and the marketplace shows
  it. `extensions/<publisher>.publisher.json` records which account that is.
- Only a branch or a tag of the repository is taken, not a commit id: GitHub serves the commits of
  forks under the repository's address too.
- The pull request says whose repository the code is from. Who sent it is not known, so check that
  the license allows publishing it, and ask the owner when in doubt.
- An update needs a higher version. Published packages are never replaced.
- To withdraw a plugin, delete its folder. It leaves the index; installed copies stay.

## Setting up the repository

- The pull requests come from the account whose token is in the Actions secret
  `PLUGIN_PR_TOKEN`: a fine-grained token for this repository with *Actions* and *Pull requests*
  set to *Read and write*. It cannot push or merge. It expires, so renew it in time.
- The server behind the marketplace page starts the workflow with the same token. It is not part
  of this repository.
- Without the secret, a workflow started by hand opens the pull request as GitHub Actions, if
  *Settings, Actions, General* allows that.
- The AI review, below.
- Start *Publish plugins* by hand once. Until then, merging publishes nothing.

GitHub does not let you approve a pull request of your own account. Merge it directly. A pull
request that only adds a plugin does not start the CI; the structure check has run by then, and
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
would be billed. Plugins over 200,000 characters get no review, and neither does a submission
after twenty others within a day.

## What the checks do not do

The sandbox and the reviews lower the risk, they do not remove it. See
[SECURITY.md](../.github/SECURITY.md).

## What the application asks for

Only when the Extensions view or a plugin's page is shown, when it is refreshed, and when a plugin
is added:

- `index.json` and the packages, from the release named `extensions`;
- the release's description from GitHub's API, for the download counts, which also has a limit of
  60 questions an hour for everyone behind one address, so the counts can be missing;
- a plugin's `README.md` from the `main` branch, which does not count as a download.
