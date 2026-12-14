#!/usr/bin/env bash
# Build the release artefacts cmdr can build on this machine.
#
#   npm        the CLI, via `npm pack`
#   docker     the headless image (skipped when docker is absent)
#   desktop    the Electron shell, when desktop/node_modules exists
#
# Signing keys are the platform's business: this builds unsigned artefacts and
# says so, rather than pretending they are shippable to a store.
set -euo pipefail
cd "$(dirname "$0")/.."

out="artifacts"
mkdir -p "$out"

echo "== npm package =="
npm run build
npm pack --pack-destination "$out"
ls -1 "$out"/*.tgz

echo "== docker image =="
if command -v docker >/dev/null 2>&1; then
  docker build -t "cmdr:$(node -p "require('./package.json').version")" -t cmdr:latest .
else
  echo "docker not found: skipped (the Dockerfile is in the repo)"
fi

echo "== desktop app =="
if [ -d desktop/node_modules ]; then
  (cd desktop && npm run dist)
  echo "unsigned artefacts are in desktop/dist — sign them before publishing"
else
  echo "desktop dependencies not installed: run (cd desktop && npm install), then rerun"
fi
