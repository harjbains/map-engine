#!/usr/bin/env bash
# Cloudflare Pages build: Current at /, Beta at /beta/, both into dist/.
# Cloudflare settings: build command "bash scripts/build-cloudflare.sh", output directory "dist",
# environment variable TOMTOM_API_KEY (Production). Without it, live traffic is silently off.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${TOMTOM_API_KEY:-}" ]; then echo "warning: TOMTOM_API_KEY is not set; live traffic will be off" >&2; fi
# Beta builds from BETA_REF when set (a branch or commit), else from the same commit as Current.
rm -rf dist .beta-build
if [ -n "${BETA_REF:-}" ]; then
  git fetch --depth 1 origin "$BETA_REF"
  git worktree add --detach .beta-build FETCH_HEAD
  (cd .beta-build && npm ci && SITE_BASE=/ BUILD_CHANNEL=beta npx vite build --outDir ../.beta-dist --emptyOutDir)
  git worktree remove --force .beta-build
else
  SITE_BASE=/ BUILD_CHANNEL=beta npx vite build --outDir .beta-dist --emptyOutDir
fi
SITE_BASE=/ npx vite build --outDir dist --emptyOutDir
rm -f .beta-dist/_headers
mv .beta-dist dist/beta
