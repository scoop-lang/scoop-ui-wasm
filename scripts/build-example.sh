#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target/site/licenses
scripts/copy-underglass.sh target/site
cp examples/html-view/index.html target/site/
cp examples/html-view/Roboto-LICENSE.txt examples/html-view/licenses/* target/site/licenses/
if [[ ${WEBGPU:-0} == 1 ]]; then
  export EMCC_CFLAGS="${EMCC_CFLAGS:-} --use-port=emdawnwebgpu -Wno-unused-command-line-argument"
fi
scoop build examples/html-view --target wasm32-unknown-wasmgc --release \
  --cache-dir "target/cache-${WEBGPU:-0}" \
  --web-resource examples/html-view/Roboto-Regular.ttf "$@" -o target/site/demo.web
