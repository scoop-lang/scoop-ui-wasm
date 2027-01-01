#!/usr/bin/env bash
set -euo pipefail
# Both examples load the ESM entry from a sibling of the generated .web folder.
# Keep it out of the application bundle and the Wasm resource manifest.
pkg=node_modules/@underglass/html-in-canvas-polyfill
if [[ ! -f "$pkg/dist/index.js" ]]; then
  npm ci --ignore-scripts --no-audit --no-fund
fi
mkdir -p "$1/underglass" "$1/licenses"
cp "$pkg"/dist/{index,chunk-*}.js "$1/underglass/"
cp "$pkg/LICENSE" "$1/licenses/underglass-LICENSE.txt"
