#!/usr/bin/env bash
# Run from the Yu_Sun repository root using Node 24 and pnpm 10.28.2.
set -euo pipefail
theme=$(mktemp -d)
trap 'rm -rf "$theme"' EXIT
git -C "$theme" init -q
git -C "$theme" fetch --depth=1 https://github.com/cosZone/astro-koharu.git be6ae845e8114d5f08f98046fee6870b74550215
git -C "$theme" checkout -q --detach FETCH_HEAD
pnpm --dir "$theme" install --frozen-lockfile --ignore-scripts
node koharu/prepare.mjs "$theme"
ASTRO_TELEMETRY_DISABLED=1 pnpm --dir "$theme" exec astro build
test -s "$theme/dist/index.html"
test -s "$theme/dist/post/1/index.html"
mkdir -p dist
# Astro cleans its own temporary output. Mirror that output on repeat builds.
rsync -a --delete "$theme/dist/" dist/
