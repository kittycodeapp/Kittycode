#!/usr/bin/env bash
# Publishes the plugins under extensions/ as files of the release "extensions", which the app
# and the website read. Needs gh with write access to the repository, and MANUAL=true to create
# that release the first time: until a person has done so, a merge publishes nothing.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
mkdir "$work/out" "$work/published"

if ! gh release view extensions >/dev/null 2>&1; then
  if [[ "${MANUAL:-}" != true ]]; then
    echo "Nothing published: start this workflow by hand once, to create the release."
    exit 0
  fi
  # Not the latest release, which is the application's: the updater and the website read it.
  gh release create extensions --prerelease --latest=false --target "$(git rev-parse HEAD)" \
    --title "Marketplace packages" \
    --notes "The plugins of the marketplace. This is not a release of KittyCode."
fi

assets=$(gh release view extensions --json assets -q '.assets[].name')
published=()
if grep -qx index.json <<<"$assets"; then
  gh release download extensions --pattern index.json --dir "$work/published"
  published=("$work/published/index.json")
fi

node scripts/plugins.mjs build "$work/out" "${published[@]}"

shopt -s nullglob
for package in "$work/out"/*.kcx.json; do
  name=$(basename "$package")
  # A package is never replaced, which would reset its download count. One that an earlier,
  # broken run left there must hold the same bytes.
  if grep -qxF "$name" <<<"$assets"; then
    gh release download extensions --pattern "$name" --dir "$work/published"
    cmp "$package" "$work/published/$name"
  else
    gh release upload extensions "$package"
  fi
done
# Last, so that the index never names a package that is not there yet.
gh release upload extensions "$work/out/index.json" --clobber
